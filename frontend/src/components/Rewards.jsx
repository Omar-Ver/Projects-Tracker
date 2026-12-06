import { useEffect, useMemo, useState } from 'react'
import { Gift, Plus, Trash2 } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money } from '../format'
import { ConfirmDialog, IconButton, Spinner } from './ui'
import { RewardModal } from './RewardModal'

export const monthLabel = (y, m) => new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

/** Employee profile: one-time rewards with "Add reward" and delete (until invoiced). */
export function RewardsSection({ emp }) {
  const { can } = useAuth()
  const { version, refresh } = useSystem()
  const toast = useToast()
  const [rows, setRows] = useState(null)
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { api.get(`/api/employees/${emp.id}/rewards`).then(setRows).catch(() => setRows([])) }, [emp.id, version])

  const remove = async () => {
    setBusy(true)
    try {
      await api.del(`/api/employees/${emp.id}/rewards/${deleting.id}`)
      toast.success('Reward removed', `${money(deleting.amount, deleting.currency)} · ${monthLabel(deleting.year, deleting.month)}`)
      setDeleting(null); refresh()
    } catch (e) { toast.error('Could not remove reward', errorText(e)); setDeleting(null) } finally { setBusy(false) }
  }

  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 font-semibold"><Gift className="h-4 w-4 text-emerald-500" />One-time rewards</h2>
        {can.emp.edit && emp.status !== 'RESIGNED' && (
          <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" />Add reward</button>
        )}
      </div>
      {!rows ? <div className="flex justify-center p-4"><Spinner /></div> : rows.length === 0 ? (
        <p className="text-sm text-slate-500">No rewards yet. A reward the client grants is billed once, on the chosen month's invoice.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start gap-3 py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <p><b className="tabular-nums">{money(r.amount, r.currency)}</b> · {monthLabel(r.year, r.month)}</p>
                <p className="text-xs text-slate-500">
                  PO {r.poNumber} · line {r.lineNumber}{r.reference ? ` · ref ${r.reference}` : ''}{r.note ? ` · ${r.note}` : ''}
                </p>
                <p className="text-xs text-slate-400">Added {fmtDate(r.createdAt?.slice(0, 10))}{r.createdBy ? ` by ${r.createdBy}` : ''}</p>
              </div>
              {r.invoicedOn.length > 0
                ? <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" title={r.invoicedOn.join(', ')}>Invoiced</span>
                : <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">Not invoiced yet</span>}
              {can.del.employees && r.invoicedOn.length === 0 && <IconButton icon={Trash2} label="Remove reward" danger onClick={() => setDeleting(r)} />}
            </li>
          ))}
        </ul>
      )}
      {adding && <RewardModal emp={emp} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); refresh() }} />}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} busy={busy} title="Remove reward?" confirmLabel="Remove reward">
        <p>Remove the {deleting && money(deleting.amount, deleting.currency)} reward for {deleting && monthLabel(deleting.year, deleting.month)}? It will no longer appear on that month's invoice.</p>
      </ConfirmDialog>
    </section>
  )
}

// the pop-up lives in its own file; re-exported so existing imports keep working
export { RewardModal } from './RewardModal'
