// Add a one-time reward: from a profile (the person is known) or from the Rewards page (pick them by HR code first).
import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { money, plainAmount } from '../format'
import { Field, Modal, Spinner } from './ui'

const monthLabel = (y, m) => new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

/** A person as the pop-up needs them, from a full profile or a row of the employee list. */
const asPerson = (e) => e && ({
  id: e.id, fullName: e.fullName, employeeId: e.employeeId, role: e.role, status: e.status,
  projectName: e.projectName ?? e.currentAssignment?.projectName,
  poNumber: e.currentPoNumber ?? e.currentAssignment?.poNumber,
  lineNumber: e.currentLineNumber ?? e.currentAssignment?.lineNumber,
  lineItemId: e.currentLineItemId ?? e.currentAssignment?.lineItemId,
  salary: e.monthlySalary,
})

/**
 * Who (picked by HR code when opened without a person), amount, billing month, PO and line (the person's current ones
 * by default, changeable), reference, note; then the person's total for that month before it is added.
 * A month after the PO ended, or a closed / ended PO, asks "add it anyway?"; on yes the reward gets a note saying so.
 */
export function RewardModal({ emp, onClose, onSaved }) {
  const toast = useToast()
  const { can } = useAuth()
  const { date } = useSystem()
  const [person, setPerson] = useState(() => asPerson(emp))
  const [pos, setPos] = useState(null)
  const [f, setF] = useState({ amount: '', month: date?.systemDate?.slice(0, 7) || '', poId: '', lineItemId: '', reference: '', note: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [afterEnd, setAfterEnd] = useState(null)   // { reason, nextLineItemId?, nextLine? }: the server's "after the PO ended" answer, waiting for a choice
  const [chargeKind, setChargeKind] = useState('Monthly award')
  const [total, setTotal] = useState(null)

  useEffect(() => { api.get('/api/purchase-orders').then(setPos).catch(() => setPos([])) }, [])
  // their current PO and line, by default
  useEffect(() => {
    if (!pos || !person) return
    const mine = person.poNumber && pos.find((p) => p.poNumber === person.poNumber)
    setF((x) => ({ ...x, poId: mine ? String(mine.id) : '', lineItemId: mine && person.lineItemId ? String(person.lineItemId) : '' }))
  }, [pos, person])
  // what they are already billed that month
  useEffect(() => {
    if (!person || !/^\d{4}-\d{2}$/.test(f.month)) { setTotal(null); return undefined }
    let cancel = false
    api.get(`/api/employees/${person.id}/rewards/month-total?month=${f.month}`)
      .then((t) => !cancel && setTotal(t)).catch(() => !cancel && setTotal(null))
    return () => { cancel = true }
  }, [person, f.month])

  const po = useMemo(() => (pos || []).find((p) => String(p.id) === f.poId), [pos, f.poId])
  const line = po?.lineItems.find((l) => String(l.id) === f.lineItemId)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value, ...(k === 'poId' ? { lineItemId: '' } : {}) }))
  const isCurrent = po && line && person && po.poNumber === person.poNumber && String(line.id) === String(person.lineItemId)

  // confirmed: add it on the ended PO anyway; moveTo: { lineItemId, kind } = charge it on the following PO's line instead
  const save = async (confirmed = false, moveTo = null) => {
    setSaving(true); setErrors({})
    try {
      await api.post(`/api/employees/${person.id}/rewards`, {
        amount: f.amount === '' ? null : Number(f.amount), month: f.month,
        lineItemId: moveTo ? Number(moveTo.lineItemId) : f.lineItemId ? Number(f.lineItemId) : null,
        movedFromLineItemId: moveTo && f.lineItemId ? Number(f.lineItemId) : null, chargeKind: (moveTo || confirmed) ? (chargeKind.trim() || null) : null,
        reference: f.reference || null, note: f.note || null, afterPoEnd: (confirmed && !moveTo) || null,
      })
      setAfterEnd(null)
      toast.success('Reward added', `${person.fullName}: ${money(Number(f.amount), po?.currency)} on the ${monthLabel(...f.month.split('-').map(Number))} invoice${moveTo ? ` on ${afterEnd?.nextLine}, deducted from that line` : confirmed ? ' (after the PO end, noted on the reward)' : ''}.`)
      onSaved()
    } catch (e) {
      if (e.status === 409 && e.fieldErrors?.afterPoEnd) { setAfterEnd({ reason: e.fieldErrors.afterPoEnd, nextLineItemId: e.fieldErrors.nextLineItemId, nextLine: e.fieldErrors.nextLine }); return }
      setAfterEnd(null)
      setErrors(e.fieldErrors || {}); toast.error('Could not add reward', errorText(e))
    } finally { setSaving(false) }
  }

  const ready = person && Number(f.amount) > 0 && f.month && f.lineItemId
  const amount = Number(f.amount) || 0
  const currency = total?.currency || po?.currency || ''
  return (
    <>
      <Modal open={!afterEnd} onClose={onClose} title={person ? `Add one-time reward · ${person.fullName}` : 'Add one-time reward: choose the person'} width="max-w-xl"
        footer={<>
          {person && !emp && <button className="btn-ghost mr-auto" onClick={() => setPerson(null)}>Change person</button>}
          <button className="btn-secondary" onClick={onClose}>Cancel</button>
          {person && <button className="btn-primary" disabled={!ready || saving} onClick={() => save(false)}>{saving && <Spinner className="h-4 w-4" />}Add reward</button>}
        </>}>
        {!person ? <PersonPicker onPick={setPerson} /> : !pos ? <div className="flex justify-center p-6"><Spinner /></div> : (
          <div className="space-y-4">
            {/* who it is for */}
            <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
              <p className="flex flex-wrap items-center gap-2">
                <b>{person.fullName}</b>
                <span className="rounded bg-white px-1.5 font-mono text-xs dark:bg-slate-900">{person.employeeId}</span>
                {person.status && <span className="text-xs text-slate-500">{person.status.replace(/_/g, ' ').toLowerCase()}</span>}
              </p>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-4">
                <div><dt className="text-slate-500">Role</dt><dd className="font-medium">{person.role || '—'}</dd></div>
                <div><dt className="text-slate-500">Project</dt><dd className="font-medium">{person.projectName || '—'}</dd></div>
                <div><dt className="text-slate-500">Current PO / line</dt><dd className="font-medium">{person.poNumber ? `${person.poNumber} · L${person.lineNumber ?? '?'}` : 'None'}</dd></div>
                {can.see.salary && <div><dt className="text-slate-500">Current salary</dt><dd className="font-medium tabular-nums">{person.salary != null ? plainAmount(person.salary) : '—'}</dd></div>}
              </dl>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={`Reward amount${po ? ` (${po.currency})` : ''}`} required error={errors.amount}>
                <input type="number" min="0" step="0.01" autoFocus className={`input ${errors.amount ? 'input-error' : ''}`} value={f.amount} onChange={set('amount')} placeholder="e.g. 5000" />
              </Field>
              <Field label="Invoice month" required error={errors.month} hint="Billed once, on this month's invoice">
                <input type="month" className={`input ${errors.month ? 'input-error' : ''}`} value={f.month} onChange={set('month')} />
              </Field>
              <Field label="PO number" required hint={isCurrent ? 'Their current PO and line' : person.poNumber ? `Their current PO is ${person.poNumber}` : 'They are on no PO now: choose one'}>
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
            {/* the month's total, before adding it */}
            {total && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-100">
                <p className="mb-2 font-semibold">{person.fullName} · {monthLabel(...f.month.split('-').map(Number))}</p>
                <dl className="space-y-1 tabular-nums">
                  <div className="flex justify-between gap-3"><dt>PO line billing for the month</dt><dd>{plainAmount(total.billing)}</dd></div>
                  {Number(total.rewards) > 0 && <div className="flex justify-between gap-3"><dt>Rewards already added</dt><dd>{plainAmount(total.rewards)}</dd></div>}
                  <div className="flex justify-between gap-3"><dt>This reward</dt><dd>{plainAmount(amount)}</dd></div>
                  <div className="flex justify-between gap-3 border-t border-emerald-200 pt-1 text-base font-bold dark:border-emerald-500/30">
                    <dt>Total for the month</dt><dd>{plainAmount(Number(total.billing) + Number(total.rewards) + amount)} {currency}</dd>
                  </div>
                </dl>
                {ready && po && line && <p className="mt-2 text-xs">Billed once as its own invoice line: PO <b>{po.poNumber}</b>, line {line.lineNumber}, "One-time reward".</p>}
              </div>
            )}
          </div>
        )}
      </Modal>
      <Modal open={!!afterEnd} onClose={() => setAfterEnd(null)} title="This PO has ended" width="max-w-lg"
        footer={<>
          <button className="btn-secondary mr-auto" onClick={() => setAfterEnd(null)}>Back</button>
          <button className={afterEnd?.nextLineItemId ? 'btn-secondary' : 'btn-primary'} disabled={saving} onClick={() => save(true)}>Keep on the ended PO</button>
          {afterEnd?.nextLineItemId && <button className="btn-primary" disabled={saving}
            onClick={() => save(true, { lineItemId: afterEnd.nextLineItemId })}>Charge to the following PO</button>}
        </>}>
        <div className="space-y-3 text-sm">
          <p>{afterEnd?.reason}</p>
          {afterEnd?.nextLineItemId ? (
            <p className="rounded-lg bg-indigo-50 p-3 text-indigo-900 dark:bg-indigo-500/10 dark:text-indigo-200">
              Charge it to <b>{afterEnd.nextLine}</b> instead? Once confirmed it is deducted from that line's budget, and both POs' history
              records that it was moved there.
            </p>
          ) : (
            <p className="text-slate-600 dark:text-slate-300">No following PO of this project covers that month. You can still add it on the ended PO; a note saying so is added automatically.</p>
          )}
          <Field label="What is this charge?" hint="Recorded with the charge and in the PO history">
            <div className="flex flex-wrap gap-2">
              {['Monthly award', 'Reallocation'].map((k) => (
                <button key={k} type="button" onClick={() => setChargeKind(k)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${chargeKind === k ? 'border-indigo-500 bg-indigo-600 text-white' : 'border-slate-200 dark:border-slate-700'}`}>{k}</button>
              ))}
              <input className="input h-8 min-w-[10rem] flex-1 py-1 text-xs" maxLength={60} placeholder="Other (type it)"
                value={['Monthly award', 'Reallocation'].includes(chargeKind) ? '' : chargeKind} onChange={(e) => setChargeKind(e.target.value)} />
            </div>
          </Field>
        </div>
      </Modal>
    </>
  )
}

/** Every HR code, searchable; picking one fills in the person. */
function PersonPicker({ onPick }) {
  const [all, setAll] = useState(null)
  const [q, setQ] = useState('')
  const [showLeft, setShowLeft] = useState(false)
  useEffect(() => { api.get('/api/employees').then(setAll).catch(() => setAll([])) }, [])
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (all || [])
      .filter((e) => (showLeft || e.status !== 'RESIGNED')
        && (!n || [e.employeeId, e.fullName, e.role, e.projectName, e.currentPoNumber].some((x) => x && String(x).toLowerCase().includes(n))))
      .sort((a, b) => String(a.employeeId).localeCompare(String(b.employeeId), undefined, { numeric: true }))
  }, [all, q, showLeft])
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input autoFocus className="input pl-9" placeholder="Search HR code, name, role, project or PO…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
      </div>
      <label className="flex items-center gap-2 text-xs text-slate-500">
        <input type="checkbox" className="h-3.5 w-3.5 accent-indigo-600" checked={showLeft} onChange={(e) => setShowLeft(e.target.checked)} />Include people who left
      </label>
      {!all ? <div className="flex justify-center p-6"><Spinner /></div> : (
        <ul className="max-h-[50vh] divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
          {shown.slice(0, 200).map((e) => (
            <li key={e.id}>
              <button className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-indigo-50 dark:hover:bg-[#4e5058]/30" onClick={() => onPick(asPerson(e))}>
                <span className="w-24 shrink-0 font-mono text-xs font-semibold">{e.employeeId}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{e.fullName}</span>
                  <span className="block truncate text-xs text-slate-500">{[e.role, e.projectName, e.currentPoNumber && `PO ${e.currentPoNumber}`].filter(Boolean).join(' · ')}</span>
                </span>
              </button>
            </li>
          ))}
          {shown.length === 0 && <li className="p-4 text-center text-sm text-slate-500">Nobody matches.</li>}
          {shown.length > 200 && <li className="p-2 text-center text-xs text-slate-500">Showing the first 200: search to narrow down.</li>}
        </ul>
      )}
    </div>
  )
}
