import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Trash2, Pencil, Receipt } from 'lucide-react'
import { api, errorText } from '../../api'
import { useToast } from '../../context'
import { fmtDate, plainAmount, fmtHc, todayIso, posId } from '../../format'
import { Field, IconButton, Modal, ProgressBar } from '../ui'
import PastWorkModal from '../PastWork'

/** Charges billed on one line without a candidate: amount per month, period and reason. */
export function LineCharges({ list, canDelete, onDelete }) {
  if (!list.length) return null
  return (
    <ul className="mt-2 space-y-1">
      {list.map((c) => (
        <li key={c.id} className="flex items-start gap-2 rounded-lg bg-orange-50 px-2 py-1 text-xs text-orange-900 ring-1 ring-inset ring-orange-500/20 dark:bg-orange-500/10 dark:text-orange-200">
          <Receipt className="mt-0.5 h-3 w-3 shrink-0" />
          <div className="min-w-0 flex-1">
            <p><b className="tabular-nums">{plainAmount(c.monthlyAmount)}/mo</b> · {fmtDate(c.from)} → {fmtDate(c.to)}
              <span className="text-orange-700/80 dark:text-orange-300/80"> · {plainAmount(c.total)} {c.currency} in total</span></p>
            <p className="break-words text-orange-800/90 dark:text-orange-200/90" title={`Added by ${c.createdBy || 'unknown'}`}>{c.reason}</p>
          </div>
          {canDelete && <IconButton icon={Trash2} label="Remove this charge" danger onClick={() => onDelete(c)} />}
        </li>
      ))}
    </ul>
  )
}

/**
 * Bill a charge or adjustment on a line without a candidate. It is billed like a person on the line:
 * the amount per month, pro-rated by day, for a whole month or for set dates. A reason is required.
 */
export function LineChargeModal({ po, li, onClose, onSaved }) {
  const toast = useToast()
  const today = todayIso()
  const [mode, setMode] = useState('month') // month | dates
  const [month, setMonth] = useState(today.slice(0, 7))
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [amount, setAmount] = useState(String(li.monthlyRate ?? ''))
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }
  const period = mode === 'month' ? (month ? { from: `${month}-01`, to: monthEnd(month) } : null) : { from, to }
  const ready = period?.from && period?.to && period.to >= period.from && amount !== '' && Number(amount) !== 0 && reason.trim()
  const save = async () => {
    setSaving(true); setErrors({})
    try {
      await api.post(`/api/purchase-orders/${po.poId ?? po.id}/line-items/${li.lineItemId}/charges`,
        { from: period.from, to: period.to, monthlyAmount: Number(amount), reason: reason.trim() })
      toast.success('Charge added', `${po.poNumber} line ${li.lineNumber}: ${plainAmount(Number(amount))} ${po.currency}/mo`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not add the charge', errorText(e)) } finally { setSaving(false) }
  }
  const outside = period?.from && (period.from < po.startDate || period.to > po.endDate)
  return (
    <Modal open onClose={onClose} title={`Add charge · ${po.poNumber} line ${li.lineNumber}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!ready || saving} onClick={save}>Add charge</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">{li.description} · line rate {plainAmount(li.monthlyRate)} {po.currency}/mo.
          {' '}Billed like a person on this line, without a candidate: the amount per month, pro-rated by day.</p>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2"><input type="radio" checked={mode === 'month'} onChange={() => setMode('month')} />A whole month</label>
          <label className="flex items-center gap-2"><input type="radio" checked={mode === 'dates'} onChange={() => setMode('dates')} />Specific dates</label>
        </div>
        {mode === 'month'
          ? <Field label="Month" required><input type="month" className="input sm:w-56" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
          : <div className="grid gap-3 sm:grid-cols-2">
              <Field label="From" required error={errors.from}><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
              <Field label="To" required error={errors.to}><input type="date" className="input" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
            </div>}
        <Field label={`Amount per month (${po.currency})`} required error={errors.monthlyAmount}
          hint="Defaults to the line rate. Use a negative amount for a credit.">
          <input type="number" step="0.01" className="input sm:w-56" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Reason" required error={errors.reason} hint="Shown on the invoice and in the PO history.">
          <textarea className="input min-h-[4.5rem]" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Client-approved extra hours for March, ref. CR-104" />
        </Field>
        {outside && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          This period is outside the PO dates ({fmtDate(po.startDate)} → {fmtDate(po.endDate)}). It is still billed on this PO.</p>}
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
          It shows on the monthly invoice and billing sheet of each month in the period as an adjustment (one month: one-off; longer: ongoing),
          and counts in the line's usage. Issued invoices never change.
        </p>
      </div>
    </Modal>
  )
}

/** Per-person usage of one PO line: billed to date, still to come, and share of what the line has used. */
export function LineUsers({ li, po, canEdit, canAddPast, canRatePast, onChanged }) {
  const [editing, setEditing] = useState(null) // { kind: 'person' | 'vacancy', ... }
  const [addPast, setAddPast] = useState(false)
  return (
    <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      {canAddPast && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-xs dark:border-slate-800">
          <span className="text-slate-500">Someone worked on this line but isn't listed?</span>
          <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setAddPast(true)}><Plus className="h-3 w-3" />Add past person</button>
        </div>
      )}
      {addPast && <PastWorkModal line={{ lineItemId: li.lineItemId, lineNumber: li.lineNumber, description: li.description, monthlyRate: li.monthlyRate, poNumber: po.poNumber, poStartDate: po.startDate, poEndDate: po.endDate }}
        onClose={() => setAddPast(false)} onSaved={() => { setAddPast(false); onChanged() }} />}
      <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] table-fixed text-xs md:min-w-0">
        <colgroup><col className="w-[30%]" /><col className="w-[24%]" /><col className="w-[15%]" /><col className="w-[15%]" /><col className="w-[16%]" /></colgroup>
        <thead><tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
          <th className="px-3 py-2 font-semibold">Person</th>
          <th className="px-3 py-2 font-semibold">On this line</th>
          <th className="px-3 py-2 text-right font-semibold">Used so far</th>
          <th className="px-3 py-2 text-right font-semibold">Still to come</th>
          <th className="px-3 py-2 font-semibold" title="What this person has used so far as a % of the line's budget (0% if nothing billed yet)">Share of line use</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {li.users.map((u, i) => (
            <tr key={`${u.employeePk}-${i}`} className="align-top">
              <td className="px-3 py-2">
                <Link to={`/employees/${u.employeePk}`} className="break-words font-medium text-indigo-600 hover:underline dark:text-indigo-400">{u.fullName}</Link>
                <p className="text-slate-500"><span className="font-mono">{u.employeeId}</span> · {u.active ? (u.status === 'RESIGNING' ? 'resigning' : 'current') : 'left this line'}</p>
              </td>
              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                <p className="whitespace-nowrap">
                  {fmtDate(u.from)} →
                  {canEdit && (
                    <button className="ml-1 align-middle text-indigo-600 hover:text-indigo-800 dark:text-indigo-400" title={u.active ? 'Change the start date on this line' : 'Change the start and end dates on this line'}
                      aria-label={`Change ${u.fullName}'s dates on this line`}
                      onClick={() => setEditing({ kind: 'start', id: u.assignmentId, name: u.fullName, start: u.startDate || u.from, to: u.to, active: u.active, status: u.status })}>
                      <Pencil className="inline h-3 w-3" />
                    </button>
                  )}
                </p>
                <p className="whitespace-nowrap">{u.to ? fmtDate(u.to) : 'PO end'}</p>
                <p className={Number(u.monthlyRate) !== Number(li.monthlyRate) ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-slate-400'}
                  title={Number(u.monthlyRate) !== Number(li.monthlyRate) ? `Special unit price for this person (PO line price ${plainAmount(li.monthlyRate)})` : undefined}>
                  {plainAmount(u.monthlyRate)}/mo{Number(u.monthlyRate) !== Number(li.monthlyRate) && ' · special price'}
                </p>
                {(u.active ? canEdit : canRatePast) && (
                  <button className="mt-0.5 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    title={u.active ? undefined : 'Change the rate billed for the time they were on this line'}
                    onClick={() => setEditing({ kind: 'person', id: u.assignmentId, name: u.fullName, rate: u.monthlyRate, from: u.from, to: u.to, past: !u.active })}>Change unit price</button>
                )}
              </td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">{plainAmount(u.utilized)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-slate-500">{Number(u.forecast) > 0 ? plainAmount(u.forecast) : '—'}</td>
              <td className="px-3 py-2">
                <ProgressBar value={u.shareOfUtilizedPct} tone="bg-sky-500" />
                <p className="mt-0.5 tabular-nums text-slate-500" title={`${plainAmount(u.utilized)} of the line's ${plainAmount(li.metrics?.totalValue)} budget`}>{u.shareOfUtilizedPct}%</p>
              </td>
            </tr>
          ))}
          {li.vacancies.map((v) => (
            <tr key={`v${v.id}`} className="align-top">
              <td className="px-3 py-2"><p className={`font-medium ${v.onHold ? "text-violet-700 dark:text-violet-300" : "text-sky-700 dark:text-sky-300"}`}>{v.onHold ? "On hold" : "Open"} vacancy {posId(v.id)}</p><p className="text-slate-500">{v.role}</p></td>
              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                <p>from {fmtDate(v.availableFrom) || 'now'}</p>
                <p className={Number(v.monthlyRate) !== Number(li.monthlyRate) ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-slate-400'}>{plainAmount(v.monthlyRate)}/mo</p>
                {canEdit && <button className="mt-0.5 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  onClick={() => setEditing({ kind: 'vacancy', id: v.id, name: `vacancy ${posId(v.id)}`, rate: v.monthlyRate })}>Change rate</button>}
              </td>
              <td className="px-3 py-2 text-right text-slate-400" colSpan={3}>billed once filled</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr className="border-t border-slate-200 font-semibold dark:border-slate-700">
          <td className="px-3 py-2" colSpan={2}>Line {li.lineNumber} total</td>
          <td className="px-3 py-2 text-right tabular-nums">{plainAmount(li.metrics.utilized)}</td>
          <td className="px-3 py-2 text-right tabular-nums text-slate-500">{plainAmount(Number(li.metrics.committed) - Number(li.metrics.utilized))}</td>
          <td className="px-3 py-2 text-slate-500">{li.metrics.utilizationPct}% of {plainAmount(li.metrics.totalValue)}</td>
        </tr></tfoot>
      </table>
      </div>
      {editing?.kind === 'start' && <StartDateModal po={po} li={li} target={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged() }} />}
      {editing && editing.kind !== 'start' && <RateModal po={po} li={li} target={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged() }} />}
    </div>
  )
}

/** Rate column of a line: the line's rate, plus the rates actually billed when people are on different rates. */
export function LineRates({ li }) {
  const current = (li.users || []).filter((u) => u.active)
  const groups = Object.entries(current.reduce((m, u) => { m[u.monthlyRate] = (m[u.monthlyRate] || 0) + 1; return m }, {}))
    .sort((a, b) => Number(b[0]) - Number(a[0]))
  const varies = groups.length > 1 || (groups.length === 1 && Number(groups[0][0]) !== Number(li.monthlyRate))
  const billing = current.reduce((s, u) => s + Number(u.monthlyRate), 0)
  return (
    <>
      <p>{plainAmount(li.monthlyRate)}</p>
      <p className="text-[11px] text-slate-500" title="Line subtotal per month = line rate × headcount (independent of what each person is billed)">
        subtotal {plainAmount(Number(li.monthlyRate) * Number(li.headcount))}/mo{Number(li.headcount) !== 1 ? ` (${fmtHc(li.headcount)} ×)` : ''}
      </p>
      {varies && (
        <div className="mt-1 text-[11px] leading-snug text-amber-700 dark:text-amber-400" title="People on this line are billed at different rates">
          {groups.map(([rate, n]) => <p key={rate} className="whitespace-nowrap">{n} × {plainAmount(rate)}</p>)}
        </div>
      )}
      {current.length > 0 && <p className="mt-1 text-[11px] text-slate-500" title="Sum of the current people's monthly rates">billing now {plainAmount(billing)}/mo</p>}
    </>
  )
}

/** Change one person's (or an open vacancy's) monthly rate on a line; the line budget / PO subtotal is not touched. */
export function RateModal({ po, li, target, onClose, onSaved }) {
  const toast = useToast()
  const [rate, setRate] = useState(String(target.rate))
  const [mode, setMode] = useState('whole') // whole | from
  const [from, setFrom] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const person = target.kind === 'person'
  const save = async () => {
    setSaving(true); setErrors({})
    try {
      if (person) await api.put(`/api/purchase-orders/${po.poId ?? po.id}/assignments/${target.id}/rate`, { monthlyRate: Number(rate), effectiveFrom: mode === 'from' ? from : null })
      else await api.put(`/api/purchase-orders/${po.poId ?? po.id}/vacancies/${target.id}/rate`, { monthlyRate: Number(rate) })
      toast.success('Rate updated', `${target.name}: ${plainAmount(target.rate)} → ${plainAmount(Number(rate))} ${po.currency}/mo`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not change the rate', errorText(e)) } finally { setSaving(false) }
  }
  const ready = rate !== '' && Number(rate) >= 0 && Number(rate) !== Number(target.rate) && (mode === 'whole' || !!from)
  return (
    <Modal open onClose={onClose} title={`Change rate · ${target.name}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!ready || saving} onClick={save}>Save rate</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">PO <b>{po.poNumber}</b> · line {li.lineNumber} ({li.description}). Line rate {plainAmount(li.monthlyRate)}; current rate for {target.name} <b>{plainAmount(target.rate)}</b>.</p>
        <Field label={`New monthly rate (${po.currency})`} required error={errors.monthlyRate}>
          <input type="number" min="0" step="0.01" autoFocus className="input" value={rate} onChange={(e) => setRate(e.target.value)} />
        </Field>
        {person && (
          <div className="space-y-2">
            <label className="flex items-start gap-2"><input type="radio" className="mt-0.5" checked={mode === 'whole'} onChange={() => setMode('whole')} />
              <span><b>Correct the rate</b> for the whole {target.past ? <>period on this line ({fmtDate(target.from)} → {fmtDate(target.to)})</> : <>current period (since {fmtDate(target.from)})</>}</span></label>
            <label className="flex items-start gap-2"><input type="radio" className="mt-0.5" checked={mode === 'from'} onChange={() => setMode('from')} />
              <span><b>New rate from a date</b>: old rate until the day before, new rate from then on{target.past ? <> until they left the line ({fmtDate(target.to)})</> : null}</span></label>
            {mode === 'from' && (
              <Field label="New rate starts on" required error={errors.effectiveFrom}>
                <input type="date" className="input sm:w-56" min={target.from} max={target.past ? target.to : undefined} value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
            )}
          </div>
        )}
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
          Monthly invoices follow this rate. The line budget and the PO value (subtotal) stay as they are; issued invoices never change.
        </p>
      </div>
    </Modal>
  )
}

/**
 * A person's period on this line: the start, and for time that has ended the end too (billing on the line follows
 * it). The current line has no end of its own: it runs to the PO end or the last working day.
 */
export function StartDateModal({ po, li, target, onClose, onSaved }) {
  const toast = useToast()
  const [start, setStart] = useState(target.start || '')
  const [end, setEnd] = useState(target.active ? '' : (target.to || ''))
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const endChanged = !target.active && end !== (target.to || '')
  const save = async () => {
    setSaving(true); setErrors({})
    try {
      await api.put(`/api/purchase-orders/${po.poId ?? po.id}/assignments/${target.id}/period`, { startDate: start, endDate: target.active ? null : end || null })
      toast.success('Dates on the line updated', `${target.name}: ${fmtDate(start)} → ${target.active ? (target.to ? fmtDate(target.to) : 'PO end') : fmtDate(end)}`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not change the dates', errorText(e)) } finally { setSaving(false) }
  }
  const ready = !!start && (target.active || !!end) && (start !== target.start || endChanged)
  return (
    <Modal open onClose={onClose} title={`Dates on this line · ${target.name}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!ready || saving} onClick={save}>Save dates</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">PO <b>{po.poNumber}</b> ({fmtDate(po.startDate)} → {fmtDate(po.endDate)}) · line {li.lineNumber} ({li.description}).
          {' '}{target.name} is on this line from <b>{fmtDate(target.start)}</b> to <b>{target.to ? fmtDate(target.to) : 'the PO end'}</b>.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start on this line" required error={errors.startDate}>
            <input type="date" autoFocus className={`input ${errors.startDate ? 'input-error' : ''}`} max={(target.active ? target.to : end) || undefined}
              value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          {target.active ? (
            <Field label="End on this line" error={errors.endDate}
              hint={target.status === 'RESIGNING' ? 'Their last working day. Change it from the Resignation panel.' : 'Runs until the PO ends. To end it, re-allocate them or set a last working day.'}>
              <input type="text" disabled className="input" value={target.to ? fmtDate(target.to) : 'PO end (still on this line)'} />
            </Field>
          ) : (
            <Field label="End on this line" required error={errors.endDate} hint="Before today, and not past their last working day or contract end. After the PO end is allowed while the line has budget">
              <input type="date" className={`input ${errors.endDate ? 'input-error' : ''}`} min={start || undefined}
                value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          )}
        </div>
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
          The dates must fit the person: inside the PO, not before their hire date, not past their last working day or contract end,
          and not overlapping their other lines. If this is their first line and it started on their hire date, the hire date moves too.
          Billing on this line follows the new dates; issued invoices never change (re-generate a month if it needs them).
        </p>
      </div>
    </Modal>
  )
}
