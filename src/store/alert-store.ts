import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { createId } from '@/lib/utils'
import { getSampleAlerts } from '@/services/mock-alerts'
import type { Alert, AlertDraft } from '@/types'

interface AlertState {
  alerts: Alert[]
  addAlert: (draft: AlertDraft) => void
  updateAlert: (id: string, draft: AlertDraft) => void
  removeAlert: (id: string) => void
  /** Enables a paused or triggered alert, pauses an active one. */
  toggleAlert: (id: string) => void
  restoreSamples: () => void
}

export const useAlertStore = create<AlertState>()(
  persist(
    (set) => ({
      alerts: getSampleAlerts(),
      addAlert: (draft) => set((s) => ({ alerts: [{ ...draft, id: createId('alert'), createdAt: Date.now() }, ...s.alerts] })),
      updateAlert: (id, draft) => set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, ...draft } : a)) })),
      removeAlert: (id) => set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) })),
      toggleAlert: (id) =>
        set((s) => ({
          alerts: s.alerts.map((a) => (a.id === id ? { ...a, status: a.status === 'active' ? 'paused' : 'active' } : a)),
        })),
      restoreSamples: () => set((s) => ({ alerts: [...s.alerts.filter((a) => !a.sample), ...getSampleAlerts()] })),
    }),
    { name: 'aurumai.alerts', version: 1 },
  ),
)
