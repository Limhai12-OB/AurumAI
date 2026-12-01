import { Activity, Bell, CircleDollarSign, Pencil, Plus, SearchX, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { EmptyState } from '@/components/shared/EmptyState'
import { NativeSelect } from '@/components/shared/NativeSelect'
import { Panel } from '@/components/shared/Panel'
import { SimTag } from '@/components/shared/SimTag'
import { StatCard } from '@/components/shared/StatCard'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { AlertFormDialog } from '@/features/alerts/AlertFormDialog'
import { describeAlertCondition } from '@/features/alerts/alert-utils'
import { cn, formatLocalDateTime } from '@/lib/utils'
import { getReferencePrice } from '@/services/market-data'
import { useMarketVersion } from '@/store/market-store'
import { useAlertStore } from '@/store/alert-store'
import type { Alert, AlertStatus } from '@/types'

const statusStyle: Record<AlertStatus, string> = {
  active: 'border-bull/30 bg-bull/10 text-bull',
  paused: 'border-border bg-muted text-muted-foreground',
  triggered: 'border-primary/30 bg-primary/10 text-primary',
}

export default function AlertsPage() {
  const { alerts, addAlert, updateAlert, removeAlert, toggleAlert, restoreSamples } = useAlertStore()
  const [statusFilter, setStatusFilter] = useState<AlertStatus | 'all'>('all')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Alert | null>(null)
  const [deleting, setDeleting] = useState<Alert | null>(null)

  useMarketVersion()
  const referencePrice = getReferencePrice()
  const sorted = [...alerts].sort((a, b) => b.createdAt - a.createdAt)
  const filtered = sorted.filter((a) => statusFilter === 'all' || a.status === statusFilter)
  const count = (status: AlertStatus) => alerts.filter((a) => a.status === status).length

  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }

  return (
    <div className="space-y-3 xl:space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:gap-4">
        <StatCard label="Total alerts" value={alerts.length} />
        <StatCard label="Active" value={count('active')} tone="bullish" />
        <StatCard label="Paused" value={count('paused')} />
        <StatCard label="Triggered" value={count('triggered')} hint="Sample state only — alerts are not evaluated" />
      </div>

      <Panel
        title="Alerts"
        tag="Mock · no monitoring"
        bodyClassName="p-0"
        actions={
          <>
            <NativeSelect aria-label="Filter by status" className="w-32" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="triggered">Triggered</option>
            </NativeSelect>
            <Button size="sm" onClick={openCreate}><Plus aria-hidden /> New alert</Button>
          </>
        }
      >
        {alerts.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="No alerts yet"
            description="Create a mock price or indicator alert, or restore the sample alerts."
            action={
              <div className="flex gap-2">
                <Button size="sm" onClick={openCreate}><Plus aria-hidden /> New alert</Button>
                <Button size="sm" variant="outline" onClick={restoreSamples}>Restore samples</Button>
              </div>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title={`No ${statusFilter} alerts`}
            action={<Button variant="outline" size="sm" onClick={() => setStatusFilter('all')}>Show all</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Enabled</th>
                  <th>Alert</th>
                  <th>Type</th>
                  <th>Condition</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((alert) => {
                  const TypeIcon = alert.type === 'price' ? CircleDollarSign : Activity
                  return (
                    <tr key={alert.id}>
                      <td>
                        <Switch
                          checked={alert.status === 'active'}
                          onCheckedChange={() => toggleAlert(alert.id)}
                          aria-label={`${alert.status === 'active' ? 'Disable' : 'Enable'} ${alert.name}`}
                        />
                      </td>
                      <td>
                        <span className="flex items-center gap-1.5 font-medium text-foreground">
                          {alert.name}
                          {alert.sample && <SimTag label="Sample" />}
                        </span>
                        {alert.note && <span className="block max-w-64 truncate text-[11px] text-muted-foreground">{alert.note}</span>}
                      </td>
                      <td>
                        <span className="flex items-center gap-1.5 capitalize text-muted-foreground">
                          <TypeIcon className="size-3.5" aria-hidden /> {alert.type}
                        </span>
                      </td>
                      <td className="num">{describeAlertCondition(alert)}</td>
                      <td>
                        <span className={cn('rounded-sm border px-1.5 py-0.5 text-[11px] font-medium capitalize', statusStyle[alert.status])}>{alert.status}</span>
                      </td>
                      <td className="num text-muted-foreground">{formatLocalDateTime(alert.createdAt)}</td>
                      <td className="col-actions">
                        <div className="flex justify-end gap-0.5">
                          <Button
                            variant="ghost" size="icon-sm" aria-label={`Edit ${alert.name}`} title="Edit"
                            onClick={() => {
                              setEditing(alert)
                              setFormOpen(true)
                            }}
                          >
                            <Pencil aria-hidden />
                          </Button>
                          <Button variant="ghost" size="icon-sm" aria-label={`Delete ${alert.name}`} title="Delete" onClick={() => setDeleting(alert)}>
                            <Trash2 aria-hidden />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <AlertFormDialog
        open={formOpen}
        alert={editing}
        referencePrice={referencePrice}
        onOpenChange={setFormOpen}
        onSubmit={(draft) => (editing ? updateAlert(editing.id, draft) : addAlert(draft))}
      />
      <ConfirmDialog
        open={deleting !== null}
        title="Delete alert?"
        description={deleting ? `“${deleting.name}” will be removed from this browser.` : ''}
        onConfirm={() => deleting && removeAlert(deleting.id)}
        onOpenChange={(open) => !open && setDeleting(null)}
      />
    </div>
  )
}
