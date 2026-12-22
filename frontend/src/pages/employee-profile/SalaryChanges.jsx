import { useEffect, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { api, errorText } from '../../api'
import { useSystem, useToast } from '../../context'
import { fmtDate, money } from '../../format'
import { ConfirmDialog, Field, Modal, Spinner } from '../../components/ui'

/** Scheduled and applied salary increases (annual increase imports). */
/** Salary changes on the profile: applied and scheduled ones, and (with edit rights) scheduling a change from a month. */
export function SalaryChanges({ emp, currency, canSchedule }) {
  const { version, refresh } = useSystem()
  const toast = useToast()
  const [rows, setRows] = useState([])
  const [open, setOpen] = useState(false)
  const [cancelling, setCancelling] = useState(null)
  const load = () => api.get(`/api/employees/${emp.id}/salary-changes`).then(setRows).catch(() => setRows([]))
  useEffect(() => { load() }, [emp.id, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = rows.filter((r) => r.status !== 'CANCELLED')
  if (!shown.length && !canSchedule) return null
  const pct = (r) => `${Number(r.increasePct) > 0 ? '+' : ''}${+Number(r.increasePct).toFixed(1)}%`
  const cancel = async () => {
    try { await api.post(`/api/employees/${emp.id}/salary-changes/${cancelling.id}/cancel`); toast.success('Salary change cancelled', `From ${fmtDate(cancelling.effectiveDate)}`); setCancelling(null); load() }
    catch (e) { toast.error('Could not cancel', errorText(e)) }
  }
  return (
    <div>
      <div className="flex items-center gap-2">
        <p className="label mb-0 flex-1">Salary changes</p>
        {canSchedule && <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setOpen(true)} title="Change the salary from a month you choose (applied automatically on that day)"><CalendarClock className="h-3.5 w-3.5" />Schedule a change</button>}
      </div>
      {shown.length === 0 ? <p className="text-xs text-slate-500">None yet. Schedule one to change the salary from a later month.</p> : (
        <ul className="mt-1 space-y-1 text-sm">
          {shown.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-2">
              <span className={`rounded px-1.5 text-[11px] font-semibold ${r.status === 'APPLIED' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300'}`}>
                {r.status === 'APPLIED' ? 'Applied' : 'Scheduled'}
              </span>
              <span className="tabular-nums">{r.targetSalary != null ? money(r.targetSalary, currency) : pct(r)} from {fmtDate(r.effectiveDate)}</span>
              <span className="text-xs tabular-nums text-slate-500">
                {r.status === 'APPLIED' ? `${money(r.oldSalary, currency)} → ${money(r.newSalary, currency)}` : r.targetSalary != null ? `(${pct(r)})` : r.projectedSalary != null ? `→ ${money(r.projectedSalary, currency)}` : ''}
              </span>
              {r.note && <span className="text-xs text-slate-500">· {r.note}</span>}
              {canSchedule && r.status === 'SCHEDULED' && <button className="text-xs text-rose-600 hover:underline" onClick={() => setCancelling(r)}>Cancel</button>}
            </li>
          ))}
        </ul>
      )}
      {open && <ScheduleSalaryDialog emp={emp} currency={currency} onClose={() => setOpen(false)} onDone={() => { setOpen(false); load(); refresh() }} />}
      <ConfirmDialog open={!!cancelling} onClose={() => setCancelling(null)} onConfirm={cancel} title="Cancel this salary change?" confirmLabel="Cancel the change">
        <p>The change from <b>{cancelling && fmtDate(cancelling.effectiveDate)}</b> won't be applied. The salary stays as it is.</p>
      </ConfirmDialog>
    </div>
  )
}

export function ScheduleSalaryDialog({ emp, currency, onClose, onDone }) {
  const toast = useToast()
  const { date } = useSystem()
  const thisMonth = (date?.systemDate || new Date().toISOString()).slice(0, 7)
  const next = (() => { const [y, m] = thisMonth.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}` })()
  const [month, setMonth] = useState(next)
  const [mode, setMode] = useState('amount')
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState({})
  const current = Number(emp.monthlySalary || 0)
  const n = Number(value)
  const after = !value ? null : mode === 'amount' ? n : current * (1 + n / 100)
  const diff = after == null || !current ? null : after - current
  const save = async () => {
    setBusy(true); setErrors({})
    try {
      await api.post(`/api/employees/${emp.id}/salary-changes`, { effectiveDate: `${month}-01`, newSalary: mode === 'amount' ? n : null, increasePct: mode === 'pct' ? n : null, note: note.trim() || null })
      toast.success(month === thisMonth ? 'Salary changed' : 'Salary change scheduled', `${emp.fullName}: ${money(after, currency)} from ${fmtDate(`${month}-01`)}`)
      onDone()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not schedule', Object.values(e.fieldErrors || {})[0] || e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Schedule a salary change · ${emp.fullName}`} width="max-w-lg"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy || !value || !month || !(n > (mode === 'amount' ? 0 : -100))}>{busy ? <Spinner className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />}{month === thisMonth ? 'Change now' : 'Schedule'}</button></>}>
      <div className="space-y-3">
        <p className="text-sm text-slate-500">Current salary: <b className="text-slate-800 dark:text-slate-100">{emp.monthlySalary != null ? money(emp.monthlySalary, currency) : 'not set'}</b>. The new salary starts on the first day of the month you choose; the daily job applies it then, so the salary stays as it is until that day.</p>
        <Field label="Starting from (month)" error={errors.effectiveDate}>
          <input type="month" className="input" min={thisMonth} value={month} onChange={(e) => setMonth(e.target.value)} />
        </Field>
        <div className="inline-flex rounded-lg border border-slate-200 p-0.5 text-xs dark:border-slate-700" role="group">
          {[['amount', 'New salary'], ['pct', 'Percentage']].map(([k, l]) => (
            <button key={k} className={`rounded-md px-3 py-1.5 ${mode === k ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'}`} onClick={() => { setMode(k); setValue('') }} aria-pressed={mode === k}>{l}</button>
          ))}
        </div>
        <Field label={mode === 'amount' ? `New monthly salary${currency ? ` (${currency})` : ''}` : 'Change (%)'} error={errors.newSalary || errors.increasePct}>
          <input type="number" className="input" step={mode === 'amount' ? '100' : '0.5'} value={value} onChange={(e) => setValue(e.target.value)} placeholder={mode === 'amount' ? 'e.g. 35000' : 'e.g. 10 (or -5 for a cut)'} autoFocus />
        </Field>
        {after != null && current > 0 && (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm tabular-nums dark:bg-slate-800/60">
            {money(current, currency)} → <b>{money(after, currency)}</b>
            <span className={`ml-2 text-xs ${diff >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{diff >= 0 ? '+' : ''}{money(diff, currency)} ({diff >= 0 ? '+' : ''}{((diff / current) * 100).toFixed(1)}%)</span>
            <span className="block text-xs text-slate-500">from {fmtDate(`${month}-01`)}</span>
          </p>
        )}
        <Field label="Note (optional)"><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Promotion to Senior, approved by …" /></Field>
      </div>
    </Modal>
  )
}
