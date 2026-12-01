import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { createId } from '@/lib/utils'
import { getSampleJournalEntries } from '@/services/mock-journal'
import type { JournalDraft, JournalEntry } from '@/types'

interface JournalState {
  entries: JournalEntry[]
  addEntry: (draft: JournalDraft) => void
  updateEntry: (id: string, draft: JournalDraft) => void
  removeEntry: (id: string) => void
  restoreSamples: () => void
}

export const useJournalStore = create<JournalState>()(
  persist(
    (set) => ({
      entries: getSampleJournalEntries(),
      addEntry: (draft) =>
        set((s) => {
          const now = Date.now()
          return { entries: [{ ...draft, id: createId('trade'), createdAt: now, updatedAt: now }, ...s.entries] }
        }),
      updateEntry: (id, draft) =>
        set((s) => ({ entries: s.entries.map((e) => (e.id === id ? { ...e, ...draft, updatedAt: Date.now() } : e)) })),
      removeEntry: (id) => set((s) => ({ entries: s.entries.filter((e) => e.id !== id) })),
      restoreSamples: () =>
        set((s) => ({ entries: [...s.entries.filter((e) => !e.sample), ...getSampleJournalEntries()] })),
    }),
    { name: 'aurumai.journal', version: 1 },
  ),
)
