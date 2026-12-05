import { useEffect, useMemo, useState } from 'react'
import { Gift, Plus, Trash2 } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money } from '../format'
import { ConfirmDialog, Field, IconButton, Modal, Spinner } from './ui'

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

/** Pop-up: amount, billing month, PO number and line item the reward is billed against, reference, note. */
export function RewardModal({ emp, onClose, onSaved }) {
  const toast = useToast()
  const { date } = useSystem()
  const cur = emp.currentAssignment
  const [pos, setPos] = useState(null)
  const [f, setF] = useState({ amount: '', month: date?.systemDate?.slice(0, 7) || '', poId: '', lineItemId: '', reference: '', note: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api.get('/api/purchase-orders').then((list) => {
      setPos(list)
      const mine = cur && list.find((p) => p.poNumber === cur.poNumber)
      if (mine) setF((x) => ({ ...x, poId: String(mine.id), lineItemId: String(cur.lineItemId) }))
    }).catch(() => setPos([]))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const po = useMemo(() => (pos || []).find((p) => String(p.id) === f.poId), [pos, f.poId])
  const line = po?.lineItems.find((l) => String(l.id) === f.lineItemId)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value, ...(k === 'poId' ? { lineItemId: '' } : {}) }))

  const save = async () => {
    setSaving(true); setErrors({})
    try {
      await api.post(`/api/employees/${emp.id}/rewards`, {
        amount: f.amount === '' ? null : Number(f.amount), month: f.month, lineItemId: f.lineItemId ? Number(f.lineItemId) : null,
        reference: f.reference || null, note: f.note || null,
      })
      toast.success('Reward added', `${money(Number(f.amount), po?.currency)} will be billed on the ${monthLabel(...f.month.split('-').map(Number))} invoice.`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not add reward', errorText(e)) } finally { setSaving(false) }
  }

  const ready = Number(f.amount) > 0 && f.month && f.lineItemId
  return (
    <Modal open onClose={onClose} title={`Add one-time reward · ${emp.fullName}`} width="max-w-xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!ready || saving} onClick={save}>Add reward</button></>}>
      {!pos ? <div className="flex justify-center p-6"><Spinner /></div> : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Reward amount${po ? ` (${po.currency})` : ''}`} required error={errors.amount}>
              <input type="number" min="0" step="0.01" autoFocus className={`input ${errors.amount ? 'input-error' : ''}`} value={f.amount} onChange={set('amount')} placeholder="e.g. 5000" />
            </Field>
            <Field label="Invoice month" required error={errors.month} hint="Billed once, on this month's invoice">
              <input type="month" className={`input ${errors.month ? 'input-error' : ''}`} value={f.month} onChange={set('month')} />
            </Field>
            <Field label="PO number" required>
              <select className="input" value={f.poId} onChange={set('poId')}>
                <option value="">Select the PO…</option>
                {pos.map((p) => <option key={p.id} value={p.id}>{p.poNumber} · {p.projectName}{p.status !== 'ACTIVE' ? ` (${p.status.toLowerCase()})` : ''}</option>)}
              </select>
            </Field>
            <Field label="Line item" required error={errors.lineItemId} hint={po ? 'The PO line the reward is billed against' : 'Choose the PO first'}>
              <select className="input" value={f.lineItemId} onChange={set('lineItemId')} disabled={!po}>
                <option value="">Select the line…</option>
                {po?.lineItems.map((l) => <option key={l.id} value={l.id}>Line {l.lineNumber} · {l.description}</option>)}
              </select>
            </Field>
            <Field label="Reference no." hint="e.g. the client's approval number (optional)">
              <input className="input" maxLength={100} value={f.reference} onChange={set('reference')} />
            </Field>
            <Field label="Note" hint="Shown on the invoice line (optional)">
              <input className="input" maxLength={500} value={f.note} onChange={set('note')} placeholder="e.g. Q4 performance reward" />
            </Field>
          </div>
          {ready && po && line && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
              <b>{money(Number(f.amount), po.currency)}</b> will appear once on the <b>{monthLabel(...f.month.split('-').map(Number))}</b> invoice
              as a separate line: PO <b>{po.poNumber}</b>, line {line.lineNumber}, {emp.fullName} ({emp.employeeId}), "One-time reward".
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
