import { useEffect, useState } from 'react'
import { RotateCcw, History } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money, posId } from '../format'
import { Field, Modal } from './ui'
import { sendForApproval } from './Blacklist'

/**
 * Re-hire someone who resigned or whose contract ended: a new period on the same profile (their history stays).
 * The pop-up first asks whether they come back with new details (Employee ID, salary, title...); if not, they are
 * treated as a new hire with their previous details. They can start on a PO line, an open vacancy (e.g. as a
 * replacement), or without a PO yet.
 */
export function RehireButton({ emp, onDone }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="btn-primary" onClick={() => setOpen(true)} title={emp.blacklisted ? 'Blacklisted: the re-hire is sent for approval first' : 'Bring them back with a new hire date; their earlier period stays on record'}>
        <RotateCcw className="h-4 w-4" />{emp.blacklisted ? 'Re-hire (needs approval)' : 'Re-hire'}
      </button>
      {open && <RehireModal emp={emp} onClose={() => setOpen(false)} onDone={(d) => { setOpen(false); onDone(d) }} />}
    </>
  )
}

function RehireModal({ emp, onClose, onDone }) {
  const toast = useToast()
  const { date } = useSystem()
  const { can } = useAuth()
  const today = date?.systemDate || ''
  const [step, setStep] = useState('ask')          // ask -> details
  const [newInfo, setNewInfo] = useState(null)     // true = new details, false = same as before
  const [f, setF] = useState({ hireDate: today > (emp.lastWorkingDay || '') ? today : '', employeeId: '', role: '', team: '', monthlySalary: '', positionBudget: '', note: '' })
  const [where, setWhere] = useState('')           // '' = no PO yet, 'l<id>' line, 'v<id>' vacancy
  const [options, setOptions] = useState([])
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState({})
  useEffect(() => { api.get('/api/allocation-options').then(setOptions).catch(() => setOptions([])) }, [])
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const sees = { salary: !!can.see?.salary, budget: !!can.see?.budget }

  const submit = async () => {
    setBusy(true); setErrors({})
    const target = options.find((o) => (o.type === 'VACANCY' ? `v${o.vacancyId}` : `l${o.lineItemId}`) === where)
    const body = {
      hireDate: f.hireDate,
      lineItemId: target?.type === 'LINE_ITEM' ? target.lineItemId : null,
      vacancyId: target?.type === 'VACANCY' ? target.vacancyId : null,
      note: f.note || null,
      ...(newInfo ? {
        employeeId: f.employeeId || null, role: f.role || null, team: f.team || null,
        monthlySalary: f.monthlySalary === '' ? null : Number(f.monthlySalary),
        positionBudget: f.positionBudget === '' ? null : Number(f.positionBudget),
      } : {}),
    }
    if (emp.blacklisted) {
      // blacklisted: the same details go to an approver, who carries them out
      try {
        const summary = [`Re-hire from ${fmtDate(f.hireDate)}`,
          target ? (target.type === 'VACANCY' ? `on position ${posId(target.vacancyId)} (${target.title || target.description})` : `on ${target.poNumber} line ${target.lineNumber}`) : 'no PO yet',
          newInfo && f.role ? `as ${f.role}` : null].filter(Boolean).join(' · ')
        await sendForApproval(emp.id, 'REHIRE', body, summary)
        toast.success('Sent for approval', `You'll be told in the bell when ${emp.fullName}'s re-hire is approved or declined.`)
        onDone(null)
      } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not send it', errorText(e)) } finally { setBusy(false) }
      return
    }
    try {
      const d = await api.post(`/api/employees/${emp.id}/rehire`, body)
      toast.success('Re-hired', `${d.fullName} from ${fmtDate(d.hireDate)}`)
      onDone(d)
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not re-hire', errorText(e)) } finally { setBusy(false) }
  }

  if (step === 'ask') {
    return (
      <Modal open onClose={onClose} title={`Re-hire ${emp.fullName}`} width="max-w-lg"
        footer={<button className="btn-secondary" onClick={onClose}>Cancel</button>}>
        <div className="space-y-4 text-sm">
          <p className="text-slate-600 dark:text-slate-300">
            {emp.fullName} left on <b>{fmtDate(emp.lastWorkingDay)}</b>{emp.resignationReason ? ` (${emp.resignationReason})` : ''}.
            Re-hiring opens a new period on this profile; the earlier one and the PO history stay on record.
          </p>
          <p className="font-semibold">Will they come back with new information (Employee ID, salary, title, team…)?</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <button className="rounded-xl border border-slate-200 p-3 text-left hover:border-indigo-400 hover:bg-indigo-50 dark:border-slate-700 dark:hover:bg-indigo-500/10"
              onClick={() => { setNewInfo(true); setStep('details') }}>
              <p className="font-semibold">Yes, new details</p><p className="text-xs text-slate-500">Enter what changes; anything left empty stays as before.</p>
            </button>
            <button className="rounded-xl border border-slate-200 p-3 text-left hover:border-indigo-400 hover:bg-indigo-50 dark:border-slate-700 dark:hover:bg-indigo-500/10"
              onClick={() => { setNewInfo(false); setStep('details') }}>
              <p className="font-semibold">No, same as before</p><p className="text-xs text-slate-500">Treated as a new hire with their previous details.</p>
            </button>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal open onClose={onClose} title={`Re-hire ${emp.fullName}`} width="max-w-2xl"
      footer={<>
        <button className="btn-ghost mr-auto" onClick={() => setStep('ask')}>Back</button>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy || !f.hireDate} onClick={submit}><RotateCcw className="h-4 w-4" />{busy ? 'Saving…' : emp.blacklisted ? 'Send for approval' : 'Re-hire'}</button>
      </>}>
      <div className="space-y-4 text-sm">
        <Field label="New hire date" error={errors.hireDate} hint={emp.lastWorkingDay ? `After their last working day (${fmtDate(emp.lastWorkingDay)}). A future date shows them as Waiting to join.` : undefined}>
          <input type="date" className="input" value={f.hireDate} min={emp.lastWorkingDay || undefined} onChange={set('hireDate')} />
        </Field>
        {newInfo && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="New Employee ID" error={errors.employeeId} hint={`Now ${emp.employeeId}; empty keeps it`}><input className="input" value={f.employeeId} onChange={set('employeeId')} placeholder={emp.employeeId} /></Field>
            <Field label="Job title" error={errors.role}><input className="input" value={f.role} onChange={set('role')} placeholder={emp.role} /></Field>
            <Field label="Team"><input className="input" value={f.team} onChange={set('team')} placeholder={emp.team || ''} /></Field>
            {sees.salary && <Field label="Monthly salary" error={errors.monthlySalary} hint={emp.monthlySalary != null ? `Was ${money(emp.monthlySalary)}` : undefined}>
              <input type="number" min="0" className="input" value={f.monthlySalary} onChange={set('monthlySalary')} /></Field>}
            {sees.budget && <Field label="Position budget" error={errors.positionBudget} hint={emp.positionBudget != null ? `Was ${money(emp.positionBudget)}` : undefined}>
              <input type="number" min="0" className="input" value={f.positionBudget} onChange={set('positionBudget')} /></Field>}
          </div>
        )}
        <Field label="Where they start" error={errors.lineItemId} hint="A PO line with a free slot, or an open vacancy (for example to replace someone). You can also assign a PO later.">
          <select className="input" value={where} onChange={(e) => setWhere(e.target.value)}>
            <option value="">No PO yet</option>
            <optgroup label="Open vacancies">
              {options.filter((o) => o.type === 'VACANCY').map((o) => (
                <option key={`v${o.vacancyId}`} value={`v${o.vacancyId}`}>
                  {o.poNumber} · L{o.lineNumber} · vacancy {posId(o.vacancyId)}{o.title ? ` ${o.title}` : ''}{o.vacatedByEmployeeId ? ` (replacing ${o.vacatedByEmployeeId})` : ''} · {o.projectName}
                </option>))}
            </optgroup>
            <optgroup label="PO lines with a free slot">
              {options.filter((o) => o.type !== 'VACANCY').map((o) => (
                <option key={`l${o.lineItemId}`} value={`l${o.lineItemId}`}>{o.poNumber} · L{o.lineNumber} {o.description} · {o.projectName} · {o.availableSlots} free</option>))}
            </optgroup>
          </select>
        </Field>
        <Field label="Note (optional)"><input className="input" value={f.note} maxLength={500} onChange={set('note')} placeholder="e.g. Re-hired for the new phase" /></Field>
      </div>
    </Modal>
  )
}

/** Earlier employment periods of someone who was re-hired (nothing shown when there are none). */
export function EarlierEmployment({ empId }) {
  const { version } = useSystem()
  const [rows, setRows] = useState([])
  useEffect(() => { api.get(`/api/employees/${empId}/employment-periods`).then(setRows).catch(() => setRows([])) }, [empId, version])
  if (!rows.length) return null
  return (
    <div className="card p-5">
      <h2 className="mb-3 flex items-center gap-2 font-semibold"><History className="h-4 w-4 text-indigo-500" />Earlier employment ({rows.length})</h2>
      <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {rows.map((p) => (
          <li key={p.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
            <span className="font-medium tabular-nums">{fmtDate(p.hireDate)} → {p.lastWorkingDay ? fmtDate(p.lastWorkingDay) : '?'}</span>
            <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${p.exitType === 'CONTRACT_END' ? 'bg-stone-100 text-stone-700 dark:bg-stone-700/40 dark:text-stone-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
              {p.exitType === 'CONTRACT_END' ? 'Contract ended' : 'Resigned'}
            </span>
            {p.reason && <span className="text-slate-500">{p.reason}</span>}
            <span className="ml-auto text-xs text-slate-500">as <span className="font-mono">{p.employeeId}</span>{p.role ? ` · ${p.role}` : ''} · re-hired {fmtDate(p.rehiredOn)}{p.by ? ` by ${p.by}` : ''}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
