import { useEffect, useState } from 'react'
import { AlertTriangle, Trash2, UserRound } from 'lucide-react'
import { api, errorText } from '../api'
import { useToast } from '../context'
import { Modal, Spinner } from './ui'

/**
 * Deletes a PO added by mistake with everything recorded on it. Shows first what goes (allocations, invoices, cost
 * splits, line charges, rewards) and what stays: the people, flagged as needing a PO, and its positions without a PO.
 */
export function PoPurgeDialog({ po, onClose, onDone }) {
  const toast = useToast()
  const [impact, setImpact] = useState(null)
  const [error, setError] = useState('')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.get(`/api/purchase-orders/${po.poId}/delete-everything`).then(setImpact).catch((e) => setError(errorText(e)))
  }, [po.poId])
  const matches = typed.trim().toLowerCase() === po.poNumber.toLowerCase()
  const go = async () => {
    setBusy(true)
    try {
      const r = await api.post(`/api/purchase-orders/${po.poId}/delete-everything`, { confirm: typed.trim() })
      const flagged = r.people.filter((p) => p.needsPo).length
      toast.success(`PO ${po.poNumber} deleted`, flagged ? `${flagged} ${flagged === 1 ? 'person needs' : 'people need'} a PO now: see the bell.` : 'Everything on it was removed.')
      onDone()
    } catch (e) { toast.error('Could not delete the PO', errorText(e)) } finally { setBusy(false) }
  }
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`
  const goes = impact ? [
    impact.allocations > 0 && n(impact.allocations, 'allocation (who was on which line, with its dates and rates)', 'allocations (who was on which line, with their dates and rates)'),
    impact.invoicesDeleted.length > 0 && `${n(impact.invoicesDeleted.length, 'invoice', 'invoices')}: ${impact.invoicesDeleted.join(', ')}`,
    impact.invoicesChanged.length > 0 && `this PO's lines on ${impact.invoicesChanged.join(', ')} (they also bill other POs, so they stay without them)`,
    impact.costSplits > 0 && n(impact.costSplits, 'cost split', 'cost splits'),
    impact.lineCharges > 0 && n(impact.lineCharges, 'line charge', 'line charges'),
    impact.rewards > 0 && n(impact.rewards, 'reward billed on it', 'rewards billed on it'),
    `the PO and its ${n(impact.lineItems, 'line item', 'line items')}`,
  ].filter(Boolean) : []
  const flagged = impact?.people.filter((p) => p.needsPo) || []
  const others = impact?.people.filter((p) => !p.needsPo) || []
  return (
    <Modal open onClose={onClose} title={`Delete PO ${po.poNumber} with everything on it`} width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-danger" onClick={go} disabled={!impact || !matches || busy}>{busy ? <Spinner className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}Delete PO and everything on it</button></>}>
      {error ? <p className="text-sm text-rose-600">{error}</p> : !impact ? <div className="flex justify-center py-8"><Spinner className="h-6 w-6" /></div> : (
        <div className="space-y-4 text-sm">
          <p className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-rose-800 dark:bg-rose-500/10 dark:text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>For a PO added by mistake. This can't be undone: the history keeps a note of what was deleted, not the records themselves.</span>
          </p>
          <div>
            <p className="label">Deleted</p>
            <ul className="list-disc space-y-0.5 pl-5">{goes.map((g) => <li key={g}>{g}</li>)}</ul>
          </div>
          <div>
            <p className="label">Kept</p>
            {flagged.length > 0 ? (
              <>
                <p className="mb-1.5">{flagged.length === 1 ? 'This person stays' : `These ${flagged.length} people stay`} in the system and {flagged.length === 1 ? 'is' : 'are'} flagged as <b>needing a PO</b> (in the bell), to be put on the right PO line from their start:</p>
                <ul className="space-y-1">{flagged.map((p) => (
                  <li key={p.id} className="flex items-center gap-2"><UserRound className="h-3.5 w-3.5 text-slate-400" /><span className="font-medium">{p.name}</span>
                    <span className="text-xs text-slate-500">{p.employeeId}</span>
                    {p.joiningSoon && <span className="rounded bg-sky-50 px-1.5 text-[11px] font-semibold text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">Joining soon</span>}</li>
                ))}</ul>
              </>
            ) : <p>Nobody is on this PO now.</p>}
            {others.length > 0 && <p className="mt-1.5 text-xs text-slate-500">Also kept, without their past time on this PO: {others.map((p) => p.name).join(', ')} (they have left or are on another PO).</p>}
            {impact.openPositions > 0 && <p className="mt-1.5">{n(impact.openPositions, 'open position stays', 'open positions stay')}, without a PO (shown as waiting for a PO).</p>}
          </div>
          <label className="block"><span className="label">Type the PO number to confirm</span>
            <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={po.poNumber} autoComplete="off" autoFocus /></label>
        </div>
      )}
    </Modal>
  )
}
