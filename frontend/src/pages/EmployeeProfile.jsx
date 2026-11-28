import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, Mail, Phone, CalendarDays, Wallet, Briefcase, History, Pencil, ArrowRightLeft, LogOut, UserCheck, HelpCircle, Lock, Trash2,
} from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { defaultCurrency, fmtDate, money } from '../format'
import { ConfirmDialog, Empty, Field, Modal, Spinner, StatusBadge } from '../components/ui'
import HistoryTimeline from '../components/History'

export default function EmployeeProfile() {
  const { id } = useParams()
  const { version, refresh, date } = useSystem()
  const { can } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [emp, setEmp] = useState(null)
  const [error, setError] = useState(null)
  const [lwd, setLwd] = useState('')
  const [askReplacement, setAskReplacement] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [transferOpen, setTransferOpen] = useState(false)

  useEffect(() => {
    api.get(`/api/employees/${id}`)
      .then((e) => { setEmp(e); setLwd(e.lastWorkingDay || ''); setError(null) })
      .catch((e) => setError(e.message))
  }, [id, version])

  if (error) return <div className="card p-6 text-sm text-rose-600">{error}</div>
  if (!emp) return <div className="flex justify-center p-16"><Spinner /></div>

  const resigned = emp.status === 'RESIGNED'
  const cur = emp.currentAssignment

  const submitLwd = async (requireReplacement) => {
    setSaving(true)
    try {
      const res = await api.put(`/api/employees/${id}/last-working-day`, { lastWorkingDay: lwd || null, requireReplacement })
      res.messages.forEach((m, i) => (i === 0 ? toast.success('Resignation updated', m) : toast.info('Workflow', m)))
      setAskReplacement(false)
      refresh()
    } catch (e) {
      toast.error('Could not save last working day', Object.values(e.fieldErrors || {})[0] || e.message)
    } finally { setSaving(false) }
  }

  // Saving an LWD always triggers the "replacement?" confirmation modal.
  const onSaveLwd = () => (lwd ? setAskReplacement(true) : submitLwd(null))

  const remove = async () => {
    setDeleting(true)
    try {
      await api.del(`/api/employees/${id}`)
      toast.success('Employee deleted', `${emp.employeeId} · ${emp.fullName}`)
      refresh()
      navigate('/employees')
    } catch (e) {
      toast.error('Could not delete employee', errorText(e))
      setDeleteOpen(false)
    } finally { setDeleting(false) }
  }

  return (
    <div>
      <Link to="/employees" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-indigo-600"><ArrowLeft className="h-4 w-4" />Employees</Link>

      {/* Header */}
      <div className="card mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-lg font-bold text-white">
          {emp.fullName.split(' ').map((p) => p[0]).slice(0, 2).join('')}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold">{emp.fullName}</h1>
            <StatusBadge status={emp.status} />
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">{emp.employeeId}</span> · {emp.role}
          </p>
        </div>
        {(can.employees || can.del.employees) && (
          <div className="flex flex-wrap gap-2">
            {can.employees && !resigned && <>
              <button className="btn-secondary" onClick={() => setEditOpen(true)}><Pencil className="h-4 w-4" />Edit</button>
              <button className="btn-secondary" onClick={() => setTransferOpen(true)}><ArrowRightLeft className="h-4 w-4" />{cur ? 'Re-allocate PO' : 'Assign to PO'}</button>
            </>}
            {can.del.employees && <button className="btn-ghost text-rose-600 dark:text-rose-400" onClick={() => setDeleteOpen(true)} title="Delete this record permanently"><Trash2 className="h-4 w-4" />Delete</button>}
          </div>
        )}
      </div>

      {resigned && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-slate-300 bg-slate-100 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/60">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <p>Resigned on <b>{fmtDate(emp.lastWorkingDay)}</b>. The profile, Employee ID, contact details and PO history are retained read-only for auditing; the email, phone and ID can never be reused.</p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Current PO */}
          <section className="card p-5">
            <h2 className="mb-4 flex items-center gap-2 font-semibold"><Briefcase className="h-4 w-4 text-indigo-500" />Current active PO</h2>
            {cur ? (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Info label="PO number" value={cur.poNumber} strong />
                <Info label="Line item" value={`${cur.lineNumber} · ${cur.lineDescription}`} />
                <Info label="Project" value={cur.projectName} />
                <Info label="Billing rate" value={`${money(cur.monthlyRate, cur.currency)} / mo`} strong />
                <Info label="Assigned since" value={fmtDate(cur.startDate)} />
              </div>
            ) : (
              <Empty icon={Briefcase} title="No active PO allocation">{resigned ? 'Allocation closed on the last working day.' : 'Use “Assign to PO” to allocate.'}</Empty>
            )}
          </section>

          {/* History */}
          <section className="card overflow-hidden">
            <h2 className="flex items-center gap-2 p-5 pb-3 font-semibold"><History className="h-4 w-4 text-indigo-500" />PO history log <span className="text-xs font-normal text-slate-400">(read-only)</span></h2>
            {emp.poHistory.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
                  <thead><tr><th className="th">PO</th><th className="th">Line item</th><th className="th">Project</th><th className="th">From</th><th className="th">To</th><th className="th text-right">Rate</th><th className="th">Reason</th></tr></thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {emp.poHistory.map((a) => (
                      <tr key={a.id}>
                        <td className="td font-semibold">{a.poNumber}</td><td className="td">{a.lineNumber} · {a.lineDescription}</td>
                        <td className="td">{a.projectName}</td><td className="td">{fmtDate(a.startDate)}</td><td className="td">{fmtDate(a.endDate)}</td>
                        <td className="td text-right tabular-nums">{money(a.monthlyRate, a.currency)}</td>
                        <td className="td"><span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium dark:bg-slate-800">{a.endReason || '—'}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="px-5 pb-5 text-sm text-slate-500">No previous PO assignments.</p>}
          </section>

          <section className="card p-5">
            <h2 className="mb-4 flex items-center gap-2 font-semibold"><History className="h-4 w-4 text-indigo-500" />Change history</h2>
            <HistoryTimeline type="Employee" id={emp.id} compact />
          </section>

          {emp.vacanciesCreated.length > 0 && (
            <section className="card p-5">
              <h2 className="mb-3 flex items-center gap-2 font-semibold"><UserCheck className="h-4 w-4 text-indigo-500" />Replacement vacancies</h2>
              <ul className="space-y-2 text-sm">
                {emp.vacanciesCreated.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={v.status} /> Vacancy #{v.id} on {v.poNumber} line {v.lineNumber} · available from {fmtDate(v.availableFrom)}
                    {v.filledByEmployeeId && <span className="text-slate-500">— filled by {v.filledByEmployeeId} ({v.filledByName})</span>}
                    {v.status === 'OPEN' && <Link className="font-semibold text-indigo-600 hover:underline" to={`/add?vacancy=${v.id}`}>Onboard replacement →</Link>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="space-y-6">
          <section className="card space-y-4 p-5">
            <h2 className="font-semibold">Personal & contact</h2>
            <Info icon={Mail} label="Email (unique)" value={emp.email} />
            <Info icon={Phone} label="Phone (unique)" value={emp.phone} />
            <Info icon={CalendarDays} label="Hire date" value={fmtDate(emp.hireDate)} />
            {emp.experienceYears != null && <Info label="Experience" value={`${emp.experienceYears} years`} />}
            {emp.skills && (
              <div>
                <p className="label">Skills</p>
                <div className="flex flex-wrap gap-1.5">{emp.skills.split(',').map((s) => <span key={s} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">{s.trim()}</span>)}</div>
              </div>
            )}
          </section>

          <section className="card space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Wallet className="h-4 w-4 text-indigo-500" />Financials</h2>
            <Info label="Billing rate (PO)" value={cur ? `${money(cur.monthlyRate, cur.currency)} / mo` : '—'} />
            <Info label="Monthly compensation" value={emp.monthlySalary != null ? money(emp.monthlySalary) : '—'} />
            {cur && emp.monthlySalary != null && cur.currency === defaultCurrency() && (
              <Info label="Monthly margin" value={`${money(cur.monthlyRate - emp.monthlySalary, cur.currency)} (${Math.round(((cur.monthlyRate - emp.monthlySalary) / cur.monthlyRate) * 100)}%)`} />
            )}
          </section>

          {!resigned && can.employees && (
            <section className="card p-5">
              <h2 className="mb-1 flex items-center gap-2 font-semibold"><LogOut className="h-4 w-4 text-amber-500" />Resignation</h2>
              <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                Setting a Last Working Day moves the employee to <b>Resigning</b>. The day after it (system date {date ? fmtDate(date.systemDate) : ''}), the daily job marks them <b>Resigned</b>.
              </p>
              <Field label="Last working day">
                <input type="date" className="input" min={emp.hireDate} value={lwd} onChange={(e) => setLwd(e.target.value)} />
              </Field>
              <div className="mt-3 flex gap-2">
                <button className="btn-primary flex-1" disabled={saving || (lwd || '') === (emp.lastWorkingDay || '')} onClick={onSaveLwd}>Save LWD</button>
                {emp.lastWorkingDay && <button className="btn-secondary" disabled={saving} onClick={() => { setLwd(''); submitLwd(null) }}>Remove</button>}
              </div>
              {emp.replacementRequested != null && emp.lastWorkingDay && (
                <p className="mt-3 text-xs text-slate-500">Replacement requested: <b>{emp.replacementRequested ? 'Yes' : 'No'}</b></p>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Replacement confirmation */}
      <Modal open={askReplacement} onClose={() => setAskReplacement(false)} title="Replacement required?"
        footer={<>
          <button className="btn-secondary" disabled={saving} onClick={() => submitLwd(false)}>No, release the slot</button>
          <button className="btn-primary" disabled={saving} onClick={() => submitLwd(true)}>Yes, create vacancy</button>
        </>}>
        <div className="flex gap-3">
          <HelpCircle className="h-6 w-6 shrink-0 text-indigo-500" />
          <div className="text-sm">
            <p className="font-semibold">Do you require a replacement for this position?</p>
            <p className="mt-2 text-slate-600 dark:text-slate-400">
              {cur ? <>A <b>Vacant Position</b> will be opened on <b>{cur.poNumber}</b>, line <b>{cur.lineNumber}</b> ({cur.lineDescription}) at <b>{money(cur.monthlyRate, cur.currency)}/mo</b>, available from the day after {fmtDate(lwd)}. It stays on the dashboard until a new hire fills it.</>
                : 'This employee has no active PO line item.'}
            </p>
            <p className="mt-2 text-slate-600 dark:text-slate-400">Choosing <b>No</b> releases the allocation once the last working day passes.</p>
          </div>
        </div>
      </Modal>

      <ConfirmDialog open={deleteOpen} onClose={() => setDeleteOpen(false)} onConfirm={remove} busy={deleting}
        title="Delete employee permanently?" confirmLabel="Delete employee" requireText={emp.employeeId}>
        <p>This removes <b>{emp.fullName}</b> ({emp.employeeId}) and their PO history, and frees their Employee ID, email and phone for reuse. Use it only for records created by mistake.</p>
        <p>If they filled a vacancy, that vacancy is re-opened.</p>
        <p className="text-xs">For someone who is leaving, set a <b>last working day</b> instead. Employees who appear on an issued invoice can’t be deleted.</p>
      </ConfirmDialog>
      <EditModal open={editOpen} onClose={() => setEditOpen(false)} emp={emp} onSaved={refresh} />
      <TransferModal open={transferOpen} onClose={() => setTransferOpen(false)} emp={emp} onSaved={refresh} />
    </div>
  )
}

function Info({ label, value, icon: Icon, strong }) {
  return (
    <div className="min-w-0">
      <p className="label">{label}</p>
      <p className={`flex items-center gap-1.5 truncate text-sm ${strong ? 'font-semibold' : ''}`}>{Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" />}{value}</p>
    </div>
  )
}

function EditModal({ open, onClose, emp, onSaved }) {
  const toast = useToast()
  const [f, setF] = useState(null)
  const [errors, setErrors] = useState({})
  useEffect(() => {
    if (open) {
      setF({ fullName: emp.fullName, email: emp.email, phone: emp.phone, role: emp.role, hireDate: emp.hireDate,
        monthlySalary: emp.monthlySalary ?? '', skills: emp.skills ?? '', experienceYears: emp.experienceYears ?? '' })
      setErrors({})
    }
  }, [open, emp])
  if (!f) return null
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    try {
      await api.put(`/api/employees/${emp.id}`, {
        ...f, monthlySalary: f.monthlySalary === '' ? null : Number(f.monthlySalary),
        experienceYears: f.experienceYears === '' ? null : Number(f.experienceYears),
      })
      toast.success('Profile updated', emp.employeeId)
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save', e.message) }
  }
  return (
    <Modal open={open} onClose={onClose} title={`Edit ${emp.employeeId}`} width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save}>Save changes</button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Employee ID" hint="Immutable"><input className="input" value={emp.employeeId} disabled /></Field>
        <Field label="Full name" required error={errors.fullName}><input className="input" value={f.fullName} onChange={set('fullName')} /></Field>
        <Field label="Email" required error={errors.email}><input className={`input ${errors.email ? 'input-error' : ''}`} value={f.email} onChange={set('email')} /></Field>
        <Field label="Phone" required error={errors.phone}><input className={`input ${errors.phone ? 'input-error' : ''}`} value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Role" required error={errors.role}><input className="input" value={f.role} onChange={set('role')} /></Field>
        <Field label="Hire date" required error={errors.hireDate}><input type="date" className="input" value={f.hireDate} onChange={set('hireDate')} /></Field>
        <Field label="Monthly compensation"><input type="number" className="input" value={f.monthlySalary} onChange={set('monthlySalary')} /></Field>
        <Field label="Experience (years)"><input type="number" className="input" value={f.experienceYears} onChange={set('experienceYears')} /></Field>
        <Field label="Skills" className="sm:col-span-2"><input className="input" value={f.skills} onChange={set('skills')} /></Field>
      </div>
    </Modal>
  )
}

function TransferModal({ open, onClose, emp, onSaved }) {
  const toast = useToast()
  const { date } = useSystem()
  const [options, setOptions] = useState([])
  const [lineItemId, setLineItemId] = useState('')
  const [effectiveDate, setEffectiveDate] = useState('')
  useEffect(() => {
    if (!open) return
    setEffectiveDate(date?.systemDate || '')
    api.get('/api/allocation-options').then((o) => setOptions(o.filter((x) => x.type === 'LINE_ITEM'))).catch(() => {})
  }, [open, date])
  const cur = emp.currentAssignment
  const target = options.find((o) => String(o.lineItemId) === String(lineItemId))
  const dayBefore = effectiveDate ? (() => { const d = new Date(effectiveDate); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10) })() : null
  const save = async () => {
    try {
      await api.post(`/api/employees/${emp.id}/transfer`, { lineItemId: Number(lineItemId), effectiveDate })
      toast.success(cur ? 'Re-allocated' : 'Assigned to PO', cur ? 'The previous PO is now in the PO history, ending the day before.' : `Billing starts ${fmtDate(effectiveDate)}.`)
      onSaved(); onClose()
    } catch (e) { toast.error(cur ? 'Re-allocation failed' : 'Assignment failed', Object.values(e.fieldErrors || {})[0] || e.message) }
  }
  return (
    <Modal open={open} onClose={onClose} title={cur ? 'Re-allocate to another PO' : 'Assign to a PO'}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!lineItemId || !effectiveDate} onClick={save}>{cur ? 'Re-allocate' : 'Assign'}</button></>}>
      <div className="space-y-4">
        {cur && (
          <p className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
            Currently on <b>{cur.poNumber}</b> line {cur.lineNumber} since {fmtDate(cur.startDate)}.
          </p>
        )}
        <Field label="New PO line item" required
          hint={options.filter((o) => o.lineItemId !== cur?.lineItemId).length === 0
            ? 'No free slots on open POs. Add a line item or raise a headcount on the Purchase Orders page first.' : undefined}>
          <select className="input" value={lineItemId} onChange={(e) => setLineItemId(e.target.value)}>
            <option value="">Select a line item with a free slot…</option>
            {options.filter((o) => o.lineItemId !== cur?.lineItemId).map((o) => (
              <option key={o.lineItemId} value={o.lineItemId}>{o.poNumber} · L{o.lineNumber} {o.description} — {money(o.monthlyRate, o.currency)}/mo ({o.availableSlots} free)</option>
            ))}
          </select>
        </Field>
        <Field label={cur ? 'Re-allocation date (start on the new PO)' : 'Start date on this PO'} required
          hint={cur ? 'Can be in the past or the future.' : `Can't be before the hire date (${fmtDate(emp.hireDate)}).`}>
          <input type="date" className="input" min={cur ? undefined : emp.hireDate} value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
        </Field>
        {effectiveDate && target && (
          <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
            <p className="font-semibold">How invoices will split</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {cur && <li><b>{cur.poNumber}</b> is billed up to <b>{fmtDate(dayBefore)}</b>.</li>}
              <li><b>{target.poNumber}</b> is billed from <b>{fmtDate(effectiveDate)}</b> at {money(target.monthlyRate, target.currency)}/mo.</li>
              {cur && <li>A month containing the change shows both POs, each pro-rated by its days.</li>}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  )
}
