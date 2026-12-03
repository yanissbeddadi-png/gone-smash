/**
 * Tests de bout en bout SONAR (Playwright, sans framework).
 * Usage : lancer l'application (npm run build && npm start, ou npm run dev), puis
 *   npm run test:e2e            # http://localhost:3000
 *   node e2e/run.cjs http://hôte:port
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BASE = (process.argv[2] || process.env.SONAR_URL || process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sonar-e2e-'));

function makeWav(file, seconds, sr = 22050) {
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
    const env = 0.3 + 0.7 * Math.abs(Math.sin((i / sr) * 0.8));
    const v = Math.round(Math.sin((2 * Math.PI * 220 * i) / sr) * 0.5 * env * 32767);
    buf.writeInt16LE(v, 44 + i * 4);
    buf.writeInt16LE(Math.round(v * 0.8), 46 + i * 4);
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

(async () => {
  const wav = path.join(tmp, 'Essai_SONAR.wav');
  makeWav(wav, 12);
  const fake = path.join(tmp, 'faux.mp3');
  fs.writeFileSync(fake, 'ceci n’est pas un mp3');
  const txt = path.join(tmp, 'notes.txt');
  fs.writeFileSync(txt, 'texte');

  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));

  console.log(`SONAR e2e — ${BASE}`);

  await step('routes principales accessibles', async () => {
    const routes = ['/dashboard', '/projects', '/analyze/new', '/analyze/configure', '/assistant', '/settings', '/projects/demo-nuit-blanche/report', '/projects/demo-nuit-blanche/studio', '/projects/demo-nuit-blanche/analysis', '/projects/demo-nuit-blanche/processing'];
    for (const r of routes) {
      const res = await page.goto(BASE + r, { waitUntil: 'domcontentloaded' });
      expect(res && res.status() === 200, `${r} → ${res && res.status()}`);
    }
    const root = await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    expect(page.url().endsWith('/dashboard'), `/ redirige vers ${page.url()} (${root && root.status()})`);
  });

  await step('dashboard : projets de démo, stats et ouverture d’un projet', async () => {
    await page.goto(BASE + '/dashboard');
    await page.getByRole('heading', { name: 'Tableau de bord' }).waitFor();
    await page.locator('article', { hasText: 'Nuit Blanche' }).first().waitFor();
    await page.locator('article', { hasText: 'Nuit Blanche' }).first().getByRole('link', { name: 'Nuit Blanche' }).click();
    await page.waitForURL(/\/projects\/demo-nuit-blanche\/report/);
    await page.getByText('Synthèse artistique').waitFor();
  });

  await step('rapport : lecture réelle de l’audio de démo et événement → timestamp', async () => {
    const play = page.getByRole('button', { name: 'Lecture', exact: true });
    await play.waitFor();
    await page.waitForFunction(() => !document.querySelector('button[aria-label="Lecture"]')?.hasAttribute('disabled'), null, { timeout: 30000 });
    await play.click();
    await page.waitForTimeout(1200);
    const now = await page.getByRole('slider', { name: 'Position de lecture' }).getAttribute('aria-valuenow');
    expect(Number(now) >= 1, `la lecture n’avance pas (${now})`);
    await page.getByRole('button', { name: 'Pause' }).click();
    const firstEvent = page.locator('ul li button[aria-expanded]').first();
    const ts = (await firstEvent.locator('span').first().textContent()).trim();
    await firstEvent.click();
    await page.getByRole('button', { name: /Écouter l’extrait/ }).first().waitFor();
    const value = await page.getByRole('slider', { name: 'Position de lecture' }).getAttribute('aria-valuetext');
    expect(value.startsWith(ts), `position ${value} ≠ événement ${ts}`);
  });

  await step('studio : pistes, stems réels et sélection de zone', async () => {
    await page.goto(BASE + '/projects/demo-glass-horizon/studio?t=30');
    await page.getByRole('application', { name: 'Pistes du studio' }).waitFor();
    await page.waitForFunction(() => document.querySelector('[role="radio"][aria-checked]') && !document.querySelector('[role="radiogroup"][aria-label="Source de lecture"] [role="radio"]:nth-child(2)')?.hasAttribute('disabled'), null, { timeout: 30000 });
    await page.getByRole('button', { name: 'Solo Batterie' }).click();
    await page.waitForFunction(() => document.querySelector('[role="radiogroup"][aria-label="Source de lecture"] [role="radio"]:nth-child(2)')?.getAttribute('aria-checked') === 'true', null, { timeout: 15000 });
    const area = page.getByRole('application', { name: 'Pistes du studio' });
    const box = await area.boundingBox();
    await page.mouse.move(box.x + 400, box.y + 150);
    await page.mouse.down();
    await page.mouse.move(box.x + 600, box.y + 150, { steps: 6 });
    await page.mouse.up();
    await page.getByText(/^Sélection \d/).waitFor();
    await page.getByRole('button', { name: 'Boucle', exact: true }).click();
    await page.getByText('Zone sélectionnée').waitFor();
  });

  await step('analyses détaillées : 8 rubriques navigables', async () => {
    await page.goto(BASE + '/projects/demo-velours/analysis');
    for (const label of ['Production', 'Composition', 'Voix', 'Paroles', 'Arrangement', 'Mixage', 'Identité artistique', 'Acoustique']) {
      await page.getByRole('navigation', { name: 'Rubriques d’analyse' }).getByRole('button', { name: label }).click();
      await page.locator('#module-title').filter({ hasText: label === 'Mixage' ? 'Mixage & mastering' : label === 'Acoustique' ? 'Analyse acoustique' : label }).waitFor();
    }
    await page.getByText('Interprétation avancée').waitFor();
    await page.getByRole('navigation', { name: 'Rubriques d’analyse' }).getByRole('button', { name: 'Production' }).click();
    await page.getByText('Présence des instruments par section').waitFor();
    await page.getByText('Recommandations créatives').waitFor();
  });

  await step('import : fichiers invalides refusés', async () => {
    await page.goto(BASE + '/analyze/new');
    await page.getByTestId('file-input').setInputFiles(txt);
    await page.getByText(/n’est pas un format pris en charge/).waitFor();
    await page.getByTestId('file-input').setInputFiles(fake);
    await page.getByRole('alert').getByText(/ne contient pas de données|décoder/).waitFor();
  });

  let projectUrl = '';
  await step('import WAV : métadonnées, lecture HTML5, configuration, traitement', async () => {
    await page.getByTestId('file-input').setInputFiles(wav);
    await page.getByText('Métadonnées détectées').waitFor({ timeout: 20000 });
    await page.getByText('22,1 kHz').waitFor();
    await page.getByText('Stéréo').waitFor();
    expect((await page.locator('#title').inputValue()) === 'Essai SONAR', 'titre suggéré');
    await page.getByRole('button', { name: 'Lecture' }).click();
    await page.waitForTimeout(800);
    const playing = await page.evaluate(() => {
      const a = document.querySelector('audio');
      return a && !a.paused && a.currentTime > 0.2;
    });
    expect(playing, 'le lecteur HTML5 ne joue pas');
    await page.getByRole('button', { name: 'Pause' }).click();
    await page.getByRole('button', { name: 'Continuer vers la configuration' }).click();
    await page.waitForURL(/\/analyze\/configure/);
    await page.getByRole('radio', { name: /Rapide/ }).click();
    await page.getByRole('button', { name: /Options avancées/ }).click();
    const sw = page.getByRole('switch', { name: 'Analyse acoustique' });
    await sw.click();
    expect((await sw.getAttribute('aria-checked')) === 'false', 'option avancée non interactive');
    await page.getByRole('button', { name: 'Lancer l’analyse' }).click();
    await page.waitForURL(/\/processing/);
    projectUrl = page.url().replace(/\/processing$/, '');
    await page.getByText('Simulateur de traitement (démonstration).').waitFor();
    await page.getByText('Crête').waitFor({ timeout: 20000 });
    await page.locator('#main').getByRole('link', { name: 'Voir le rapport' }).waitFor({ timeout: 40000 });
  });

  await step('rapport d’un import : mesures locales et avertissement', async () => {
    await page.goto(projectUrl + '/report');
    await page.getByText('Rapport d’exemple.').waitFor();
    await page.getByText('Mesures objectives du fichier').waitFor();
    expect((await page.getByText('Mesuré', { exact: true }).count()) > 0, 'aucune valeur mesurée');
    await page.goto(projectUrl + '/studio');
    await page.getByText(/seule la piste originale est réelle/).waitFor();
  });

  await step('assistant : question contextualisée avec références temporelles', async () => {
    await page.goto(BASE + '/assistant?project=demo-nuit-blanche');
    await page.locator('#project-picker').waitFor();
    await page.locator('#chat-input').fill('Quel est le BPM ?');
    await page.keyboard.press('Enter');
    await page.getByText(/tourne à 140 BPM/).waitFor({ timeout: 15000 });
    await page.getByText(/Aucun modèle de langage n’est connecté/).last().waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: /Groove/ }).waitFor();
    await page.getByRole('button', { name: 'Comment est construite la structure ?' }).count();
    await page.getByRole('button', { name: 'Nouvelle conversation' }).click();
    await page.getByRole('button', { name: 'Comment est construite la structure ?' }).click();
    await page.getByLabel('Références temporelles').waitFor({ timeout: 15000 });
  });

  await step('suppression d’un projet et projet introuvable', async () => {
    await page.goto(projectUrl + '/report');
    await page.getByRole('button', { name: 'Supprimer le projet' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click();
    await page.waitForURL(/\/projects$/);
    await page.goto(projectUrl + '/report');
    await page.getByText('Projet introuvable').waitFor();
  });

  await step('mobile : pas de défilement horizontal, navigation basse', async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const p = await m.newPage();
    for (const r of ['/dashboard', '/projects/demo-nuit-blanche/report', '/projects/demo-nuit-blanche/analysis', '/assistant', '/analyze/new']) {
      await p.goto(BASE + r);
      await p.waitForTimeout(600);
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow <= 1, `${r} déborde de ${overflow}px`);
    }
    await p.getByRole('navigation', { name: 'Navigation mobile' }).waitFor();
    await m.close();
  });

  await step('aucune erreur JavaScript', async () => {
    const relevant = pageErrors.filter((e) => !/Failed to load resource|favicon/.test(e));
    expect(relevant.length === 0, relevant.slice(0, 5).join('\n'));
  });

  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} scénarios réussis`);
  process.exit(failed ? 1 : 0);
})();
