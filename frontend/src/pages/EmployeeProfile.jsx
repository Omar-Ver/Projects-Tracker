import { SENIORITY_LEVELS, SeniorityBadge, SeniorityInput } from '../components/Seniority'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, Mail, Phone, CalendarDays, Wallet, Briefcase, History, Pencil, ArrowRightLeft, LogOut, UserCheck, HelpCircle, Lock, Trash2,
  Users, StickyNote, Clock, IdCard, Plus, CalendarX2, X, UserX, Ban,
  Undo2, CalendarClock,
} from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { ReplacementEmailDialog } from '../components/ReplacementEmail'
import { contractEndFromHire, fmtDate, money } from '../format'
import { ConfirmDialog, Empty, Field, Modal, Spinner, StatusBadge, Tabs, employeeStatus } from '../components/ui'
import { TeamInput } from '../components/Teams'
import HistoryTimeline from '../components/History'
import ReallocateModal from '../components/ReallocateModal'
import { RewardsSection } from '../components/Rewards'
import { CostSplitSection } from '../components/CostSplits'
import PastWorkModal, { EditHistoryEntryModal } from '../components/PastWork'
import { ReplacementSection } from '../components/Replacements'
import { HrCode, ProfileUpdates, UpdatedTag, byField } from '../components/FieldUpdates'
import { SpecialPriceTag, UnitPriceInfo } from '../components/UnitPrice'
import { EarlierEmployment, RehireButton } from '../components/Rehire'
import { AttachmentsSection } from '../components/Attachments'
import { BlacklistBanner, BlacklistModal } from '../components/Blacklist'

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
  const [fixing, setFixing] = useState(null)   // a PO history entry being corrected
  const [resignOpen, setResignOpen] = useState(false)   // the Resign button's dialog
  const [retaining, setRetaining] = useState(false)     // undo the resignation: they stay
  const [askTa, setAskTa] = useState(false)             // e-mail Talent Acquisition for a replacement
  const [dropOpen, setDropOpen] = useState(false)       // a candidate waiting to join dropped the offer
  const [blacklistOpen, setBlacklistOpen] = useState(false)
  const [requests, setRequests] = useState([])          // requests to re-hire them (blacklisted)
  const removePast = async (a) => {
    if (!window.confirm(`Remove ${a.poNumber} line ${a.lineNumber} (${fmtDate(a.startDate)} to ${fmtDate(a.endDate)}) from ${emp.fullName}'s PO history? Use this for an entry added by mistake.`)) return
    try { await api.del(`/api/employees/${id}/past-assignments/${a.id}`); toast.success('Removed from the PO history'); refresh() }
    catch (e) { toast.error('Could not remove it', errorText(e)) }
  }
  const [saving, setSaving] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [focusId, setFocusId] = useState(false)
  const [params, setParams] = useSearchParams()
  // second tab: personal documents, only for people allowed to see them
  const profileTab = can.personalDocs && params.get('view') === 'personal' ? 'personal' : 'overview'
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
    api.get(`/api/employees/${id}/rehire-requests`).then(setRequests).catch(() => setRequests([]))
  }, [id, version])
  const upd = byField(updateList)

  if (error) return <div className="card p-6 text-sm text-rose-600">{error}</div>
  if (!emp) return <div className="flex justify-center p-16"><Spinner /></div>

  const resigned = emp.status === 'RESIGNED'
  // turned the offer down before joining: kept read-only like a resigned person
  const dropped = resigned && emp.exitType === 'DROPPED'
  // who replaced them: the next person in their replacement chain (a filled vacancy they left)
  const chainAt = (emp.replacementChain || []).findIndex((s) => s.self)
  const replacedBy = chainAt >= 0 ? emp.replacementChain[chainAt + 1] : null
  // a "+" next to an empty field fills just that field (same rights as the Edit button)
  const quick = can.emp.edit && (!resigned || can.admin)
  // each "+" only where that group of fields may be changed
  const quickFor = (group) => can.edit[group] && (!resigned || can.admin)
  const quickSaved = (d) => { if (d) setEmp(d); refresh() }
  const missingLwd = emp.status === 'RESIGNING' && !emp.lastWorkingDay   // marked resigned, date still to set
  const canMarkResigned = can.markResigned
  // Resign: marks them resigned; with a date (for those who may set it) the usual replacement question follows
  const onResigned = (messages, withDate, replace) => {
    setResignOpen(false)
    if (replace) setAskTa(true)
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

  // date: what to save (null takes the last working day off: they stay); by default the date in the field
  const submitLwd = async (requireReplacement, allowDuplicateVacancy = false, date = lwd) => {
    setSaving(true)
    try {
      const res = await api.put(`/api/employees/${id}/last-working-day`, { lastWorkingDay: date || null, requireReplacement, allowDuplicateVacancy })
      res.messages.forEach((m, i) => (i === 0 ? toast.success('Resignation updated', m) : toast.info('Workflow', m)))
      setAskReplacement(false); setDupVacancy(null); setRetaining(false)
      refresh()
      if (requireReplacement === true) setAskTa(true)   // a replacement was asked for: e-mail Talent Acquisition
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
      <div className="card mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-lg font-bold text-white">
          {emp.fullName.split(' ').map((p) => p[0]).slice(0, 2).join('')}
        </div>
        <div className="min-w-0 flex-1 sm:min-w-[18rem]">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold">{emp.fullName}</h1>
            <StatusBadge status={employeeStatus(emp)} />
            {emp.blacklisted && <span className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-0.5 text-xs font-semibold text-white"><Ban className="h-3 w-3" />Blacklisted</span>}
            {joinsLater && <span className="rounded-md bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">{emp.hireDatePending ? 'Hiring date not set' : `Joins ${fmtDate(emp.hireDate)}`}</span>}
          </div>
          {/* the job title with the seniority right beside it */}
          <p className="mt-1 flex min-w-0 items-center gap-2">
            <span className="truncate text-base font-semibold text-slate-700 dark:text-slate-200" title={emp.role}>{emp.role}</span>
            <SeniorityBadge value={emp.seniority} size="md" />
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500 dark:text-slate-400">
            <HrCode code={emp.employeeId} temporary={emp.systemEmployeeId} />
            {emp.shortName && <span>“{emp.shortName}”</span>}
            {emp.team && <span>{emp.shortName && '· '}{emp.team} team</span>}
          </p>
        </div>
        {(can.employees || can.del.employees) && (
          <div className="flex flex-wrap gap-2">
            {can.emp.edit && (!resigned || can.admin) &&
              <button className="btn-secondary" onClick={() => setEditOpen(true)} title={resigned ? 'Administrators can correct a resigned profile' : undefined}>
                <Pencil className="h-4 w-4" />{resigned ? 'Edit (admin)' : 'Edit'}</button>}
            {can.emp.add && resigned && <RehireButton emp={emp} onDone={(d) => { if (d) setEmp(d); refresh() }} />}
            {can.blacklist && !emp.blacklisted &&
              <button className="btn-ghost text-rose-600 dark:text-rose-400" onClick={() => setBlacklistOpen(true)}
                title="They can't be added again or re-hired without approval"><Ban className="h-4 w-4" />Blacklist</button>}
            {can.emp.move && !resigned &&
              <button className="btn-secondary" onClick={() => setTransferOpen(true)}><ArrowRightLeft className="h-4 w-4" />{cur ? 'Re-allocate PO' : 'Assign to PO'}</button>}
            {can.emp.resign && joinsLater &&
              <button className="btn-secondary text-rose-600 dark:text-rose-400" onClick={() => setDropOpen(true)}
                title="They won't join after all: mark them Dropped and open their position again"><UserX className="h-4 w-4" />Dropped the offer</button>}
            {can.del.employees && <button className="btn-ghost text-rose-600 dark:text-rose-400" onClick={() => setDeleteOpen(true)} title="Delete this record permanently"><Trash2 className="h-4 w-4" />Delete</button>}
          </div>
        )}
      </div>

      {emp.blacklisted && <BlacklistBanner emp={emp} requests={requests} canUnblacklist={can.blacklist} onChanged={refresh} />}

      {emp.hireDatePending && !resigned && <HireDatePendingBanner emp={emp} canSet={can.edit.hr || can.emp.fill || can.emp.add} onSet={refresh} />}

      {emp.systemEmployeeId && !emp.hireDatePending && !resigned && (joinsLater ? (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-sky-300/60 bg-sky-50 p-4 text-sm text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
          <Clock className="mt-0.5 h-4 w-4 shrink-0" />
          <p>Waiting to join on <b>{fmtDate(emp.hireDate)}</b>. <span className="font-mono">{emp.employeeId}</span> is a temporary Employee ID made by the system; you'll be reminded to add their HR code once they join.</p>
        </div>
      ) : (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/70 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <IdCard className="h-5 w-5 shrink-0" />
          <p className="min-w-0 flex-1">Joined on <b>{fmtDate(emp.hireDate)}</b> with a temporary Employee ID (<span className="font-mono">{emp.employeeId}</span>). Replace it with the HR code they were given.</p>
          {can.edit.nameId && <div className="flex gap-2">
            <button className="btn-primary" onClick={() => { setFocusId(true); setEditOpen(true) }}>Set Employee ID</button>
            <button className="btn-secondary" onClick={keepId} title="This ID is the real one">Keep this ID</button>
          </div>}
        </div>
      ))}

      {resigned && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-slate-300 bg-slate-100 p-4 text-sm dark:border-slate-700 dark:bg-slate-800/60">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <p>{dropped
            ? <>Dropped the offer on <b>{fmtDate(emp.resignedOn)}</b>, before joining{emp.resignationReason ? <> · reason: <b>{emp.resignationReason}</b></> : null}. Their position was opened again, replacing them.</>
            : <>Resigned on <b>{fmtDate(emp.lastWorkingDay)}</b>.</>} The profile, Employee ID, contact details and PO history are retained read-only for auditing; the email, phone and ID can never be reused.
            {can.admin && <> As an administrator you can still correct the profile with <b>Edit (admin)</b>; changes are recorded in the history.</>}</p>
        </div>
      )}

      {replacedBy && (
        <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-300/70 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
          <UserCheck className="h-5 w-5 shrink-0" />
          <span>Replaced by <Link to={`/employees/${replacedBy.employeePk}`} className="font-semibold underline decoration-emerald-400 underline-offset-2 hover:text-emerald-700 dark:hover:text-emerald-100">{replacedBy.fullName}</Link>
            {' '}<span className="font-mono text-xs">{replacedBy.employeeId}</span>
            {replacedBy.replacedOn ? <> since <b>{fmtDate(replacedBy.replacedOn)}</b></> : null}
            {replacedBy.vacancyId ? <> · vacancy #{replacedBy.vacancyId}</> : null}</span>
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

      {can.personalDocs && (
        <div className="mb-6">
          <Tabs active={profileTab} onChange={(t) => setParams(t === 'personal' ? { view: 'personal' } : {}, { replace: true })}
            tabs={[{ key: 'overview', label: 'Overview' }, { key: 'personal', label: 'Personal' }]} />
        </div>
      )}
      {profileTab === 'overview' ? (
      <div className="grid gap-7 lg:grid-cols-3">
        <div className="space-y-7 lg:col-span-2">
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
              <Empty icon={Briefcase} title="No active PO allocation">{dropped ? 'They dropped the offer before joining, so they were taken off the PO line.' : resigned ? 'Allocation closed on the last working day.' : 'Use “Assign to PO” to allocate.'}</Empty>
            )}
          </section>

          <AttachmentsSection emp={emp} canEdit={can.files}
            onResumeApply={quick ? async (changes) => { const d = await api.put(`/api/employees/${emp.id}`, updateBody(emp, changes)); setEmp(d); refresh() } : undefined} />
          {/* ID, passport...: only people given "Personal documents" see this card */}

          <CostSplitSection emp={emp} />

          {can.see.rewards && <RewardsSection emp={emp} />}

          {/* History */}
          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 p-5 pb-3">
              <h2 className="flex flex-1 items-center gap-2 font-semibold"><History className="h-4 w-4 text-indigo-500" />PO history log</h2>
              {can.pastWork && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setPastOpen(true)} title="Record PO work that wasn't entered at the time"><Plus className="h-3.5 w-3.5" />Add past PO</button>}
            </div>
            {emp.poHistory.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
                  <thead><tr><th className="th">PO</th><th className="th">Line item</th><th className="th">Project</th><th className="th">From</th><th className="th">To</th><th className="th text-right">Rate</th><th className="th">Reason</th></tr></thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {emp.poHistory.map((a) => (
                      <tr key={a.id}>
                        <td className="td font-semibold">{a.poNumber}</td><td className="td">{a.lineNumber} · {a.lineDescription}</td>
                        <td className="td">{a.projectName}</td><td className="td">{fmtDate(a.startDate)}</td><td className="td">{fmtDate(a.endDate)}{a.pastPoEnd && <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300" title="Entered for dates after the PO ended: billed while the line has budget">After PO end</span>}</td>
                        <td className="td text-right tabular-nums">{money(a.monthlyRate, a.currency)}<SpecialPriceTag price={a.monthlyRate} linePrice={a.linePrice} currency={a.currency} className="ml-1" /></td>
                        <td className="td">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium dark:bg-slate-800">{a.endReason === 'ADDED_LATER' ? 'Added later' : a.endReason === 'LEFT' ? 'Left' : a.endReason || '—'}</span>
                          {can.pastWork && <button className="ml-2 text-xs font-medium text-indigo-600 hover:underline dark:text-cyan-300" onClick={() => setFixing(a)} title="Fix this entry: PO, line, dates or rate">Edit</button>}
                          {can.del.pastWork && <button className="ml-2 text-xs text-rose-600 hover:underline" onClick={() => removePast(a)} title="Remove this entry (entered by mistake)">Remove</button>}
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
                    {v.filledByEmployeeId && <span className="text-slate-500">— filled by {v.filledById
                      ? <Link to={`/employees/${v.filledById}`} className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400">{v.filledByName}</Link>
                      : v.filledByName} <span className="font-mono text-xs">{v.filledByEmployeeId}</span>{v.filledAt ? ` on ${fmtDate(v.filledAt)}` : ''}</span>}
                    {v.status === 'CANCELLED' && v.cancelReason && <span className="text-slate-500">— cancelled: {v.cancelReason}</span>}
                    {v.status === 'OPEN' && <Link className="font-semibold text-indigo-600 hover:underline" to={`/add?vacancy=${v.id}`}>Onboard replacement →</Link>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="space-y-7">
          <ProfileUpdates list={updateList} />
          {/* Contact */}
          <section className="card space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Mail className="h-4 w-4 text-indigo-500" />Contact</h2>
            {can.see.contacts ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
              <Info icon={Mail} label="Email (unique)" value={emp.email || '—'} updated={upd.email}
                add={!emp.email && quickFor('contacts') && <QuickAdd emp={emp} field="email" label="email" type="email" onSaved={quickSaved} />} />
              <Info icon={Phone} label="Phone (unique)" value={emp.phone || '—'} updated={upd.phone}
                add={!emp.phone && quickFor('contacts') && <QuickAdd emp={emp} field="phone" label="phone" type="tel" onSaved={quickSaved} />} />
            </div> : <Info icon={Lock} label="Email & phone" value="Hidden by your role" />}
          </section>

          {/* Title, seniority and team together */}
          <section className="card space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><IdCard className="h-4 w-4 text-indigo-500" />Role & team</h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2"><Info label="Title / role" value={emp.role} strong updated={upd.role} /></div>
              {(emp.seniority || quickFor('hr')) ? <Info label="Seniority" value={<SeniorityBadge value={emp.seniority} size="md" />} updated={upd.seniority}
                add={quickFor('hr') && <SeniorityPicker emp={emp} onSaved={quickSaved} />} /> : <Info label="Seniority" value="—" />}
              {(emp.team || (quick && can.teams)) ? <Info icon={Users} label="Team" value={emp.team} updated={upd.team}
                add={!emp.team && <QuickAdd emp={emp} field="team" label="team" onSaved={quickSaved} />} /> : <Info icon={Users} label="Team" value="—" />}
              {(emp.experienceYears != null || quickFor('skills')) && <div className="col-span-2"><Info label="Experience" value={`${emp.experienceYears} years`} updated={upd.experienceYears}
                add={emp.experienceYears == null && <QuickAdd emp={emp} field="experienceYears" label="years of experience" type="number" placeholder="Years" onSaved={quickSaved} />} /></div>}
            </div>
            {emp.skills && (
              <div>
                <p className="label flex items-center gap-1">Skills<UpdatedTag u={upd.skills} className="ml-auto" /></p>
                <div className="flex flex-wrap gap-1.5">{emp.skills.split(',').map((s) => <span key={s} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">{s.trim()}</span>)}</div>
              </div>
            )}
            {!emp.skills && quickFor('skills') && <Info label="Skills" add={<QuickAdd emp={emp} field="skills" label="skills" placeholder="Comma-separated, e.g. Java, SQL" onSaved={quickSaved} />} />}
          </section>

          {/* Every date in order: hired, contract end / resignation, last working day */}
          <KeyDates emp={emp} upd={upd} today={today} quick={quickFor('hr')} quickSaved={quickSaved} />

          <section className="card space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><StickyNote className="h-4 w-4 text-indigo-500" />Notes<UpdatedTag u={upd.notes} className="ml-auto" /></h2>
            {emp.notes && (
                <p className="whitespace-pre-line text-sm text-slate-600 dark:text-slate-400">{emp.notes}</p>
            )}
            {!emp.notes && quickFor('skills') && <QuickAdd emp={emp} field="notes" label="a note" onSaved={quickSaved} />}
            {!emp.notes && !quickFor('skills') && <p className="text-sm text-slate-500">No notes.</p>}
          </section>

          <section className="card space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Wallet className="h-4 w-4 text-indigo-500" />Financials</h2>
            <Info label="Unit price (PO)" value={cur ? `${money(rate, cur.currency)} / mo` : '—'} strong />
            {/* each sensitive field follows its own permission; margins come from the server */}
            {can.see.budget && <Info label="Position budget" value={emp.positionBudget != null ? money(emp.positionBudget, cur?.currency) : '—'} updated={upd.positionBudget}
              add={emp.positionBudget == null && quickFor('budget') && <QuickAdd emp={emp} field="positionBudget" label="position budget" type="number" placeholder={cur?.currency ? `Amount in ${cur.currency}` : 'Amount'} onSaved={quickSaved} />} />}
            {can.see.margins && <Info label="Margin (unit price − budget)" value={pctMargin(emp.marginOnBudget)} />}
            {can.see.salary && <Info label="Current salary" value={emp.monthlySalary != null ? money(emp.monthlySalary, cur?.currency) : '—'} updated={upd.monthlySalary}
              add={emp.monthlySalary == null && quickFor('salary') && <QuickAdd emp={emp} field="monthlySalary" label="current salary" type="number" placeholder={cur?.currency ? `Monthly, in ${cur.currency}` : 'Monthly amount'} onSaved={quickSaved} />} />}
            {can.see.margins && <Info label="Margin after net (unit price − salary)" value={pctMargin(emp.marginOnSalary)} />}
            {can.see.increases && <SalaryChanges emp={emp} currency={cur?.currency} canSchedule={can.edit.salary && can.see.salary && !resigned} />}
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
                  <button className="btn-secondary" disabled={saving} onClick={() => setRetaining(true)}
                    title="They are staying (retained): back to Hired, the replacement position is removed"><Undo2 className="h-4 w-4" />Undo resignation</button>}
                {(emp.lastWorkingDay || emp.status === 'RESIGNING') &&
                  <button className="btn-secondary w-full" onClick={() => setAskTa(true)} title="E-mail the Talent Acquisition team asking for a replacement (opens Outlook)"><Mail className="h-4 w-4" />Ask TA for a replacement</button>}
              </div>
              {emp.replacementRequested != null && emp.lastWorkingDay && (
                <p className="mt-3 text-xs text-slate-500">Replacement requested: <b>{emp.replacementRequested ? 'Yes' : 'No'}</b>.
                  {' '}Changing the date keeps this decision.{emp.replacementRequested ? ' If they stay, Undo resignation also removes the replacement position.' : ''}</p>
              )}
            </section>
          )}
        </div>
      </div>
      ) : (
        <PersonalTab emp={emp} />
      )}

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

      <ConfirmDialog open={retaining} onClose={() => setRetaining(false)} busy={saving} danger={false} confirmLabel="Undo resignation"
        title={`Is ${emp.fullName} staying?`} onConfirm={() => { setLwd(''); submitLwd(null, false, null) }}>
        <p>Use this when they were retained or resigned by mistake. Everything goes back to how it was before the resignation:</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Status back to <b>Hired</b>{emp.lastWorkingDay ? <>; the last working day ({fmtDate(emp.lastWorkingDay)}) is removed</> : null}.</li>
          <li>The contract goes back to its yearly term.</li>
          {emp.replacementRequested && <li>The replacement position opened for them is <b>removed</b> (if it hasn't been filled).</li>}
          <li>Reminders to set the last working day stop.</li>
        </ul>
        <p className="mt-2 text-xs text-slate-500">It is recorded in the history.</p>
      </ConfirmDialog>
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
      {/* keyed on the date: opened right after saving it, it refills once the profile has reloaded */}
      {askTa && <ReplacementEmailDialog key={`${emp.id}-${emp.lastWorkingDay}-${emp.currentAssignment?.id}`} emp={emp} onClose={() => setAskTa(false)} />}
      {resignOpen && <ResignModal emp={emp} canSetDate={can.emp.resign} onClose={() => setResignOpen(false)} onDone={onResigned} />}
      {blacklistOpen && <BlacklistModal emp={emp} onClose={() => setBlacklistOpen(false)} onDone={() => { setBlacklistOpen(false); refresh() }} />}
      {dropOpen && <DropModal emp={emp} onClose={() => setDropOpen(false)} onDone={(r) => { setDropOpen(false); r.messages.forEach((m, i) => (i === 0 ? toast.success('Marked as dropped', m) : toast.info('Workflow', m))); refresh() }} />}
      {pastOpen && <PastWorkModal employee={emp} onClose={() => setPastOpen(false)} onSaved={() => { setPastOpen(false); refresh() }} />}
      {fixing && <EditHistoryEntryModal employee={emp} entry={fixing} onClose={() => setFixing(null)} onSaved={() => { setFixing(null); refresh() }} />}
      <EditModal open={editOpen} onClose={() => { setEditOpen(false); setFocusId(false) }} emp={emp} onSaved={refresh} focusId={focusId} />
      <ReallocateModal open={transferOpen} onClose={() => setTransferOpen(false)} emp={emp} current={cur} onSaved={refresh} />
    </div>
  )
}

const DROP_REASONS = ['Accepted another offer', 'Counter-offer from current employer', 'Salary expectations', 'Personal reasons', 'Relocation', 'No longer responding']

/** A candidate waiting to join who turned the offer down: Dropped, with the reason; their position opens again. */
function DropModal({ emp, onClose, onDone }) {
  const toast = useToast()
  const cur = emp.currentAssignment
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { onDone(await api.post(`/api/employees/${emp.id}/drop`, { reason: reason.trim() })) }
    catch (e) { toast.error('Could not mark as dropped', Object.values(e.fieldErrors || {})[0] || e.message) }
    finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`${emp.fullName} dropped the offer`}
      footer={<>
        <button className="btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="btn-danger" disabled={busy || !reason.trim()} onClick={save} title={!reason.trim() ? 'Give the reason' : undefined}>
          <UserX className="h-4 w-4" />Mark as dropped</button>
      </>}>
      <div className="space-y-4 text-sm">
        <ul className="list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-400">
          <li>Their status becomes <b>Dropped</b>; the profile is kept read-only, like a resigned person's.</li>
          <li>Their start on {cur ? <b>{cur.poNumber} / line {cur.lineNumber}</b> : 'the PO line'} ({fmtDate(emp.hireDate)}) is removed, so nothing is billed for them.</li>
          <li>Their position opens again on <b>Opened Positions</b>, now replacing {emp.fullName}.</li>
        </ul>
        <Field label="Reason" hint="Required">
          <textarea className="input" rows={2} maxLength={500} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why didn't they join?" />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {DROP_REASONS.map((r) => (
            <button key={r} type="button" onClick={() => setReason(r)}
              className={`rounded-full px-2.5 py-1 text-xs ring-1 ${reason === r ? 'bg-indigo-600 text-white ring-indigo-600' : 'text-slate-600 ring-slate-200 hover:bg-slate-100 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800'}`}>{r}</button>
          ))}
        </div>
      </div>
    </Modal>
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
      onDone(messages, !!day, replace === true)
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

/** Days from today as words: "today", "in 12 days", "3 months ago". */
function fromToday(d, today) {
  if (!d || !today) return null
  const days = Math.round((new Date(d) - new Date(today)) / 86400000)
  if (days === 0) return 'today'
  const n = Math.abs(days)
  const amount = n < 45 ? `${n} day${n === 1 ? '' : 's'}` : n < 548 ? `${Math.round(n / 30.4)} months` : `${(n / 365).toFixed(1).replace(/\.0$/, '')} years`
  return days > 0 ? `in ${amount}` : `${amount} ago`
}

/**
 * Every date of the person on one timeline, earliest first: hired, contract end, resignation handed in, last working day.
 * Dates still ahead are drawn hollow. Notice period and recruiter sit under it.
 */
function KeyDates({ emp, upd, today, quick, quickSaved }) {
  const items = [
    { key: 'hire', label: emp.exitType === 'DROPPED' ? 'Was to join' : 'Hired', date: emp.hireDate, u: upd.hireDate, tone: 'bg-emerald-500 ring-emerald-100 dark:ring-emerald-500/20' },
    { key: 'contract', label: 'Contract end', date: emp.contractEndDate, u: upd.contractEndDate, tone: 'bg-indigo-500 ring-indigo-100 dark:ring-indigo-500/20',
      add: !emp.contractEndDate && quick && <QuickAdd emp={emp} field="contractEndDate" label="contract end" type="date" onSaved={quickSaved} />,
      missing: !emp.contractEndDate && 'Not set' },
    (emp.resignedOn || emp.resignationReason) && { key: 'resigned', label: emp.exitType === 'DROPPED' ? 'Dropped the offer' : 'Resignation handed in', date: emp.resignedOn, detail: emp.resignationReason,
      u: [upd.resignedOn, upd.resignationReason].filter(Boolean).sort((a, b) => b.at.localeCompare(a.at))[0], tone: 'bg-amber-500 ring-amber-100 dark:ring-amber-500/20',
      missing: !emp.resignedOn && 'Date not recorded' },
    emp.lastWorkingDay && { key: 'lwd', label: 'Last working day', date: emp.lastWorkingDay, u: upd.lastWorkingDay, tone: 'bg-rose-500 ring-rose-100 dark:ring-rose-500/20' },
  ].filter(Boolean)
  // dated first, in order; then the ones without a date
  const order = { hire: 0, contract: 1, resigned: 2, lwd: 3 }
  items.sort((a, b) => (a.date && b.date ? a.date.localeCompare(b.date) || order[a.key] - order[b.key] : a.date ? -1 : b.date ? 1 : order[a.key] - order[b.key]))
  const notice = /^\d+$/.test(emp.noticePeriod || '') ? `${emp.noticePeriod} days` : emp.noticePeriod
  return (
    <section className="card p-5">
      <h2 className="mb-4 flex items-center gap-2 font-semibold"><CalendarDays className="h-4 w-4 text-indigo-500" />Key dates</h2>
      <ol className="relative ml-1.5 space-y-4 border-l-2 border-slate-100 pl-5 dark:border-slate-800">
        {items.map((it) => {
          const ahead = it.date && today && it.date > today
          return (
            <li key={it.key} className="relative">
              <span className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ${ahead || !it.date ? 'border-2 border-current bg-white text-slate-300 ring-transparent dark:bg-slate-900 dark:text-slate-600' : it.tone}`} aria-hidden />
              <p className="label flex items-center gap-2">{it.label}{it.u && <UpdatedTag u={it.u} className="ml-auto" />}</p>
              {it.add || (
                <p className="text-sm">
                  {it.date ? <><span className="font-semibold">{fmtDate(it.date)}</span> <span className="text-xs text-slate-500">· {fromToday(it.date, today)}</span></> : <span className="text-slate-500">{it.missing}</span>}
                </p>
              )}
              {it.detail && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">Reason: {it.detail}</p>}
            </li>
          )
        })}
      </ol>
      {(emp.noticePeriod || emp.recruiter || quick) && (
        <div className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          {(emp.noticePeriod || quick) && <Info label="Notice period" value={notice} updated={upd.noticePeriod}
            add={!emp.noticePeriod && <QuickAdd emp={emp} field="noticePeriod" label="notice period" placeholder="e.g. 30 (days) or 1 month" onSaved={quickSaved} />} />}
          {(emp.recruiter || quick) && <Info label="Recruiter" value={emp.recruiter} updated={upd.recruiter}
            add={!emp.recruiter && <QuickAdd emp={emp} field="recruiter" label="recruiter" onSaved={quickSaved} />} />}
        </div>
      )}
    </section>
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
  // shown as the resignation date: the date typed in here, else the last working day set from the Resignation panel
  const leavingOn = emp.resignedOn ?? emp.lastWorkingDay ?? ''
  useEffect(() => {
    if (open) {
      setF({ employeeId: emp.employeeId, fullName: emp.fullName, email: emp.email ?? '', phone: emp.phone ?? '', role: emp.role, hireDate: emp.hireDate,
        monthlySalary: emp.monthlySalary ?? '', skills: emp.skills ?? '', experienceYears: emp.experienceYears ?? '',
        shortName: emp.shortName ?? '', team: emp.team ?? '', recruiter: emp.recruiter ?? '', seniority: emp.seniority ?? '', noticePeriod: emp.noticePeriod ?? '',
        positionBudget: emp.positionBudget ?? '', resignationReason: emp.resignationReason ?? '', resignedOn: leavingOn, notes: emp.notes ?? '', contractEndDate: emp.contractEndDate ?? '' })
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
  // the date was there and the field was emptied: they are not leaving after all (back to Hired)
  const withdrawn = !!leavingOn && !f.resignedOn
  const save = async () => {
    try {
      const resignedOn = f.resignedOn === leavingOn ? (emp.resignedOn ?? null) : (f.resignedOn || null)
      await api.put(`/api/employees/${emp.id}`, {
        employeeId: f.employeeId, fullName: f.fullName, email: f.email || null, phone: f.phone || null, role: f.role,
        hireDate: f.hireDate || null, monthlySalary: num(f.monthlySalary), skills: f.skills, experienceYears: num(f.experienceYears),
        extra: {
          shortName: f.shortName, team: f.team, recruiter: f.recruiter, seniority: f.seniority, noticePeriod: f.noticePeriod,
          positionBudget: num(f.positionBudget), resignationReason: f.resignationReason, resignedOn, notes: f.notes, contractEndDate: f.contractEndDate || null,
        },
      })
      if (withdrawn) {
        const res = await api.put(`/api/employees/${emp.id}/withdraw-resignation`)
        toast.success(`${f.employeeId} is back to Hired`, res.messages?.join(' ') || 'Resignation removed.')
      } else toast.success('Profile updated', f.employeeId)
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save', errorText(e)) }
  }
  const err = (k) => (errors[k] ? 'input-error' : '')
  return (
    <Modal open={open} onClose={onClose} title={`Edit ${emp.employeeId}`} width="max-w-3xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save}>Save changes</button></>}>
      {Object.values(can.edit).some((v) => !v) && (
        <p className="mb-3 text-xs text-slate-500">Greyed-out fields need another permission (Administration → the user's role).</p>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <fieldset disabled={!can.edit.nameId} className="contents"><Field label="Employee ID / HR code" required error={errors.employeeId} hint="Locked once billed on an invoice"><input className={`input ${err('employeeId')}`} value={f.employeeId} onChange={set('employeeId')} autoFocus={focusId} onFocus={(e) => focusId && e.target.select()} /></Field></fieldset>
        <fieldset disabled={!can.edit.nameId} className="contents"><Field label="Full name" required error={errors.fullName} className="sm:col-span-2"><input className="input" value={f.fullName} onChange={set('fullName')} /></Field></fieldset>
        <fieldset disabled={!can.edit.nameId} className="contents"><Field label="Short name"><input className="input" value={f.shortName} onChange={set('shortName')} /></Field></fieldset>
        {can.see.contacts && <>
          <fieldset disabled={!can.edit.contacts} className="contents"><Field label="Email" error={errors.email}><input className={`input ${err('email')}`} value={f.email} onChange={set('email')} /></Field></fieldset>
          <fieldset disabled={!can.edit.contacts} className="contents"><Field label="Phone" error={errors.phone}><input className={`input ${err('phone')}`} value={f.phone} onChange={set('phone')} /></Field></fieldset>
        </>}
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Title / role" required error={errors.role}><input className="input" value={f.role} onChange={set('role')} /></Field></fieldset>
        <Field label="Team"><TeamInput value={f.team} disabled={!can.teams} title={can.teams ? undefined : "Setting the team needs the \"Teams\" permission"} onChange={(v) => set('team')({ target: { value: v } })} /></Field>
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Hire date" required={!emp.hireDatePending} error={errors.hireDate} hint={emp.hireDatePending && !f.hireDate ? 'Not known yet: enter it once it is, and they go on the PO line from that day' : undefined}>
          <input type="date" className="input" value={f.hireDate ?? ''} onChange={setHire} /></Field></fieldset>
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Contract end date" hint={endChanged ? 'Updated from the new hire date (one-year terms). Change it if needed.' : endFollows ? 'Follows the hire date when you change it' : 'Set by hand'}>
          <input type="date" className={`input ${endChanged ? 'border-cyan-400 ring-2 ring-cyan-400/20' : ''}`} value={f.contractEndDate} onChange={setEnd} />
        </Field></fieldset>
        {can.see.salary && <fieldset disabled={!can.edit.salary} className="contents"><Field label="Current salary" error={errors.monthlySalary}><input type="number" className="input" value={f.monthlySalary} onChange={set('monthlySalary')} /></Field></fieldset>}
        {can.see.budget && <fieldset disabled={!can.edit.budget} className="contents"><Field label="Position budget" hint="Paid after our margin" error={errors['extra.positionBudget']}><input type="number" className="input" value={f.positionBudget} onChange={set('positionBudget')} /></Field></fieldset>}
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Notice period"><input className="input" value={f.noticePeriod} onChange={set('noticePeriod')} placeholder="e.g. 30" /></Field></fieldset>
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Seniority"><SeniorityInput value={f.seniority} onChange={(v) => set('seniority')({ target: { value: v } })} /></Field></fieldset>
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Recruiter"><input className="input" value={f.recruiter} onChange={set('recruiter')} /></Field></fieldset>
        <fieldset disabled={!can.edit.skills} className="contents"><Field label="Experience (years)"><input type="number" className="input" value={f.experienceYears} onChange={set('experienceYears')} /></Field></fieldset>
        <fieldset disabled={!can.edit.resign} className="contents"><Field label="Resignation date" hint={withdrawn
          ? 'Removed: saving puts them back to Hired as a working employee (back on their PO line)'
          : 'The last working day: Resigned once it has passed (Resigning until then); the contract ends on it. Clear it to undo the resignation.'}>
          <input type="date" className="input" min={f.hireDate || undefined} value={f.resignedOn}
            onChange={(e) => { const d = e.target.value; if (d) { setEndFollows(false); setEndChanged(false) } setF({ ...f, resignedOn: d, contractEndDate: d || f.contractEndDate }) }} />
        </Field></fieldset>
        <fieldset disabled={!can.edit.resign} className="contents"><Field label="Resignation reason" className="sm:col-span-2"><input className="input" value={f.resignationReason} onChange={set('resignationReason')} /></Field></fieldset>
        <fieldset disabled={!can.edit.skills} className="contents"><Field label="Skills" className="sm:col-span-3"><input className="input" value={f.skills} onChange={set('skills')} /></Field></fieldset>
        <fieldset disabled={!can.edit.skills} className="contents"><Field label="Notes" className="sm:col-span-3"><textarea rows={3} className="input" value={f.notes} onChange={set('notes')} /></Field></fieldset>
      </div>
    </Modal>
  )
}

/** Scheduled and applied salary increases (annual increase imports). */
/** Salary changes on the profile: applied and scheduled ones, and (with edit rights) scheduling a change from a month. */
function SalaryChanges({ emp, currency, canSchedule }) {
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

function ScheduleSalaryDialog({ emp, currency, onClose, onDone }) {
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

/** A position filled before the hiring date was known: set it here (they go on the PO line from that day). */
function HireDatePendingBanner({ emp, canSet, onSet }) {
  const toast = useToast()
  const [day, setDay] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const res = await api.put(`/api/employees/${emp.id}/hire-date`, { hireDate: day })
      const a = res.currentAssignment
      toast.success('Hiring date set', `${fmtDate(day)}${a ? ` · on PO ${a.poNumber} line ${a.lineNumber} from ${fmtDate(a.startDate)}` : ''}`)
      onSet()
    } catch (e) { toast.error('Could not set it', Object.values(e.fieldErrors || {})[0] || errorText(e)) } finally { setBusy(false) }
  }
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/70 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
      <Clock className="h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1">The <b>hiring date isn't set</b> yet. {emp.fullName.split(' ')[0]} holds the position, but goes on the PO line (and is billed) only from that date.{emp.systemEmployeeId ? ' Their Employee ID is temporary too.' : ''}</p>
      {canSet && <div className="flex items-end gap-2">
        <input type="date" className="input py-1.5" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Hiring date" />
        <button className="btn-primary whitespace-nowrap" disabled={!day || busy} onClick={save}>Set hiring date</button>
      </div>}
    </div>
  )
}

/** The update the Edit window sends, built from the profile as it is with only the given fields changed. */
function updateBody(emp, changes) {
  const v = (k) => (k in changes ? changes[k] : emp[k])
  return {
    employeeId: emp.employeeId, fullName: emp.fullName, email: v('email') || null, phone: v('phone') || null, role: v('role'),
    hireDate: emp.hireDate, monthlySalary: v('monthlySalary') ?? null, skills: v('skills') ?? '', experienceYears: v('experienceYears') ?? null,
    extra: {
      shortName: emp.shortName ?? '', team: v('team') ?? '', recruiter: v('recruiter') ?? '', seniority: v('seniority') ?? '', noticePeriod: v('noticePeriod') ?? '',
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

/**
 * Seniority right on the profile: a dropdown (Junior, Mid, Senior, Custom…). A level saves as soon as it is picked;
 * "Custom…" opens a box to type your own level, saved with the Save button or Enter.
 */
function SeniorityPicker({ emp, onSaved }) {
  const toast = useToast()
  const current = emp.seniority || ''
  const known = SENIORITY_LEVELS.includes(current)
  const [custom, setCustom] = useState(!!current && !known)
  const [text, setText] = useState(known ? '' : current)
  const [saving, setSaving] = useState(false)
  const save = async (value) => {
    const v = (value || '').trim()
    if (v === current) return
    setSaving(true)
    try {
      const d = await api.put(`/api/employees/${emp.id}`, updateBody(emp, { seniority: v }))
      toast.success(v ? `Seniority set to ${v}` : 'Seniority cleared', emp.employeeId)
      onSaved(d)
    } catch (e) { toast.error('Could not save the seniority', errorText(e)) } finally { setSaving(false) }
  }
  const pick = (e) => {
    const v = e.target.value
    if (v === '__custom__') { setCustom(true); setText(known ? '' : current); return }
    setCustom(false); save(v)
  }
  return (
    <div className="mt-0.5 flex items-center gap-1.5">
      <select className={`input h-8 px-2 py-1 text-sm ${custom ? 'w-32 shrink-0' : 'w-full max-w-[12rem]'}`} disabled={saving} aria-label="Seniority"
        value={custom ? '__custom__' : known ? current : ''} onChange={pick}>
        <option value="">Not set</option>
        {SENIORITY_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
        <option value="__custom__">Custom…</option>
      </select>
      {custom && <>
        <input autoFocus className="input h-8 min-w-0 flex-1 px-2 py-1 text-sm" maxLength={50} placeholder="Type the level, e.g. Lead" value={text} disabled={saving}
          aria-label="Custom seniority" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (text.trim()) save(text) } }} />
        <button type="button" className="btn-primary h-8 shrink-0 px-2.5 py-0 text-xs" disabled={saving || !text.trim() || text.trim() === current} onClick={() => save(text)}>Save</button>
      </>}
    </div>
  )
}

/** The Personal tab: what only people with "Personal documents" may see. */
function PersonalTab({ emp }) {
  return (
    <div className="grid gap-7 lg:grid-cols-3">
      <div className="space-y-7 lg:col-span-2">
        <AttachmentsSection emp={emp} canEdit personal />
      </div>
      <div className="space-y-7">
        <section className="card p-5 text-sm text-slate-600 dark:text-slate-300">
          <h2 className="mb-2 flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><Lock className="h-4 w-4 text-rose-500" />Private to this tab</h2>
          <p>Only people given <b>Personal documents</b> in Users &amp; Roles (and administrators) see this tab. Everyone else sees the Overview only.</p>
          <p className="mt-2">Adding or removing a document is recorded in the history by type and file name; the notes on it are not.</p>
        </section>
      </div>
    </div>
  )
}
