'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appConfig } from '@/config/app';
import type { ChatConversation, ChatMessage } from '@/types';

interface AssistantState {
  conversations: ChatConversation[];
  createConversation: (conv: ChatConversation) => void;
  appendMessage: (conversationId: string, message: ChatMessage) => void;
  updateMessage: (conversationId: string, messageId: string, patch: Partial<ChatMessage>) => void;
  renameConversation: (id: string, title: string) => void;
  setConversationProject: (id: string, projectId: string | null) => void;
  deleteConversation: (id: string) => void;
  clearAll: () => void;
}

const touch = (c: ChatConversation): ChatConversation => ({ ...c, updatedAt: new Date().toISOString() });

export const useAssistantStore = create<AssistantState>()(
  persist(
    (set) => ({
      conversations: [],
      createConversation: (conv) => set((s) => ({ conversations: [conv, ...s.conversations] })),
      appendMessage: (cid, message) =>
        set((s) => ({ conversations: s.conversations.map((c) => (c.id === cid ? touch({ ...c, messages: [...c.messages, message] }) : c)) })),
      updateMessage: (cid, mid, patch) =>
        set((s) => ({
          conversations: s.conversations.map((c) =>
            c.id === cid ? { ...c, messages: c.messages.map((m) => (m.id === mid ? { ...m, ...patch } : m)) } : c,
          ),
        })),
      renameConversation: (id, title) => set((s) => ({ conversations: s.conversations.map((c) => (c.id === id ? { ...c, title } : c)) })),
      setConversationProject: (id, projectId) =>
        set((s) => ({ conversations: s.conversations.map((c) => (c.id === id ? touch({ ...c, projectId }) : c)) })),
      deleteConversation: (id) => set((s) => ({ conversations: s.conversations.filter((c) => c.id !== id) })),
      clearAll: () => set({ conversations: [] }),
    }),
    {
      name: `${appConfig.storageKey}.assistant`,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      // Les messages en cours de génération ne sont pas restaurés comme « en cours ».
      partialize: (s) => ({
        conversations: s.conversations.map((c) => ({
          ...c,
          messages: c.messages.map((m) => (m.status === 'streaming' ? { ...m, status: 'complete' as const } : m)),
        })),
      }),
    },
  ),
);
