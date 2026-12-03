import type { DataOrigin, ISODate, LaneKind, Seconds, TimeRef } from './common';

export type AssistantBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'metrics'; items: { label: string; value: string }[] }
  | { type: 'timestamps'; refs: TimeRef[] }
  | { type: 'excerpt'; label: string; start: Seconds; end: Seconds; lane: LaneKind }
  | { type: 'note'; text: string };

export type ChatRole = 'user' | 'assistant';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  createdAt: ISODate;
  /** Texte brut (question utilisateur ou résumé de la réponse). */
  content: string;
  blocks: AssistantBlock[];
  status: 'complete' | 'streaming' | 'error';
  origin: DataOrigin;
}

export interface ChatConversation {
  id: string;
  title: string;
  projectId: string | null;
  createdAt: ISODate;
  updatedAt: ISODate;
  messages: ChatMessage[];
}
