/**
 * Tests de bout en bout SONAR — mode API (backend réel).
 * Prérequis : backend démarré (docs/LOCAL_DEVELOPMENT.md) et frontend lancé.
 *   npm run test:e2e:api                       # front http://localhost:3000, API http://localhost:8000/api/v1
 *   SONAR_API_URL=http://hôte:8000/api/v1 node e2e/api.cjs http://hôte:3000
 *
 * Parcours vérifié : import → envoi au backend → projet + fichier stockés → job asynchrone →
 * progression en direct (SSE) → données techniques réelles → lecture depuis le backend → suppression.
 * Plus : backend injoignable → erreur claire, aucune réussite simulée.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BASE = (process.argv[2] || process.env.SONAR_URL || 'http://localhost:3000').replace(/\/$/, '');
const API = (process.env.SONAR_API_URL || 'http://localhost:8000/api/v1').replace(/\/$/, '');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sonar-e2e-api-'));

function makeWav(file, seconds, sr = 44100) {
  const n = seconds * sr;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.round(Math.sin((2 * Math.PI * 220 * i) / sr) * 0.5 * 32767);
    buf.writeInt16LE(v, 44 + i * 4);
    buf.writeInt16LE(v, 46 + i * 4);
  }
  fs.writeFileSync(file, buf);
}

const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✔ ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`  ✘ ${name}\n    ${String(e && e.message).split('\n').slice(0, 4).join('\n    ')}`);
  }
}
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

/** Contexte navigateur configuré en mode API (préférence persistée par la page Paramètres). */
async function apiContext(browser, apiUrl) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(
    ([url]) => {
      localStorage.setItem('sonar.v1.connection', JSON.stringify({ state: { importMode: 'api', apiUrlOverride: url }, version: 0 }));
    },
    [apiUrl],
  );
  return context;
}

async function importAndConfigure(page, file) {
  await page.goto(BASE + '/analyze/new');
  await page.getByTestId('file-input').setInputFiles(file);
  await page.getByText('Métadonnées détectées').waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Continuer vers la configuration' }).click();
  await page.waitForURL(/\/analyze\/configure/);
}

(async () => {
  const wav = path.join(tmp, 'Session_API.wav');
  makeWav(wav, 120); // assez long pour observer une progression intermédiaire

  const health = await fetch(API.replace(/\/api\/v\d+$/, '') + '/health/ready').catch(() => null);
  if (!health || !health.ok) {
    console.log(`Backend indisponible sur ${API} : démarrez-le (docs/LOCAL_DEVELOPMENT.md).`);
    process.exit(2);
  }

  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  console.log(`SONAR e2e API — front ${BASE} · API ${API}`);

  await step('backend injoignable : erreur claire, aucun projet créé', async () => {
    const context = await apiContext(browser, 'http://127.0.0.1:9/api/v1');
    const page = await context.newPage();
    await importAndConfigure(page, wav);
    await page.getByRole('button', { name: 'Envoyer et traiter' }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'n’a pas pu être traité' });
    await alert.waitFor({ timeout: 20000 });
    await alert.getByText(/Impossible de joindre le backend SONAR/).waitFor();
    expect(/\/analyze\/configure/.test(page.url()), 'redirigé malgré l’échec');
    await page.getByRole('button', { name: 'Réessayer' }).waitFor();
    await page.goto(BASE + '/projects');
    expect((await page.getByText('Session API').count()) === 0, 'un projet a été créé malgré l’échec');
    await context.close();
  });

  const context = await apiContext(browser, API);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));

  await step('paramètres : test de connexion au backend', async () => {
    await page.goto(BASE + '/settings');
    await page.getByRole('radio', { name: 'Backend SONAR' }).waitFor();
    expect((await page.getByRole('radio', { name: 'Backend SONAR' }).getAttribute('aria-checked')) === 'true', 'mode API non sélectionné');
    await page.getByRole('button', { name: 'Tester la connexion' }).click();
    await page.getByTestId('connection-result').getByText('Backend prêt').waitFor({ timeout: 10000 });
    for (const c of ['database', 'redis', 'storage', 'ffmpeg']) await page.getByTestId('connection-result').getByText(c, { exact: true }).waitFor();
  });

  let projectUrl = '';
  let projectId = '';
  await step('import réel : envoi, job asynchrone et progression en direct', async () => {
    await importAndConfigure(page, wav);
    await page.getByText(/Envoi au backend SONAR/).waitFor();
    await page.getByRole('button', { name: 'Envoyer et traiter' }).click();
    await page.waitForURL(/\/processing/, { timeout: 30000 });
    projectUrl = page.url().replace(/\/processing$/, '');
    projectId = projectUrl.split('/').pop();
    await page.getByTestId('backend-banner').waitFor();
    await page.getByTestId('engines-unavailable').waitFor();
    // Progression : relevés successifs jusqu'à la fin, jamais de retour en arrière.
    const seen = [];
    const deadline = Date.now() + 90000;
    for (;;) {
      const txt = (await page.getByTestId('job-progress').textContent()) || '';
      const v = Number(txt.replace(/[^\d]/g, ''));
      if (seen[seen.length - 1] !== v) seen.push(v);
      if (v === 100) break;
      expect(Date.now() < deadline, `traitement non terminé (${seen.join(' → ')})`);
      await page.waitForTimeout(150);
    }
    await page.getByText('Traitement technique terminé').first().waitFor({ timeout: 10000 });
    for (let i = 1; i < seen.length; i++) expect(seen[i] >= seen[i - 1], `progression non monotone : ${seen.join(' → ')}`);
    expect((await page.getByText('Serveur', { exact: true }).count()) >= 5, 'étapes non marquées « Serveur »');
    expect((await page.getByText('Simulé', { exact: true }).count()) === 0, 'étape simulée dans un job serveur');
    expect(seen.some((v) => v > 0 && v < 100), `aucune progression intermédiaire affichée (${seen.join(' → ')})`);
    console.log(`    progression observée : ${seen.join(' → ')} %`);
  });

  await step('API : projet, fichier et job persistés côté serveur', async () => {
    const res = await fetch(`${API}/projects/${projectId}`);
    expect(res.ok, `GET /projects/${projectId} → ${res.status}`);
    const p = await res.json();
    expect(p.audio.length === 1 && p.audio[0].originalFilename === 'Session_API.wav', 'fichier non enregistré');
    expect(p.audio[0].sampleRate === 44100 && p.audio[0].channels === 2, 'métadonnées ffprobe absentes');
    expect(p.latestJob && p.latestJob.status === 'completed', `job ${p.latestJob && p.latestJob.status}`);
    const r = p.latestJob.result;
    expect(r && r.measurements && r.loudness && r.prepared, 'résultat technique incomplet');
    for (const k of ['bpm', 'key', 'genre', 'tempo', 'tonality', 'lyrics']) expect(!(k in r), `donnée musicale inattendue : ${k}`);
    const ev = await (await fetch(`${API}/jobs/${p.latestJob.id}/events`)).json();
    expect(ev.items.some((e) => e.type === 'job_completed'), 'événement de fin absent');
  });

  await step('rapport : données techniques réelles, aucune valeur musicale inventée', async () => {
    await page.goto(projectUrl + '/report');
    await page.getByTestId('backend-technical').waitFor({ timeout: 20000 });
    await page.getByTestId('backend-technical').getByText('pcm_s16le').waitFor();
    await page.getByTestId('backend-technical').getByText(/LUFS/).waitFor();
    await page.getByText(/par le backend SONAR/).first().waitFor();
    expect((await page.getByText('Non disponible', { exact: true }).count()) === 4, 'KPI musicaux affichés');
    expect((await page.getByText(/\d+ BPM/).count()) === 0, 'un tempo est affiché');
    await page.getByTestId('modules-unavailable').waitFor();
    expect((await page.getByText('Mesuré (serveur)').count()) > 0, 'aucune mesure serveur marquée');
  });

  await step('lecture : audio servi par le backend', async () => {
    const play = page.getByRole('button', { name: 'Lecture', exact: true });
    await play.waitFor();
    await page.waitForFunction(() => !document.querySelector('button[aria-label="Lecture"]')?.hasAttribute('disabled'), null, { timeout: 30000 });
    await play.click();
    await page.waitForTimeout(1500);
    const now = await page.getByRole('slider', { name: 'Position de lecture' }).getAttribute('aria-valuenow');
    expect(Number(now) >= 0.5, `la lecture n’avance pas (${now})`);
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.goto(projectUrl + '/studio');
    await page.getByText(/Aucun stem n’a été séparé/).waitFor();
  });

  await step('suppression : projet et fichiers supprimés du backend', async () => {
    await page.goto(projectUrl + '/report');
    await page.getByRole('button', { name: 'Supprimer le projet' }).click();
    await page.getByRole('dialog').getByText(/supprimés du backend SONAR/).waitFor();
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    await page.waitForURL(/\/projects$/);
    const res = await fetch(`${API}/projects/${projectId}`);
    expect(res.status === 404, `le projet existe encore (${res.status})`);
  });

  await step('mode démo toujours disponible', async () => {
    await page.goto(BASE + '/projects/demo-nuit-blanche/report');
    await page.getByText('Synthèse artistique').waitFor();
    await page.getByText('Projet de démonstration.').waitFor();
  });

  await step('aucune erreur JavaScript', async () => {
    expect(pageErrors.length === 0, pageErrors.join(' | '));
  });

  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  const ok = results.filter((r) => r.ok).length;
  console.log(`\n${ok}/${results.length} scénarios réussis`);
  process.exit(ok === results.length ? 0 : 1);
})();
