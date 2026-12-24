import { SeniorityBadge } from '../components/Seniority'
import { updateBody } from '../components/employeeUpdate'
import { Suspense, useEffect, useState } from 'react'
import { lazy } from '../lib/lazy'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Building2, Mail, Phone, Wallet, Briefcase, History, Pencil, ArrowRightLeft, LogOut, UserCheck, HelpCircle, Lock, Trash2, Clock, IdCard, Plus, CalendarX2, UserX, Ban, Undo2 } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money, posId } from '../format'
import { ConfirmDialog, Empty, Field, Modal, StatusBadge, Tabs, employeeStatus, CardSkeleton } from '../components/ui'
import HistoryTimeline from '../components/History'
import { RewardsSection } from '../components/Rewards'
import { CostSplitSection } from '../components/CostSplits'
import { ReplacementSection } from '../components/Replacements'
import { HrCode, ProfileUpdates, byField } from '../components/FieldUpdates'
import { SpecialPriceTag, UnitPriceInfo } from '../components/UnitPrice'
import { UncoveredDaysInfo, WaitingForPoInfo } from '../components/WaitingForPo'
import { PoEndInfo } from '../components/PoEnded'
import { PoStateTag, poStateOf } from '../components/PoTiming'
import { EarlierEmployment, RehireButton } from '../components/Rehire'
import { NotesSection } from '../components/Notes'
import { BlacklistBanner, BlacklistModal } from '../components/Blacklist'
import { RoleTeam } from './employee-profile/RoleTeam'
import { Info, QuickAdd, KeyDates, HireDatePendingBanner } from './employee-profile/fields'
import { SalaryChanges } from './employee-profile/SalaryChanges'
import { EmployeePicture, LinkedinLine } from './employee-profile/PictureLinkedin'
import { ProfileSkeleton } from './employee-profile/ProfileSkeleton'

// pop-ups and the Personal tab: downloaded the first time they are opened, so the profile itself opens lighter
// Files: only some roles see it, so only they download it
const AttachmentsSection = lazy(() => import('../components/Attachments'), 'AttachmentsSection')
const DropModal = lazy(() => import('./employee-profile/LifecycleModals'), 'DropModal')
const ResignModal = lazy(() => import('./employee-profile/LifecycleModals'), 'ResignModal')
const EditModal = lazy(() => import('./employee-profile/EditModal'), 'EditModal')
const PersonalTab = lazy(() => import('./employee-profile/PersonalTab'), 'PersonalTab')
const ReplacementEmailDialog = lazy(() => import('../components/ReplacementEmail'), 'ReplacementEmailDialog')
const ReallocateModal = lazy(() => import('../components/ReallocateModal'))
const PastWorkModal = lazy(() => import('../components/PastWork'))
const EditHistoryEntryModal = lazy(() => import('../components/PastWork'), 'EditHistoryEntryModal')
const CorrectPoModal = lazy(() => import('../components/PastWork'), 'CorrectPoModal')
const RemovePoModal = lazy(() => import('../components/PastWork'), 'RemovePoModal')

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
  const [removingPo, setRemovingPo] = useState(null)   // a PO entry (past or current) made by mistake
  const [correcting, setCorrecting] = useState(false)  // the current PO or line was chosen by mistake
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
  // the small "updated by" tags are a permission of their own (the server sends the list only to those who may see it)
  const upd = can.see.updateTags ? byField(updateList) : {}

  if (error) return <div className="card p-6 text-sm text-rose-600">{error}</div>
  if (!emp) return <ProfileSkeleton />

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
  // the card says what the PO is now: active, over, or none yet
  const poState = resigned ? null : cur ? poStateOf(cur, today) : emp.waitingForPo ? 'WAITING' : null
  const poTitle = poState === 'ENDED' || poState === 'CLOSED' ? 'Last PO' : cur && !poState ? 'Current active PO' : 'Current PO'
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
  // their picture and LinkedIn: whoever may edit their name, contact or HR details
  const canPicture = (can.edit.nameId || can.edit.contacts || can.edit.hr || can.admin) && (!resigned || can.admin)

  return (
    <div>
      <Link to="/employees" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-indigo-600"><ArrowLeft className="h-4 w-4" />Employees</Link>

      {/* Header */}
      <div className="card mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:flex-wrap sm:items-center">
        <EmployeePicture emp={emp} canEdit={canPicture} onChanged={refresh} />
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
            {can.emp.move && !resigned && can.see.activePo &&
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
          <p className="min-w-[14rem] flex-1">Joined on <b>{fmtDate(emp.hireDate)}</b> with a temporary Employee ID (<span className="font-mono">{emp.employeeId}</span>). Replace it with the HR code they were given.</p>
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
            {replacedBy.vacancyId ? <> · vacancy {posId(replacedBy.vacancyId)}</> : null}</span>
        </div>
      )}

      {missingLwd && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/70 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <CalendarX2 className="h-5 w-5 shrink-0" />
          <p className="min-w-[14rem] flex-1"><b>{emp.fullName} has resigned, but the last working day isn't set.</b> Set it in the Resignation panel: until then they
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
      <div className="grid gap-7 lg:grid-cols-3 [&>*]:min-w-0">
        <div className="space-y-7 lg:col-span-2">
          {/* Current PO (a permission of its own) */}
          {can.see.activePo && <section className="card p-5">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <h2 className="flex flex-1 flex-wrap items-center gap-2 font-semibold"><Briefcase className="h-4 w-4 text-indigo-500" />{poTitle}<PoStateTag state={poState} /></h2>
              {/* for a PO given by mistake; a real move is Re-allocate PO */}
              {cur && can.pastWork && can.emp.move && !resigned && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setCorrecting(true)} title="The PO or line was chosen by mistake: put them on the right one"><Pencil className="h-3.5 w-3.5" />Correct PO</button>}
              {cur && can.del.pastWork && can.emp.move && !resigned && <button className="btn-secondary px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-400" onClick={() => setRemovingPo(cur)} title="Given by mistake: take them off it"><Trash2 className="h-3.5 w-3.5" />Delete</button>}
            </div>
            {pendingMove && (
              <p className="mb-4 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Re-allocation planned: stays on <b>{pendingMove.poNumber}</b> ({pendingMove.projectName}) until <b>{fmtDate(pendingMove.endDate)}</b>, then moves to the PO below from <b>{fmtDate(cur.startDate)}</b>.</span>
              </p>
            )}
            {cur ? (
              <div className="space-y-4">
                {!resigned && <PoEndInfo emp={emp} cur={cur} onSaved={refresh} />}
                {/* the short facts side by side (as many columns as fit), the line's description on its own row below */}
                <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-4 gap-y-4">
                  <div className="min-w-0">
                    <p className="label">PO number</p>
                    <p className="text-sm font-semibold tabular-nums">{cur.poNumber}</p>
                    <p className="text-xs text-slate-500">Line {cur.lineNumber}</p>
                  </div>
                  <Info label="Project" value={cur.projectName} />
                  {can.see.unitPrice && <UnitPriceInfo emp={emp} cur={cur} onChanged={refresh} />}
                  <Info label={cur.startDate > (today || '') ? 'Starts on' : 'Assigned since'} value={fmtDate(cur.startDate)} />
                  {(poState === 'ENDED' || poState === 'CONTINUES') && <Info label="PO ended on" value={fmtDate(cur.poEndDate)} />}
                </div>
                {cur.lineDescription && (
                  <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-white/[.04]">
                    <p className="label">Line item {cur.lineNumber}</p>
                    {/* long codes like "SOFTWAREDEVELOPE,INTEGRATIONSENIOR" break after their commas, not mid-word */}
                    <p className="text-sm font-medium [overflow-wrap:anywhere]">{cur.lineDescription.split(/,\s*/).map((part, i, all) => (
                      <span key={i}>{part}{i < all.length - 1 && <>,<wbr /> </>}</span>
                    ))}</p>
                  </div>
                )}
                {emp.waitingForPo?.uncoveredUntil && <UncoveredDaysInfo emp={emp} />}
              </div>
            ) : emp.waitingForPo ? <WaitingForPoInfo emp={emp} onSaved={refresh} /> : (
              <Empty icon={Briefcase} title="No active PO allocation">{dropped ? 'They dropped the offer before joining, so they were taken off the PO line.' : resigned ? 'Allocation closed on the last working day.' : 'Use “Assign to PO” to allocate.'}</Empty>
            )}
          </section>}

          {can.see.files && <Suspense fallback={<CardSkeleton lines={2} />}><AttachmentsSection emp={emp} canEdit={can.files}
            onResumeApply={quick ? async (changes) => { const d = await api.put(`/api/employees/${emp.id}`, updateBody(emp, changes)); setEmp(d); refresh() } : undefined} /></Suspense>}
          {/* ID, passport...: only people given "Personal documents" see this card */}

          <CostSplitSection emp={emp} />

          {can.see.rewards && <RewardsSection emp={emp} />}

          {/* PO history log (a permission of its own) */}
          {can.see.poHistory && <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 p-5 pb-3">
              <h2 className="flex flex-1 items-center gap-2 font-semibold"><History className="h-4 w-4 text-indigo-500" />PO history log</h2>
              {can.pastWork && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setPastOpen(true)} title="Record PO work that wasn't entered at the time"><Plus className="h-3.5 w-3.5" />Add past PO</button>}
            </div>
            {emp.poHistory.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
                  <thead><tr><th className="th">PO</th><th className="th">Line item</th><th className="th">Project</th><th className="th">From</th><th className="th">To</th>{can.see.unitPrice && <th className="th text-right">Rate</th>}<th className="th">Reason</th></tr></thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {emp.poHistory.map((a) => (
                      <tr key={a.id}>
                        <td className="td font-semibold">{a.poNumber}</td><td className="td">{a.lineNumber} · {a.lineDescription}</td>
                        <td className="td">{a.projectName}</td><td className="td">{fmtDate(a.startDate)}</td><td className="td">{fmtDate(a.endDate)}{a.pastPoEnd && <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300" title="Entered for dates after the PO ended: billed while the line has budget">After PO end</span>}</td>
                        {can.see.unitPrice && <td className="td text-right tabular-nums">{money(a.monthlyRate, a.currency)}<SpecialPriceTag price={a.monthlyRate} linePrice={a.linePrice} currency={a.currency} className="ml-1" /></td>}
                        <td className="td">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium dark:bg-slate-800">{a.endReason === 'ADDED_LATER' ? 'Added later' : a.endReason === 'LEFT' ? 'Left' : a.endReason === 'PO_ENDED' ? 'PO ended' : a.endReason || '—'}</span>
                          {can.pastWork && <button className="ml-2 text-xs font-medium text-indigo-600 hover:underline dark:text-cyan-300" onClick={() => setFixing(a)} title="Fix this entry: PO, line, dates or rate">Edit</button>}
                          {can.del.pastWork && <button className="ml-2 text-xs text-rose-600 hover:underline" onClick={() => setRemovingPo(a)} title="Remove this entry (entered by mistake)">Remove</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="px-5 pb-5 text-sm text-slate-500">No previous PO assignments.</p>}
          </section>}

          <EarlierEmployment empId={emp.id} />
          <ReplacementSection emp={emp} canEdit={can.emp.fill} onChanged={refresh} />

          {can.see.changeHistory && <section className="card p-5">
            <h2 className="mb-4 flex items-center gap-2 font-semibold"><History className="h-4 w-4 text-indigo-500" />Change history</h2>
            <HistoryTimeline type="Employee" id={emp.id} compact />
          </section>}

          {emp.vacanciesCreated.length > 0 && (
            <section className="card p-5">
              <h2 className="mb-3 flex items-center gap-2 font-semibold"><UserCheck className="h-4 w-4 text-indigo-500" />Replacement vacancies</h2>
              <ul className="space-y-2 text-sm">
                {emp.vacanciesCreated.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={v.status} /> Vacancy {posId(v.id)} on {v.poNumber} line {v.lineNumber} · available from {v.availableFrom ? fmtDate(v.availableFrom) : 'the day after the last working day (not set yet)'}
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
          {can.see.profileUpdates && <ProfileUpdates list={updateList} />}
          {/* Contact */}
          <section className="card space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Mail className="h-4 w-4 text-indigo-500" />Contact</h2>
            {can.see.contacts ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
              <Info icon={Mail} label="Email (unique)" value={emp.email || '—'} updated={upd.email}
                add={!emp.email && quickFor('contacts') && <QuickAdd emp={emp} field="email" label="email" type="email" onSaved={quickSaved} />} />
              <Info icon={Building2} label="Work e-mail" value={emp.workEmail || '—'} updated={upd.workEmail}
                add={!emp.workEmail && quickFor('contacts') && <QuickAdd emp={emp} field="workEmail" label="work e-mail" type="email" placeholder="name@company.com"
                  request={(v) => api.put(`/api/employees/${emp.id}/work-email`, { workEmail: v })} onSaved={quickSaved} />} />
              <Info icon={Phone} label="Phone (unique)" value={emp.phone || '—'} updated={upd.phone}
                add={!emp.phone && quickFor('contacts') && <QuickAdd emp={emp} field="phone" label="phone" type="tel" onSaved={quickSaved} />} />
            </div> : <Info icon={Lock} label="Email, work e-mail & phone" value="Hidden by your role" />}
            <LinkedinLine emp={emp} canEdit={canPicture} updated={upd.linkedin} onChanged={refresh} />
          </section>

          <RoleTeam emp={emp} upd={upd} mayLevel={quickFor('hr')} mayTeam={quick && can.teams} maySkills={quickFor('skills')} onSaved={quickSaved} />

          {/* Every date in order: hired, contract end / resignation, last working day */}
          <KeyDates emp={emp} upd={upd} today={today} quick={quickFor('hr')} quickSaved={quickSaved} />

          {/* the latest note; earlier ones in a pop-up. Adding needs "Add notes"; the author may change a note for 48 hours */}
          <NotesSection emp={emp} onChanged={refresh} />

          <section className="card space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Wallet className="h-4 w-4 text-indigo-500" />Financials</h2>
            {can.see.unitPrice && <Info label="Unit price (PO)" value={cur ? `${money(rate, cur.currency)} / mo` : '—'} strong />}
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
        <Suspense fallback={<CardSkeleton lines={6} />}><PersonalTab emp={emp} /></Suspense>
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
      <Suspense fallback={null}>
      {askTa && <ReplacementEmailDialog key={`${emp.id}-${emp.lastWorkingDay}-${emp.currentAssignment?.id}`} emp={emp} onClose={() => setAskTa(false)} />}
      {resignOpen && <ResignModal emp={emp} canSetDate={can.emp.resign} onClose={() => setResignOpen(false)} onDone={onResigned} />}
      {blacklistOpen && <BlacklistModal emp={emp} onClose={() => setBlacklistOpen(false)} onDone={() => { setBlacklistOpen(false); refresh() }} />}
      {dropOpen && <DropModal emp={emp} onClose={() => setDropOpen(false)} onDone={(r) => { setDropOpen(false); r.messages.forEach((m, i) => (i === 0 ? toast.success('Marked as dropped', m) : toast.info('Workflow', m))); refresh() }} />}
      {pastOpen && <PastWorkModal employee={emp} onClose={() => setPastOpen(false)} onSaved={() => { setPastOpen(false); refresh() }} />}
      {correcting && cur && <CorrectPoModal employee={emp} cur={cur} onClose={() => setCorrecting(false)} onSaved={() => { setCorrecting(false); refresh() }} />}
      {removingPo && <RemovePoModal employee={emp} entry={removingPo} cur={cur} onClose={() => setRemovingPo(null)} onSaved={() => { setRemovingPo(null); refresh() }} />}
      {fixing && <EditHistoryEntryModal employee={emp} entry={fixing} onClose={() => setFixing(null)} onSaved={() => { setFixing(null); refresh() }} />}
      {editOpen && <EditModal open onClose={() => { setEditOpen(false); setFocusId(false) }} emp={emp} onSaved={refresh} focusId={focusId} />}
      {transferOpen && <ReallocateModal open onClose={() => setTransferOpen(false)} emp={emp} current={cur} onSaved={refresh} />}
      </Suspense>
    </div>
  )
}
