'use client';

import { ArrowUp, Bot, ChevronDown, FlaskConical, MessageSquarePlus, Square, Trash2, User } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PlayerBar } from '@/components/audio/player-bar';
import { PlayerProvider } from '@/components/audio/player-context';
import { Artwork } from '@/components/projects/artwork';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { Tooltip } from '@/components/ui/tooltip';
import { useHydrated } from '@/hooks/use-projects';
import { cn } from '@/lib/cn';
import { formatRelative } from '@/lib/format';
import { createId } from '@/lib/random';
import { analysisProvider } from '@/services/analysis/analysis-service';
import { assistantProvider, suggestedQuestions } from '@/services/assistant/assistant-service';
import { useAssistantStore } from '@/store/assistant-store';
import { useProjectsStore } from '@/store/projects-store';
import type { AssistantBlock, ChatConversation, ChatMessage, Project } from '@/types';
import { MessageBlocks } from './message-blocks';

function newConversation(projectId: string | null): ChatConversation {
  const now = new Date().toISOString();
  return { id: createId('conv'), title: 'Nouvelle conversation', projectId, createdAt: now, updatedAt: now, messages: [] };
}

function ProjectPicker({ projects, value, onChange }: { projects: Project[]; value: string | null; onChange: (id: string | null) => void }) {
  return (
    <div className="relative">
      <label htmlFor="project-picker" className="sr-only">
        Projet analysé
      </label>
      <select id="project-picker" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className="input h-8 appearance-none pr-8 text-xs sm:w-64">
        <option value="">Aucun projet sélectionné</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} — {p.track.artist}
          </option>
        ))}
      </select>
      <ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-muted" />
    </div>
  );
}

export function AssistantView() {
  const hydrated = useHydrated();
  const router = useRouter();
  const params = useSearchParams();
  const allProjects = useProjectsStore((s) => s.projects);
  const projects = useMemo(() => allProjects.filter((p) => p.status === 'completed'), [allProjects]);
  const conversations = useAssistantStore((s) => s.conversations);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [draftProject, setDraftProject] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [streaming, setStreaming] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const autoSent = useRef(false);

  const active = conversations.find((c) => c.id === activeId) ?? null;
  const projectId = active ? active.projectId : draftProject;
  const project = projects.find((p) => p.id === projectId) ?? null;

  // Paramètres d'URL : ?project=…&q=…
  useEffect(() => {
    if (!hydrated || autoSent.current) return;
    const p = params.get('project');
    if (p && projects.some((x) => x.id === p)) setDraftProject(p);
    const q = params.get('q');
    autoSent.current = true;
    if (q) {
      void send(q, p && projects.some((x) => x.id === p) ? p : null);
      router.replace('/assistant', { scroll: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  const lastBlocks = active?.messages[active.messages.length - 1]?.blocks.length ?? 0;
  const messageCount = active?.messages.length ?? 0;
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messageCount, lastBlocks]);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function send(text: string, forcedProjectId?: string | null) {
    const question = text.trim();
    if (!question || streaming) return;
    const store = useAssistantStore.getState();
    let conv = active;
    const pid = forcedProjectId !== undefined ? forcedProjectId : projectId;
    if (!conv || forcedProjectId !== undefined) {
      conv = { ...newConversation(pid), title: question.slice(0, 60) };
      store.createConversation(conv);
      setActiveId(conv.id);
    } else if (conv.messages.length === 0) {
      store.renameConversation(conv.id, question.slice(0, 60));
    }
    const now = new Date().toISOString();
    const userMsg: ChatMessage = { id: createId('msg'), role: 'user', createdAt: now, content: question, blocks: [], status: 'complete', origin: 'local' };
    const reply: ChatMessage = { id: createId('msg'), role: 'assistant', createdAt: now, content: '', blocks: [], status: 'streaming', origin: 'demo' };
    store.appendMessage(conv.id, userMsg);
    store.appendMessage(conv.id, reply);
    setInput('');
    const proj = projects.find((p) => p.id === pid) ?? null;
    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);
    const blocks: AssistantBlock[] = [];
    try {
      await assistantProvider.respond(
        { question, history: conv.messages, project: proj, analysis: proj ? analysisProvider.getAnalysis(proj) : null },
        (b) => {
          blocks.push(b);
          useAssistantStore.getState().updateMessage(conv.id, reply.id, { blocks: [...blocks] });
        },
        controller.signal,
      );
      const summary = blocks.find((b) => b.type === 'paragraph');
      useAssistantStore.getState().updateMessage(conv.id, reply.id, {
        status: 'complete',
        content: summary && summary.type === 'paragraph' ? summary.text : '',
        blocks: controller.signal.aborted ? [...blocks, { type: 'note', text: 'Réponse interrompue.' }] : blocks,
      });
    } catch {
      useAssistantStore.getState().updateMessage(conv.id, reply.id, { status: 'error', blocks: [{ type: 'note', text: 'Une erreur est survenue pendant la génération de la réponse.' }] });
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }

  const changeProject = (id: string | null) => {
    if (active && active.messages.length > 0) {
      // Une conversation reste liée à son projet : on en démarre une nouvelle.
      setActiveId(null);
      setDraftProject(id);
    } else if (active) {
      useAssistantStore.getState().setConversationProject(active.id, id);
    } else {
      setDraftProject(id);
    }
  };

  if (!hydrated) {
    return (
      <div className="p-6">
        <Skeleton className="h-[70vh]" />
      </div>
    );
  }

  const chat = (
    <div className="flex h-[calc(100vh-3.5rem-3.5rem)] min-w-0 flex-1 flex-col lg:h-screen">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          {project ? <Artwork hue={project.track.artworkHue} title={project.name} size={32} /> : <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-card"><Bot size={15} className="text-violet" /></div>}
          <div>
            <h1 className="text-sm font-semibold">Assistant SONAR</h1>
            <p className="text-2xs text-fg-muted">{project ? `Contexte : ${project.name}` : 'Choisissez un projet analysé'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ProjectPicker projects={projects} value={projectId} onChange={changeProject} />
          <Tooltip content="Réponses générées à partir des données de démonstration. Aucun modèle de langage n’est connecté.">
            <Badge tone="demo">
              <FlaskConical size={11} /> Démo
            </Badge>
          </Tooltip>
        </div>
      </header>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6" aria-live="polite">
        <div className="mx-auto max-w-3xl space-y-6">
          {!active || active.messages.length === 0 ? (
            <div className="pt-6 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-card">
                <Bot size={20} className="text-violet" />
              </div>
              <h2 className="mt-4 text-lg font-semibold">Que voulez-vous comprendre ?</h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-fg-muted">
                Interrogez l’analyse d’un morceau. Les réponses citent des passages précis : cliquez sur un horodatage pour l’écouter.
              </p>
              <div className="mx-auto mt-6 grid max-w-2xl gap-2 sm:grid-cols-2">
                {suggestedQuestions.map((q) => (
                  <button key={q} type="button" onClick={() => void send(q)} disabled={streaming} className="rounded-xl border border-line bg-card px-4 py-3 text-left text-sm text-fg-muted transition-colors hover:border-violet/40 hover:text-fg">
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            active.messages.map((m) => (
              <div key={m.id} className={cn('flex gap-3', m.role === 'user' && 'flex-row-reverse')}>
                <div className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border', m.role === 'user' ? 'border-accent/30 bg-accent-soft text-accent' : 'border-violet/30 bg-violet-soft text-violet')}>
                  {m.role === 'user' ? <User size={14} /> : <Bot size={14} />}
                </div>
                <div className={cn('min-w-0 max-w-[85%] animate-fade-in', m.role === 'user' ? 'rounded-2xl rounded-tr-sm bg-accent/15 px-4 py-2.5 text-sm text-fg' : 'flex-1')}>
                  {m.role === 'user' ? (
                    m.content
                  ) : (
                    <>
                      <MessageBlocks blocks={m.blocks} />
                      {m.status === 'streaming' && (
                        <span className="mt-2 inline-flex gap-1" aria-label="Réponse en cours">
                          {[0, 1, 2].map((i) => (
                            <span key={i} className="h-1.5 w-1.5 animate-pulse2 rounded-full bg-violet" style={{ animationDelay: `${i * 150}ms` }} />
                          ))}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="border-t border-line-soft px-4 py-3 sm:px-6">
        <form
          className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-line bg-card p-2 focus-within:border-accent/50"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <label htmlFor="chat-input" className="sr-only">
            Votre question
          </label>
          <textarea
            id="chat-input"
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            placeholder={project ? `Posez une question sur « ${project.name} »…` : 'Posez une question…'}
            className="max-h-40 min-h-[36px] flex-1 resize-none bg-transparent px-2 py-2 text-sm text-fg placeholder:text-fg-faint focus:outline-none"
            maxLength={1000}
          />
          {streaming ? (
            <Button variant="secondary" size="icon" aria-label="Arrêter la génération" onClick={() => abortRef.current?.abort()}>
              <Square size={13} />
            </Button>
          ) : (
            <Button type="submit" variant="primary" size="icon" aria-label="Envoyer" disabled={!input.trim()}>
              <ArrowUp size={16} />
            </Button>
          )}
        </form>
        <p className="mx-auto mt-1.5 max-w-3xl text-center text-[10px] text-fg-faint">Entrée pour envoyer · Maj+Entrée pour un saut de ligne · Mode démonstration : aucune donnée n’est envoyée à un service externe.</p>
      </div>
      {project && <PlayerBar />}
    </div>
  );

  return (
    <div className="flex">
      <aside aria-label="Historique des conversations" className="hidden w-64 shrink-0 flex-col border-r border-line-soft bg-bg-3/50 md:flex lg:h-screen">
        <div className="p-3">
          <Button
            variant="secondary"
            className="w-full"
            leftIcon={<MessageSquarePlus size={15} />}
            onClick={() => {
              setActiveId(null);
              setInput('');
            }}
          >
            Nouvelle conversation
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {conversations.length === 0 ? (
            <EmptyState title="Aucune conversation" description="Vos échanges seront conservés dans ce navigateur." className="py-8" />
          ) : (
            <ul className="space-y-0.5">
              {[...conversations]
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                .map((c) => {
                  const p = allProjects.find((x) => x.id === c.projectId);
                  return (
                    <li key={c.id} className="group relative">
                      <button
                        type="button"
                        onClick={() => setActiveId(c.id)}
                        aria-current={c.id === activeId ? 'true' : undefined}
                        className={cn('w-full rounded-lg px-3 py-2 pr-8 text-left transition-colors', c.id === activeId ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]')}
                      >
                        <span className="block truncate text-[13px] text-fg">{c.title}</span>
                        <span className="block truncate text-2xs text-fg-faint">
                          {p?.name ?? 'Sans projet'} · {formatRelative(c.updatedAt)}
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Supprimer la conversation « ${c.title} »`}
                        onClick={() => {
                          useAssistantStore.getState().deleteConversation(c.id);
                          if (c.id === activeId) setActiveId(null);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-fg-faint opacity-0 transition-opacity hover:text-danger focus:opacity-100 group-hover:opacity-100"
                      >
                        <Trash2 size={13} />
                      </button>
                    </li>
                  );
                })}
            </ul>
          )}
        </div>
      </aside>
      {project ? <PlayerProvider project={project}>{chat}</PlayerProvider> : chat}
    </div>
  );
}
