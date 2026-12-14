import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, Mail, Phone, CalendarDays, Wallet, Briefcase, History, Pencil, ArrowRightLeft, LogOut, UserCheck, HelpCircle, Lock, Trash2,
  Users, StickyNote, Clock, IdCard, Plus, CalendarX2, X,
} from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { contractEndFromHire, fmtDate, money } from '../format'
import { ConfirmDialog, Empty, Field, Modal, Spinner, StatusBadge, employeeStatus } from '../components/ui'
import { TeamInput } from '../components/Teams'
import HistoryTimeline from '../components/History'
import ReallocateModal from '../components/ReallocateModal'
import { RewardsSection } from '../components/Rewards'
import { CostSplitSection } from '../components/CostSplits'
import PastWorkModal from '../components/PastWork'
import { ReplacementSection } from '../components/Replacements'
import { HrCode, ProfileUpdates, UpdatedTag, byField } from '../components/FieldUpdates'
import { SpecialPriceTag, UnitPriceInfo } from '../components/UnitPrice'
import { EarlierEmployment, RehireButton } from '../components/Rehire'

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
  const [dupVacancy, setDupVacancy] = useState(null) // { message } : the PO line already has an open vacancy
  const [pastOpen, setPastOpen] = useState(false)
  const [resignOpen, setResignOpen] = useState(false)   // the Resign button's dialog
  const removePast = async (a) => {
    if (!window.confirm(`Remove ${a.poNumber} line ${a.lineNumber} (${a.startDate} to ${a.endDate}) from the history?`)) return
    try { await api.del(`/api/employees/${id}/past-assignments/${a.id}`); toast.success('Removed from the PO history'); refresh() }
    catch (e) { toast.error('Could not remove it', errorText(e)) }
  }
  const [saving, setSaving] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [focusId, setFocusId] = useState(false)
  const [params, setParams] = useSearchParams()
  // "Set Employee ID" from the notifications panel opens the editor on the ID field
  useEffect(() => {
    if (params.get('setId') && emp) { setFocusId(true); setEditOpen(true); setParams({}, { replace: true }) }
  }, [params, emp]) // eslint-disable-line react-hooks/exhaustive-deps
  const [transferOpen, setTransferOpen] = useState(false)

  const [updateList, setUpdateList] = useState([]) // fields changed since first entered, newest first
  useEffect(() => {
    api.get(`/api/employees/${id}`)
      .then((e) => { setEmp(e); setLwd(e.lastWorkingDay || ''); setError(null) })
      .catch((e) => setError(e.message))
    api.get(`/api/employees/${id}/field-updates`).then(setUpdateList).catch(() => setUpdateList([]))
  }, [id, version])
  const upd = byField(updateList)

  if (error) return <div className="card p-6 text-sm text-rose-600">{error}</div>
  if (!emp) return <div className="flex justify-center p-16"><Spinner /></div>

  const resigned = emp.status === 'RESIGNED'
  // a "+" next to an empty field fills just that field (same rights as the Edit button)
  const quick = can.emp.edit && (!resigned || can.admin)
  const quickSaved = (d) => { if (d) setEmp(d); refresh() }
  const missingLwd = emp.status === 'RESIGNING' && !emp.lastWorkingDay   // marked resigned, date still to set
  const canMarkResigned = can.markResigned
  // Resign: marks them resigned; with a date (for those who may set it) the usual replacement question follows
  const onResigned = (messages, withDate) => {
    setResignOpen(false)
    if (withDate) toast.success('Marked as resigned', messages[0] || emp.fullName)
    else toast.warning('Last working day needed', `${emp.fullName} is marked as resigned. Set the last working day as soon as it is known.`)
    messages.slice(1).forEach((m) => toast.info('Workflow', m))
    refresh()
  }
  const cur = emp.currentAssignment
  const today = date?.systemDate
  const joinsLater = emp.status === 'WAITING_TO_JOIN'
  const keepId = async () => {
    try {
      await api.put(`/api/employees/${emp.id}/confirm-employee-id`)
      toast.success('Employee ID kept', `${emp.employeeId} is now ${emp.fullName}'s Employee ID.`)
      refresh()
    } catch (e) { toast.error('Could not save', errorText(e)) }
  }
  // A re-allocation dated in the future: the new PO is "current" but the previous one is still running.
  const prev = emp.poHistory[0]
  const pendingMove = cur && today && cur.startDate > today && prev && prev.endReason === 'TRANSFERRED' && prev.endDate >= today ? prev : null
  const rate = cur?.monthlyRate
  // margins come from the server (only for roles that may see them), so they work even when salary or budget is hidden
  const pctMargin = (m) => (m != null && rate ? `${money(m, cur.currency)} (${Math.round((Number(m) / rate) * 100)}%)` : '—')

  const submitLwd = async (requireReplacement, allowDuplicateVacancy = false) => {
    setSaving(true)
    try {
      const res = await api.put(`/api/employees/${id}/last-working-day`, { lastWorkingDay: lwd || null, requireReplacement, allowDuplicateVacancy })
      res.messages.forEach((m, i) => (i === 0 ? toast.success('Resignation updated', m) : toast.info('Workflow', m)))
      setAskReplacement(false); setDupVacancy(null)
      refresh()
    } catch (e) {
      if (e.fieldErrors?.duplicateVacancy) { setAskReplacement(false); setDupVacancy({ message: e.fieldErrors.duplicateVacancy }); return }
      toast.error('Could not save last working day', Object.values(e.fieldErrors || {})[0] || e.message)
    } finally { setSaving(false) }
  }

  // The replacement question is asked once, when the resignation is first recorded. Changing the date later keeps
  // that decision (cancel the vacancy itself to stop a replacement).
  const decided = emp?.status === 'RESIGNING' && emp?.replacementRequested != null
  const onSaveLwd = () => (lwd && !decided ? setAskReplacement(true) : submitLwd(null))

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
            <StatusBadge status={employeeStatus(emp)} />
            {joinsLater && <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">Joins {fmtDate(emp.hireDate)}</span>}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500 dark:text-slate-400">
            <HrCode code={emp.employeeId} temporary={emp.systemEmployeeId} />
            <span>{emp.role}{emp.shortName && <> · “{emp.shortName}”</>}{emp.team && <> · {emp.team} team</>}</span>
          </p>
        </div>
        {(can.employees || can.del.employees) && (
          <div className="flex flex-wrap gap-2">
            {can.emp.edit && (!resigned || can.admin) &&
              <button className="btn-secondary" onClick={() => setEditOpen(true)} title={resigned ? 'Administrators can correct a resigned profile' : undefined}>
                <Pencil className="h-4 w-4" />{resigned ? 'Edit (admin)' : 'Edit'}</button>}
            {can.emp.add && resigned && <RehireButton emp={emp} onDone={(d) => { setEmp(d); refresh() }} />}
            {can.emp.move && !resigned &&
              <button className="btn-secondary" onClick={() => setTransferOpen(true)}><ArrowRightLeft className="h-4 w-4" />{cur ? 'Re-allocate PO' : 'Assign to PO'}</button>}
            {can.del.employees && <button className="btn-ghost text-rose-600 dark:text-rose-400" onClick={() => setDeleteOpen(true)} title="Delete this record permanently"><Trash2 className="h-4 w-4" />Delete</button>}
          </div>
        )}
      </div>

      {emp.systemEmployeeId && !resigned && (joinsLater ? (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-sky-300/60 bg-sky-50 p-4 text-sm text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
          <Clock className="mt-0.5 h-4 w-4 shrink-0" />
          <p>Waiting to join on <b>{fmtDate(emp.hireDate)}</b>. <span className="font-mono">{emp.employeeId}</span> is a temporary Employee ID made by the system; you'll be reminded to add their HR code once they join.</p>
        </div>
      ) : (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/70 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <IdCard className="h-5 w-5 shrink-0" />
          <p className="min-w-0 flex-1">Joined on <b>{fmtDate(emp.hireDate)}</b> with a temporary Employee ID (<span className="font-mono">{emp.employeeId}</span>). Replace it with the HR code they were given.</p>
          {can.emp.edit && <div className="flex gap-2">
            <button className="btn-primary" onClick={() => { setFocusId(true); setEditOpen(true) }}>Set Employee ID</button>
            <button className="btn-secondary" onClick={keepId} title="This ID is the real one">Keep this ID</button>
          </div>}
        </div>
      ))}

      {resigned && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-slate-300 bg-slate-100 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/60">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <p>Resigned on <b>{fmtDate(emp.lastWorkingDay)}</b>. The profile, Employee ID, contact details and PO history are retained read-only for auditing; the email, phone and ID can never be reused.
            {can.admin && <> As an administrator you can still correct the profile with <b>Edit (admin)</b>; changes are recorded in the history.</>}</p>
        </div>
      )}

      {missingLwd && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/70 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <CalendarX2 className="h-5 w-5 shrink-0" />
          <p className="min-w-0 flex-1"><b>{emp.fullName} has resigned, but the last working day isn't set.</b> Set it in the Resignation panel: until then they
            stay on their PO line and are billed as usual{emp.resignationReason ? <> · reason: {emp.resignationReason}</> : null}.</p>
          {can.emp.resign && <button className="btn-primary" onClick={() => document.getElementById('lwd-input')?.focus()}>Set last working day</button>}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Current PO */}
          <section className="card p-5">
            <h2 className="mb-4 flex items-center gap-2 font-semibold"><Briefcase className="h-4 w-4 text-indigo-500" />Current active PO</h2>
            {pendingMove && (
              <p className="mb-4 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Re-allocation planned: stays on <b>{pendingMove.poNumber}</b> ({pendingMove.projectName}) until <b>{fmtDate(pendingMove.endDate)}</b>, then moves to the PO below from <b>{fmtDate(cur.startDate)}</b>.</span>
              </p>
            )}
            {cur ? (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Info label="PO number" value={cur.poNumber} strong />
                <Info label="Line item" value={`${cur.lineNumber} · ${cur.lineDescription}`} />
                <Info label="Project" value={cur.projectName} />
                <UnitPriceInfo emp={emp} cur={cur} onChanged={refresh} />
                <Info label={cur.startDate > (today || '') ? 'Starts on' : 'Assigned since'} value={fmtDate(cur.startDate)} />
              </div>
            ) : (
              <Empty icon={Briefcase} title="No active PO allocation">{resigned ? 'Allocation closed on the last working day.' : 'Use “Assign to PO” to allocate.'}</Empty>
            )}
          </section>

          <CostSplitSection emp={emp} />

          {can.see.rewards && <RewardsSection emp={emp} />}

          {/* History */}
          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 p-5 pb-3">
              <h2 className="flex flex-1 items-center gap-2 font-semibold"><History className="h-4 w-4 text-indigo-500" />PO history log</h2>
              {can.emp.edit && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setPastOpen(true)} title="Record PO work that wasn't entered at the time"><Plus className="h-3.5 w-3.5" />Add past PO</button>}
            </div>
            {emp.poHistory.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
                  <thead><tr><th className="th">PO</th><th className="th">Line item</th><th className="th">Project</th><th className="th">From</th><th className="th">To</th><th className="th text-right">Rate</th><th className="th">Reason</th></tr></thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {emp.poHistory.map((a) => (
                      <tr key={a.id}>
                        <td className="td font-semibold">{a.poNumber}</td><td className="td">{a.lineNumber} · {a.lineDescription}</td>
                        <td className="td">{a.projectName}</td><td className="td">{fmtDate(a.startDate)}</td><td className="td">{fmtDate(a.endDate)}</td>
                        <td className="td text-right tabular-nums">{money(a.monthlyRate, a.currency)}<SpecialPriceTag price={a.monthlyRate} linePrice={a.linePrice} currency={a.currency} className="ml-1" /></td>
                        <td className="td">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium dark:bg-slate-800">{a.endReason === 'ADDED_LATER' ? 'Added later' : a.endReason === 'LEFT' ? 'Left' : a.endReason || '—'}</span>
                          {a.endReason === 'ADDED_LATER' && can.del.employees && (
                            <button className="ml-2 text-xs text-rose-600 hover:underline" onClick={() => removePast(a)} title="Remove this entry (added by mistake)">Remove</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="px-5 pb-5 text-sm text-slate-500">No previous PO assignments.</p>}
          </section>

          <EarlierEmployment empId={emp.id} />
          <ReplacementSection emp={emp} canEdit={can.emp.fill} onChanged={refresh} />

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
                    <StatusBadge status={v.status} /> Vacancy #{v.id} on {v.poNumber} line {v.lineNumber} · available from {v.availableFrom ? fmtDate(v.availableFrom) : 'the day after the last working day (not set yet)'}
                    {v.filledByEmployeeId && <span className="text-slate-500">— filled by {v.filledByEmployeeId} ({v.filledByName})</span>}
                    {v.status === 'CANCELLED' && v.cancelReason && <span className="text-slate-500">— cancelled: {v.cancelReason}</span>}
                    {v.status === 'OPEN' && <Link className="font-semibold text-indigo-600 hover:underline" to={`/add?vacancy=${v.id}`}>Onboard replacement →</Link>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="space-y-6">
          <ProfileUpdates list={updateList} />
          <section className="card space-y-4 p-5">
            <h2 className="font-semibold">Personal & contact</h2>
            {can.see.contacts ? <>
              <Info icon={Mail} label="Email (unique)" value={emp.email || '—'} updated={upd.email}
                add={!emp.email && quick && <QuickAdd emp={emp} field="email" label="email" type="email" onSaved={quickSaved} />} />
              <Info icon={Phone} label="Phone (unique)" value={emp.phone || '—'} updated={upd.phone}
                add={!emp.phone && quick && <QuickAdd emp={emp} field="phone" label="phone" type="tel" onSaved={quickSaved} />} />
            </> : <Info icon={Lock} label="Email & phone" value="Hidden by your role" />}
            <Info icon={CalendarDays} label="Hire date" value={fmtDate(emp.hireDate)} updated={upd.hireDate} />
            <Info icon={CalendarDays} label="Contract end" value={emp.contractEndDate ? fmtDate(emp.contractEndDate) : 'Not set'} updated={upd.contractEndDate}
              add={!emp.contractEndDate && quick && <QuickAdd emp={emp} field="contractEndDate" label="contract end" type="date" onSaved={quickSaved} />} />
            {emp.lastWorkingDay && <Info icon={CalendarDays} label="Last working day" value={fmtDate(emp.lastWorkingDay)} updated={upd.lastWorkingDay} />}
            {(emp.team || (quick && can.teams)) && <Info icon={Users} label="Team" value={emp.team} updated={upd.team}
              add={!emp.team && <QuickAdd emp={emp} field="team" label="team" onSaved={quickSaved} />} />}
            {(emp.recruiter || quick) && <Info label="Recruiter" value={emp.recruiter} updated={upd.recruiter}
              add={!emp.recruiter && <QuickAdd emp={emp} field="recruiter" label="recruiter" onSaved={quickSaved} />} />}
            {(emp.noticePeriod || quick) && <Info label="Notice period" value={/^\d+$/.test(emp.noticePeriod || '') ? `${emp.noticePeriod} days` : emp.noticePeriod} updated={upd.noticePeriod}
              add={!emp.noticePeriod && <QuickAdd emp={emp} field="noticePeriod" label="notice period" placeholder="e.g. 30 (days) or 1 month" onSaved={quickSaved} />} />}
            {(emp.experienceYears != null || quick) && <Info label="Experience" value={`${emp.experienceYears} years`} updated={upd.experienceYears}
              add={emp.experienceYears == null && <QuickAdd emp={emp} field="experienceYears" label="years of experience" type="number" placeholder="Years" onSaved={quickSaved} />} />}
            {(emp.resignedOn || emp.resignationReason) && <Info label="Resignation" value={[emp.resignedOn && `submitted ${fmtDate(emp.resignedOn)}`, emp.resignationReason].filter(Boolean).join(' · ')}
              updated={[upd.resignedOn, upd.resignationReason].filter(Boolean).sort((a, b) => b.at.localeCompare(a.at))[0]} />}
            {emp.notes && (
              <div>
                <p className="label flex items-center gap-1"><StickyNote className="h-3 w-3" />Notes<UpdatedTag u={upd.notes} className="ml-auto" /></p>
                <p className="whitespace-pre-line text-sm text-slate-600 dark:text-slate-400">{emp.notes}</p>
              </div>
            )}
            {!emp.notes && quick && <Info label="Notes" add={<QuickAdd emp={emp} field="notes" label="a note" onSaved={quickSaved} />} />}
            {emp.skills && (
              <div>
                <p className="label flex items-center gap-1">Skills<UpdatedTag u={upd.skills} className="ml-auto" /></p>
                <div className="flex flex-wrap gap-1.5">{emp.skills.split(',').map((s) => <span key={s} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">{s.trim()}</span>)}</div>
              </div>
            )}
            {!emp.skills && quick && <Info label="Skills" add={<QuickAdd emp={emp} field="skills" label="skills" placeholder="Comma-separated, e.g. Java, SQL" onSaved={quickSaved} />} />}
          </section>

          <section className="card space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Wallet className="h-4 w-4 text-indigo-500" />Financials</h2>
            <Info label="Unit price (PO)" value={cur ? `${money(rate, cur.currency)} / mo` : '—'} strong />
            {/* each sensitive field follows its own permission; margins come from the server */}
            {can.see.budget && <Info label="Position budget" value={emp.positionBudget != null ? money(emp.positionBudget, cur?.currency) : '—'} updated={upd.positionBudget}
              add={emp.positionBudget == null && quick && <QuickAdd emp={emp} field="positionBudget" label="position budget" type="number" placeholder={cur?.currency ? `Amount in ${cur.currency}` : 'Amount'} onSaved={quickSaved} />} />}
            {can.see.margins && <Info label="Margin (unit price − budget)" value={pctMargin(emp.marginOnBudget)} />}
            {can.see.salary && <Info label="Current salary" value={emp.monthlySalary != null ? money(emp.monthlySalary, cur?.currency) : '—'} updated={upd.monthlySalary}
              add={emp.monthlySalary == null && quick && <QuickAdd emp={emp} field="monthlySalary" label="current salary" type="number" placeholder={cur?.currency ? `Monthly, in ${cur.currency}` : 'Monthly amount'} onSaved={quickSaved} />} />}
            {can.see.margins && <Info label="Margin after net (unit price − salary)" value={pctMargin(emp.marginOnSalary)} />}
            {can.see.increases && <SalaryChanges empId={emp.id} currency={cur?.currency} />}
            {!(can.see.budget && can.see.salary && can.see.margins && can.see.increases) && (
              <Info icon={Lock} label="Hidden by your role" value={[!can.see.salary && 'salary', !can.see.budget && 'position budget', !can.see.margins && 'margins', !can.see.increases && 'salary increases'].filter(Boolean).join(', ')} />
            )}
          </section>

          {!resigned && (can.emp.resign || canMarkResigned) && (
            <section className="card p-5">
              <h2 className="mb-1 flex items-center gap-2 font-semibold"><LogOut className="h-4 w-4 text-amber-500" />Resignation</h2>
              <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                Setting a Last Working Day moves the employee to <b>Resigning</b>. The day after it (system date {date ? fmtDate(date.systemDate) : ''}), the daily job marks them <b>Resigned</b>.
                {canMarkResigned && <> Use <b>Resign</b> when they have resigned but the date isn't known yet: you'll be reminded to set it.</>}
              </p>
              {can.emp.resign && <Field label={missingLwd ? 'Last working day (missing)' : 'Last working day'}>
                <input id="lwd-input" type="date" className={`input ${missingLwd ? 'border-amber-400 ring-1 ring-amber-300 dark:border-amber-500/60' : ''}`}
                  min={emp.hireDate} value={lwd} onChange={(e) => setLwd(e.target.value)} />
              </Field>}
              <div className="mt-3 flex flex-wrap gap-2">
                {can.emp.resign && <button className="btn-primary flex-1" disabled={saving || (lwd || '') === (emp.lastWorkingDay || '')} onClick={onSaveLwd}>Save LWD</button>}
                {canMarkResigned && emp.status !== 'RESIGNING' &&
                  <button className="btn-secondary text-amber-700 dark:text-amber-300" disabled={saving} onClick={() => setResignOpen(true)}
                    title="Mark as resigned; set the last working day now or later"><LogOut className="h-4 w-4" />Resign</button>}
                {can.emp.resign && (emp.lastWorkingDay || missingLwd) &&
                  <button className="btn-secondary" disabled={saving} onClick={() => { setLwd(''); submitLwd(null) }}
                    title={missingLwd ? 'They are not leaving after all: back to Hired' : undefined}>{missingLwd ? 'Undo resignation' : 'Remove'}</button>}
              </div>
              {emp.replacementRequested != null && emp.lastWorkingDay && (
                <p className="mt-3 text-xs text-slate-500">Replacement requested: <b>{emp.replacementRequested ? 'Yes' : 'No'}</b>.
                  {' '}Changing the date keeps this decision{emp.replacementRequested ? '; to stop the replacement, cancel the vacancy itself.' : '.'}</p>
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

      <ConfirmDialog open={!!dupVacancy} onClose={() => setDupVacancy(null)} onConfirm={() => submitLwd(true, true)} busy={saving} danger={false}
        title="This line already has an open vacancy" confirmLabel="Open another vacancy">
        <p>{dupVacancy?.message}</p>
        <p className="text-xs">If the existing vacancy is already meant to replace {emp.fullName}, cancel this and fill that one instead.</p>
      </ConfirmDialog>

      <ConfirmDialog open={deleteOpen} onClose={() => setDeleteOpen(false)} onConfirm={remove} busy={deleting}
        title="Delete employee permanently?" confirmLabel="Delete employee" requireText={emp.employeeId}>
        <p>This removes <b>{emp.fullName}</b> ({emp.employeeId}) and their PO history, and frees their Employee ID, email and phone for reuse. Use it only for records created by mistake.</p>
        <p>If they filled a vacancy, that vacancy is re-opened.</p>
        <p className="text-xs">For someone who is leaving, set a <b>last working day</b> instead. Employees who appear on an issued invoice can’t be deleted.</p>
      </ConfirmDialog>
      {resignOpen && <ResignModal emp={emp} canSetDate={can.emp.resign} onClose={() => setResignOpen(false)} onDone={onResigned} />}
      {pastOpen && <PastWorkModal employee={emp} onClose={() => setPastOpen(false)} onSaved={() => { setPastOpen(false); refresh() }} />}
      <EditModal open={editOpen} onClose={() => { setEditOpen(false); setFocusId(false) }} emp={emp} onSaved={refresh} focusId={focusId} />
      <ReallocateModal open={transferOpen} onClose={() => setTransferOpen(false)} emp={emp} current={cur} onSaved={refresh} />
    </div>
  )
}

/** The Resign button: marks someone as resigned, with or without their last working day. */
function ResignModal({ emp, canSetDate, onClose, onDone }) {
  const toast = useToast()
  const cur = emp.currentAssignment
  const [reason, setReason] = useState(emp.resignationReason || '')
  const [day, setDay] = useState('')
  const [replace, setReplace] = useState(null)   // must be answered: open a vacancy to replace them?
  const [dup, setDup] = useState(null)           // the line already has an open vacancy: confirm another
  const [busy, setBusy] = useState(false)
  const save = async (allowDuplicateVacancy = false) => {
    setBusy(true)
    try {
      const res = await api.put(`/api/employees/${emp.id}/resign`, { reason: reason.trim() || null, requireReplacement: replace, allowDuplicateVacancy })
      let messages = res.messages || []
      if (day) {   // the date is known: set it now (the replacement decision above is kept)
        try {
          const set = await api.put(`/api/employees/${emp.id}/last-working-day`, { lastWorkingDay: day, requireReplacement: null })
          messages = [...messages.slice(0, 1), ...(set.messages || [])]
        } catch (e) {
          toast.error('Marked as resigned, but the last working day was not saved', Object.values(e.fieldErrors || {})[0] || e.message)
        }
      }
      onDone(messages, !!day)
    } catch (e) {
      if (e.fieldErrors?.duplicateVacancy) { setDup(e.fieldErrors.duplicateVacancy); return }
      toast.error('Could not mark as resigned', Object.values(e.fieldErrors || {})[0] || e.message)
    } finally { setBusy(false) }
  }
  const choice = (value, label, hint) => (
    <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 ${replace === value ? 'border-indigo-400 bg-indigo-50 dark:border-indigo-500/60 dark:bg-indigo-500/10' : 'border-slate-200 dark:border-slate-700'}`}>
      <input type="radio" name="replace" className="mt-0.5" checked={replace === value} onChange={() => setReplace(value)} />
      <span><b>{label}</b><span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span></span>
    </label>
  )
  return (
    <>
      <Modal open={!dup} onClose={onClose} title={`Mark ${emp.fullName} as resigned`}
        footer={<>
          <button className="btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy || replace === null} onClick={() => save()}
            title={replace === null ? 'Answer whether a replacement is needed' : undefined}><LogOut className="h-4 w-4" />Resign</button>
        </>}>
        <div className="space-y-4 text-sm">
          <p className="text-slate-600 dark:text-slate-400">
            They move to <b>Resigning</b> and stay on their PO line, billed as usual, until their last working day.
          </p>
          <Field label="Reason (optional)">
            <textarea className="input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {canSetDate && (
            <Field label="Last working day (if known)">
              <input type="date" className="input" min={emp.hireDate} value={day} onChange={(e) => setDay(e.target.value)} />
            </Field>
          )}
          <div>
            <p className="label">Create a vacant position to replace them?</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {choice(true, 'Yes, open a vacancy', cur
                ? `On ${cur.poNumber}, line ${cur.lineNumber} at ${money(cur.monthlyRate, cur.currency)}/mo, available from the day after the last working day${day ? ` (${fmtDate(day)})` : ' once it is set'}.`
                : 'They have no active PO line, so no vacancy can be opened.')}
              {choice(false, 'No replacement', 'The PO slot is released after the last working day.')}
            </div>
            <p className="mt-1 text-xs text-slate-500">If the resignation is undone, a vacancy opened here is removed.</p>
          </div>
          {!day && (
            <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <CalendarX2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>No last working day yet: the profile will show it as missing, and people who get the
                “Resigned without a last working day” notification will be reminded until it is set.</span>
            </p>
          )}
        </div>
      </Modal>
      <ConfirmDialog open={!!dup} onClose={() => setDup(null)} onConfirm={() => { setDup(null); save(true) }} busy={busy} danger={false}
        title="This line already has an open vacancy" confirmLabel="Open another vacancy">
        <p>{dup}</p>
        <p className="text-xs">If the existing vacancy is already meant to replace {emp.fullName}, cancel this and choose <b>No replacement</b>.</p>
      </ConfirmDialog>
    </>
  )
}

function Info({ label, value, icon: Icon, strong, updated, add }) {
  return (
    <div className="min-w-0">
      <p className="label flex items-center gap-2">{label}{updated && <UpdatedTag u={updated} className="ml-auto" />}</p>
      {add || <p className={`flex items-center gap-1.5 truncate text-sm ${strong ? 'font-semibold' : ''}`}>{Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" />}{value}</p>}
    </div>
  )
}

function EditModal({ open, onClose, emp, onSaved, focusId = false }) {
  const toast = useToast()
  const { can } = useAuth()   // fields the role can't see aren't shown; the server keeps their stored values
  const { date } = useSystem()
  const [f, setF] = useState(null)
  const [endFollows, setEndFollows] = useState(true)   // contract end follows the hire date until typed in by hand
  const [endChanged, setEndChanged] = useState(false)
  const [errors, setErrors] = useState({})
  useEffect(() => {
    if (open) {
      setF({ employeeId: emp.employeeId, fullName: emp.fullName, email: emp.email ?? '', phone: emp.phone ?? '', role: emp.role, hireDate: emp.hireDate,
        monthlySalary: emp.monthlySalary ?? '', skills: emp.skills ?? '', experienceYears: emp.experienceYears ?? '',
        shortName: emp.shortName ?? '', team: emp.team ?? '', recruiter: emp.recruiter ?? '', noticePeriod: emp.noticePeriod ?? '',
        positionBudget: emp.positionBudget ?? '', resignationReason: emp.resignationReason ?? '', resignedOn: emp.resignedOn ?? '', notes: emp.notes ?? '', contractEndDate: emp.contractEndDate ?? '' })
      setErrors({})
      setEndFollows(true); setEndChanged(false)
    }
  }, [open, emp])
  if (!f) return null
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  // changing the hire date moves the contract end with it (one-year terms), unless it was set by hand here
  const setHire = (e) => {
    const hireDate = e.target.value
    if (endFollows && hireDate) {
      const end = contractEndFromHire(hireDate, date?.systemDate)
      setF({ ...f, hireDate, contractEndDate: end }); setEndChanged(end !== (emp.contractEndDate ?? ''))
    } else setF({ ...f, hireDate })
  }
  const setEnd = (e) => { setEndFollows(false); setEndChanged(false); setF({ ...f, contractEndDate: e.target.value }) }
  const num = (v) => (v === '' ? null : Number(v))
  const save = async () => {
    try {
      await api.put(`/api/employees/${emp.id}`, {
        employeeId: f.employeeId, fullName: f.fullName, email: f.email || null, phone: f.phone || null, role: f.role,
        hireDate: f.hireDate, monthlySalary: num(f.monthlySalary), skills: f.skills, experienceYears: num(f.experienceYears),
        extra: {
          shortName: f.shortName, team: f.team, recruiter: f.recruiter, noticePeriod: f.noticePeriod,
          positionBudget: num(f.positionBudget), resignationReason: f.resignationReason, resignedOn: f.resignedOn || null, notes: f.notes, contractEndDate: f.contractEndDate || null,
        },
      })
      toast.success('Profile updated', f.employeeId)
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save', errorText(e)) }
  }
  const err = (k) => (errors[k] ? 'input-error' : '')
  return (
    <Modal open={open} onClose={onClose} title={`Edit ${emp.employeeId}`} width="max-w-3xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save}>Save changes</button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="Employee ID / HR code" required error={errors.employeeId} hint="Locked once billed on an invoice"><input className={`input ${err('employeeId')}`} value={f.employeeId} onChange={set('employeeId')} autoFocus={focusId} onFocus={(e) => focusId && e.target.select()} /></Field>
        <Field label="Full name" required error={errors.fullName} className="sm:col-span-2"><input className="input" value={f.fullName} onChange={set('fullName')} /></Field>
        <Field label="Short name"><input className="input" value={f.shortName} onChange={set('shortName')} /></Field>
        {can.see.contacts && <>
          <Field label="Email" error={errors.email}><input className={`input ${err('email')}`} value={f.email} onChange={set('email')} /></Field>
          <Field label="Phone" error={errors.phone}><input className={`input ${err('phone')}`} value={f.phone} onChange={set('phone')} /></Field>
        </>}
        <Field label="Title / role" required error={errors.role}><input className="input" value={f.role} onChange={set('role')} /></Field>
        <Field label="Team"><TeamInput value={f.team} disabled={!can.teams} title={can.teams ? undefined : "Setting the team needs the \"Teams\" permission"} onChange={(v) => set('team')({ target: { value: v } })} /></Field>
        <Field label="Hire date" required error={errors.hireDate}><input type="date" className="input" value={f.hireDate} onChange={setHire} /></Field>
        <Field label="Contract end date" hint={endChanged ? 'Updated from the new hire date (one-year terms). Change it if needed.' : endFollows ? 'Follows the hire date when you change it' : 'Set by hand'}>
          <input type="date" className={`input ${endChanged ? 'border-cyan-400 ring-2 ring-cyan-400/20' : ''}`} value={f.contractEndDate} onChange={setEnd} />
        </Field>
        {can.see.salary && <Field label="Current salary" error={errors.monthlySalary}><input type="number" className="input" value={f.monthlySalary} onChange={set('monthlySalary')} /></Field>}
        {can.see.budget && <Field label="Position budget" hint="Paid after our margin" error={errors['extra.positionBudget']}><input type="number" className="input" value={f.positionBudget} onChange={set('positionBudget')} /></Field>}
        <Field label="Notice period"><input className="input" value={f.noticePeriod} onChange={set('noticePeriod')} placeholder="e.g. 30" /></Field>
        <Field label="Recruiter"><input className="input" value={f.recruiter} onChange={set('recruiter')} /></Field>
        <Field label="Experience (years)"><input type="number" className="input" value={f.experienceYears} onChange={set('experienceYears')} /></Field>
        <Field label="Resignation date" hint="The last working day: Resigned once it has passed (Resigning until then); the contract ends on it">
          <input type="date" className="input" min={f.hireDate || undefined} value={f.resignedOn}
            onChange={(e) => { const d = e.target.value; if (d) { setEndFollows(false); setEndChanged(false) } setF({ ...f, resignedOn: d, contractEndDate: d || f.contractEndDate }) }} />
        </Field>
        <Field label="Resignation reason" className="sm:col-span-2"><input className="input" value={f.resignationReason} onChange={set('resignationReason')} /></Field>
        <Field label="Skills" className="sm:col-span-3"><input className="input" value={f.skills} onChange={set('skills')} /></Field>
        <Field label="Notes" className="sm:col-span-3"><textarea rows={3} className="input" value={f.notes} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  )
}

/** Scheduled and applied salary increases (annual increase imports). */
function SalaryChanges({ empId, currency }) {
  const { version } = useSystem()
  const [rows, setRows] = useState([])
  useEffect(() => { api.get(`/api/employees/${empId}/salary-changes`).then(setRows).catch(() => setRows([])) }, [empId, version])
  const shown = rows.filter((r) => r.status !== 'CANCELLED')
  if (!shown.length) return null
  return (
    <div>
      <p className="label">Salary increases</p>
      <ul className="space-y-1 text-sm">
        {shown.map((r) => (
          <li key={r.id} className="flex flex-wrap items-baseline gap-x-2">
            <span className={`rounded px-1.5 text-[11px] font-semibold ${r.status === 'APPLIED' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300'}`}>
              {r.status === 'APPLIED' ? 'Applied' : 'Scheduled'}
            </span>
            <span className="tabular-nums">+{Number(r.increasePct)}% on {fmtDate(r.effectiveDate)}</span>
            <span className="text-xs tabular-nums text-slate-500">
              {r.status === 'APPLIED' ? `${money(r.oldSalary, currency)} → ${money(r.newSalary, currency)}` : r.projectedSalary != null ? `→ ${money(r.projectedSalary, currency)}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The update the Edit window sends, built from the profile as it is with only the given fields changed. */
function updateBody(emp, changes) {
  const v = (k) => (k in changes ? changes[k] : emp[k])
  return {
    employeeId: emp.employeeId, fullName: emp.fullName, email: v('email') || null, phone: v('phone') || null, role: emp.role,
    hireDate: emp.hireDate, monthlySalary: v('monthlySalary') ?? null, skills: v('skills') ?? '', experienceYears: v('experienceYears') ?? null,
    extra: {
      shortName: emp.shortName ?? '', team: v('team') ?? '', recruiter: v('recruiter') ?? '', noticePeriod: v('noticePeriod') ?? '',
      positionBudget: v('positionBudget') ?? null, resignationReason: emp.resignationReason ?? '', resignedOn: emp.resignedOn || null,
      notes: v('notes') ?? '', contractEndDate: v('contractEndDate') || null,
    },
  }
}

const NUMERIC = ['monthlySalary', 'positionBudget', 'experienceYears']

/**
 * A "+" next to an empty profile field: opens a small box right there to fill just that field, saved like the Edit
 * window (same checks, recorded in the profile's history). Enter saves, Esc cancels.
 */
function QuickAdd({ emp, field, label, type = 'text', placeholder, onSaved }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const close = () => { setOpen(false); setValue(''); setError(null) }
  const save = async () => {
    const raw = value.trim()
    if (!raw) { setError('Enter a value, or press Esc'); return }
    const val = NUMERIC.includes(field) ? Number(raw) : raw
    if (NUMERIC.includes(field) && (Number.isNaN(val) || val < 0)) { setError('Enter a positive number'); return }
    setSaving(true)
    try {
      const d = await api.put(`/api/employees/${emp.id}`, updateBody(emp, { [field]: val }))
      toast.success(`${label.charAt(0).toUpperCase()}${label.slice(1)} added`, emp.employeeId)
      close(); onSaved(d)
    } catch (e) {
      setError((e.fieldErrors && (e.fieldErrors[field] || Object.values(e.fieldErrors)[0])) || errorText(e))
    } finally { setSaving(false) }
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} title={`Add ${label}`} aria-label={`Add ${label}`}
        className="mt-0.5 inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-500 transition hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-600 dark:border-slate-600 dark:text-slate-400 dark:hover:border-indigo-400 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300">
        <Plus className="h-3.5 w-3.5" />Add
      </button>
    )
  }
  return (
    <div className="mt-1">
      <div className="flex items-center gap-1.5">
        <input autoFocus type={type} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 'any' : undefined}
          className={`input h-8 min-w-0 flex-1 px-2 py-1 text-sm ${error ? 'input-error' : ''}`} value={value} placeholder={placeholder} disabled={saving}
          onChange={(e) => { setValue(e.target.value); setError(null) }} aria-label={label}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save() } if (e.key === 'Escape') { e.preventDefault(); close() } }} />
        <button type="button" className="btn-primary h-8 shrink-0 px-2.5 py-0 text-xs" onClick={save} disabled={saving}>{saving ? '…' : 'Save'}</button>
        <button type="button" className="btn-secondary h-8 shrink-0 px-2 py-0 text-xs" onClick={close} disabled={saving} aria-label="Cancel"><X className="h-3.5 w-3.5" /></button>
      </div>
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </div>
  )
}
