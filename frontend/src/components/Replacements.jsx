// Who replaced whom, on an employee's profile: the whole chain (who they replaced, who that person replaced, and who
// replaced them), plus recording or removing who they replace. A replacement closes the leaver's vacancy.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, Briefcase, Check, LogIn, Search, Unlink, UserCheck, Users } from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, posId } from '../format'
import { ConfirmDialog, Field, Modal, Spinner, StatusBadge, SectionSkeleton } from './ui'
import { PoLinePicker, usePickData } from './Positions'

export function ReplacementSection({ emp, canEdit, onChanged }) {
  const toast = useToast()
  const [picking, setPicking] = useState(false)
  const [requesting, setRequesting] = useState(null)   // false = closed; {} = pick the leaver; { leaver } = that one
  const [reserved, setReserved] = useState([])
  const [unlinking, setUnlinking] = useState(false)
  const [busy, setBusy] = useState(false)
  // positions requested for this candidate ("Reserve the position") that are still open
  useEffect(() => {
    api.get('/api/vacancies').then((all) => setReserved(all.filter((v) => v.requestedForId === emp.id && (v.status === 'OPEN' || v.status === 'ON_HOLD'))))
      .catch(() => setReserved([]))
  }, [emp.id, emp.replacementChain, emp.currentAssignment?.lineItemId])
  const chain = emp.replacementChain || []
  const at = chain.findIndex((s) => s.self)
  const before = at > 0 ? chain[at - 1] : null      // the person they replaced
  const after = at >= 0 && at < chain.length - 1 ? chain[at + 1] : null   // who replaced them
  // resigning or gone, not replaced, and no replacement vacancy open for them yet
  const { can } = useAuth()
  const [openingVacancy, setOpeningVacancy] = useState(false)
  const needsReplacement = can.emp.resign && emp.status !== 'HIRED' && !after
    && !(emp.vacanciesCreated || []).some((v) => v.status === 'OPEN' || v.status === 'ON_HOLD' || v.status === 'FILLED')
  const unlink = async () => {
    setBusy(true)
    try {
      await api.put(`/api/employees/${emp.id}/replaces`, { leaverId: null })
      toast.success('Replacement removed', `${emp.fullName} is no longer recorded as replacing ${before.fullName}; their vacancy is open again.`)
      setUnlinking(false); onChanged()
    } catch (e) { toast.error('Could not remove it', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><Users className="h-4 w-4 text-indigo-500" />Replacement history</h2>
        <div className="flex flex-wrap gap-2">
          {needsReplacement && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setOpeningVacancy(true)}
            title={`Open a vacant position to replace ${emp.fullName}`}><Briefcase className="h-3.5 w-3.5" />Request replacement</button>}
          {canEdit && <>
            <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setPicking(true)}><UserCheck className="h-3.5 w-3.5" />{before ? 'Change who they replace' : 'Record who they replace'}</button>
            {before && <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setUnlinking(true)}><Unlink className="h-3.5 w-3.5" />Remove</button>}
          </>}
        </div>
      </div>
      {reserved.length > 0 && (
        <ul className="mb-3 space-y-2">
          {reserved.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm dark:border-amber-400/30 dark:bg-amber-500/10">
              <Briefcase className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
              <span className="min-w-0 flex-1">
                <b>Position reserved</b>: {v.role}{v.vacatedByName
                  ? <> replacing {v.vacatedByName} <span className="font-mono text-xs">{v.vacatedByEmployeeId}</span></>
                  : v.notes?.includes(', replacing ') ? <> replacing {v.notes.split(', replacing ')[1].split('. ')[0]}</> : ' (new position)'}
                <span className="block text-xs text-slate-500">{v.poNumber ? `${v.poNumber} line ${v.lineNumber}` : 'no PO yet'} · {v.projectName} · vacancy {posId(v.id)} · {v.status === 'ON_HOLD' ? 'on hold' : 'open'}</span>
              </span>
              {canEdit && <button className="btn-primary px-2.5 py-1.5 text-xs" onClick={() => setRequesting(v.vacatedByEmployeeId
                ? { leaver: { employeePk: null, employeeId: v.vacatedByEmployeeId, fullName: v.vacatedByName, vacancy: v } }
                : { leaver: { vacancy: v } })}>
                <LogIn className="h-3.5 w-3.5" />Place now</button>}
            </li>
          ))}
        </ul>
      )}
      {chain.length === 0 ? (
        <p className="text-sm text-slate-500">Not recorded as replacing anyone, and not replaced by anyone.</p>
      ) : (
        <>
          <dl className="mb-4 grid gap-2 text-sm sm:grid-cols-2">
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/50">
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Replacing</dt>
              <dd>{before ? <PersonLink s={before} /> : <span className="text-slate-500">Nobody</span>}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/50">
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Replaced by</dt>
              <dd>{after ? <PersonLink s={after} /> : <span className="text-slate-500">Nobody yet</span>}</dd>
            </div>
          </dl>
          <ol className="space-y-1">
            {chain.map((s, i) => (
              <li key={s.employeePk}>
                {i > 0 && (
                  <p className="flex items-center gap-1.5 py-1 pl-3 text-xs text-slate-500">
                    <ArrowDown className="h-3.5 w-3.5" />replaced{s.replacedOn ? ` on ${fmtDate(s.replacedOn)}` : ''}{s.vacancyId ? ` · vacancy ${posId(s.vacancyId)}` : ''}
                  </p>
                )}
                <div className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${s.self ? 'bg-indigo-50 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-500/10 dark:ring-indigo-400/30' : 'bg-slate-50 dark:bg-slate-800/40'}`}>
                  {s.self ? <b>{s.fullName}</b> : <Link to={`/employees/${s.employeePk}`} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">{s.fullName}</Link>}
                  <span className="font-mono text-xs text-slate-500">{s.employeeId}</span>
                  <StatusBadge status={s.status} />
                  {s.lastWorkingDay && <span className="text-xs text-slate-500">last day {fmtDate(s.lastWorkingDay)}</span>}
                  {s.self && <span className="ml-auto text-[11px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">this profile</span>}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
      {picking && <ReplacesModal emp={emp} onClose={() => setPicking(false)} onSaved={() => { setPicking(false); onChanged() }} />}
      {openingVacancy && <ReplacementVacancyModal emp={emp} onClose={() => setOpeningVacancy(false)} onSaved={() => { setOpeningVacancy(false); onChanged() }} />}
      {requesting && <PositionModal emp={emp} preset={requesting.leaver} onClose={() => setRequesting(null)} onSaved={() => { setRequesting(null); onChanged() }} />}
      <ConfirmDialog open={unlinking} onClose={() => setUnlinking(false)} onConfirm={unlink} busy={busy} title="Remove the replacement link?" confirmLabel="Remove">
        {before && <p>{emp.fullName} is no longer recorded as replacing <b>{before.fullName}</b>. {before.fullName}'s replacement vacancy opens again, so the position shows as still to fill.</p>}
      </ConfirmDialog>
    </section>
  )
}

function PersonLink({ s }) {
  return <><Link to={`/employees/${s.employeePk}`} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">{s.fullName}</Link> <span className="font-mono text-xs text-slate-500">{s.employeeId}</span></>
}

/** Pick who this person replaces: people on their line, or leaving / gone and not replaced yet. */
function ReplacesModal({ emp, onClose, onSaved }) {
  const toast = useToast()
  const [list, setList] = useState(null)
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState(null)
  const [lwd, setLwd] = useState('')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.get('/api/employees/replacement-candidates' + qs({ lineItemId: emp.currentAssignment?.lineItemId, forEmployee: emp.id }))
      .then(setList).catch(() => setList([]))
  }, [emp.id, emp.currentAssignment?.lineItemId])
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (list || []).filter((c) => !n || [c.fullName, c.employeeId, c.role, c.poNumber, c.projectName].some((v) => v && v.toLowerCase().includes(n)))
  }, [list, q])
  const save = async () => {
    setBusy(true); setErrors({})
    try {
      await api.put(`/api/employees/${emp.id}/replaces`, { leaverId: picked.employeePk, leaverLastWorkingDay: picked.status === 'HIRED' ? lwd || null : null })
      toast.success('Replacement recorded', `${emp.fullName} replaces ${picked.fullName}${picked.openVacancyId ? `; vacancy ${posId(picked.openVacancyId)} is closed` : ''}.`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not record it', errorText(e)) } finally { setBusy(false) }
  }
  const ready = picked && (picked.status !== 'HIRED' || lwd)
  return (
    <Modal open onClose={onClose} title={`Who does ${emp.fullName} replace?`} width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!ready || busy} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}Record replacement</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">People on {emp.fullName}'s line now, and anyone leaving or gone in the last year who hasn't been replaced yet.
          The person's open replacement vacancy is closed (filled by {emp.fullName}), and both profiles show the link.</p>
        {picked ? (
          <div className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 dark:border-indigo-400/30 dark:bg-indigo-500/10">
            <Check className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-300" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{picked.fullName} <span className="font-mono text-xs font-normal">{picked.employeeId}</span></span>
              <span className="block text-xs text-slate-500">{candidateLine(picked)}</span>
            </span>
            <button className="btn-ghost shrink-0 px-2 py-1 text-xs" onClick={() => { setPicked(null); setLwd('') }}>Change</button>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Search name, HR code, role, PO or project…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
            </div>
            {!list ? <SectionSkeleton lines={2} /> : (
              <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                {shown.map((c) => (
                  <li key={c.employeePk}>
                    <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-indigo-50 dark:hover:bg-[#4e5058]/30" onClick={() => setPicked(c)}>
                      <span className="w-20 shrink-0 font-mono text-xs font-semibold">{c.employeeId}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{c.fullName}{c.onThisLine && <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-700 dark:bg-sky-500/20 dark:text-sky-200">same line</span>}</span>
                        <span className="block truncate text-xs text-slate-500">{candidateLine(c)}</span>
                      </span>
                    </button>
                  </li>
                ))}
                {shown.length === 0 && <li className="p-4 text-center text-slate-500">Nobody to replace{q ? ' matches' : ''}.</li>}
              </ul>
            )}
          </>
        )}
        {picked?.status === 'HIRED' && (
          <Field label={`${picked.fullName}'s last working day`} required error={errors.replacedLastWorkingDay} hint="They are still working: this records their resignation, with this person as the replacement.">
            <input type="date" className="input sm:w-56" value={lwd} onChange={(e) => setLwd(e.target.value)} />
          </Field>
        )}
        {errors.leaverId && <p className="text-xs font-medium text-rose-600">{errors.leaverId}</p>}
      </div>
    </Modal>
  )
}

/**
 * "Request replacement" on the profile of someone resigning or gone: confirm opening a vacant position to replace them,
 * on the same PO line and project - or, if the PO or project changed, the new PO, line and project.
 */
function ReplacementVacancyModal({ emp, onClose, onSaved }) {
  const toast = useToast()
  const { projects, pos } = usePickData(true)
  // their last PO line: the current one, or the latest in their history
  const last = emp.currentAssignment
    || [...(emp.poHistory || [])].sort((a, b) => String(b.endDate || b.startDate).localeCompare(String(a.endDate || a.startDate)))[0] || null
  const lastProject = projects.find((p) => p.name === last?.projectName)
  const lastPoActive = !last || pos.length === 0 || pos.some((p) => p.id === last.poId)
  const [changed, setChanged] = useState(!last)
  const [f, setF] = useState({ projectId: '', poId: '', lineItemId: '' })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (pos.length && last && !lastPoActive) setChanged(true) }, [pos.length]) // eslint-disable-line
  useEffect(() => {
    if (changed && !f.projectId && lastProject) setF((s) => ({ ...s, projectId: String(lastProject.id) }))
  }, [changed, lastProject]) // eslint-disable-line
  const from = emp.lastWorkingDay ? addDay(emp.lastWorkingDay) : null
  const confirm = async () => {
    if (changed) {
      const e = {}
      if (!f.projectId) e.projectId = 'Choose the project'
      if (!f.lineItemId) e.lineItemId = 'Choose the new PO and line'
      setErrors(e)
      if (Object.keys(e).length) return
    }
    setBusy(true); setErrors({})
    try {
      const res = await api.post(`/api/employees/${emp.id}/replacement-vacancy`,
        changed ? { projectId: Number(f.projectId), lineItemId: Number(f.lineItemId) } : {})
      toast.success('Replacement vacancy opened', res.messages?.join(' '))
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not open it', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Open a replacement for ${emp.fullName}?`} width="max-w-xl"
      footer={<>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={confirm}>{busy ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}Confirm</button>
      </>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">A vacant position will be opened to replace <b>{emp.fullName}</b> ({emp.role}),
          {from ? ` available from ${fmtDate(from)}` : ' available from today'}. It shows on the Vacancies page and the project's Positions tab, ready to be filled.</p>
        <dl className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-3 dark:border-slate-700">
          <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Project</dt>
            <dd className={changed ? 'text-slate-400 line-through' : 'font-medium'}>{last?.projectName || '—'}</dd></div>
          <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">PO number</dt>
            <dd className={changed ? 'text-slate-400 line-through' : 'font-medium'}>{last?.poNumber || '—'}</dd></div>
          <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Line item</dt>
            <dd className={changed ? 'text-slate-400 line-through' : 'font-medium'}>{last ? `${last.lineNumber} · ${last.lineDescription || ''}` : '—'}</dd></div>
        </dl>
        {last && lastPoActive && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={changed} onChange={(e) => { setChanged(e.target.checked); setErrors({}) }} />
            The PO or project changed: choose the new ones
          </label>
        )}
        {last && !lastPoActive && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">{last.poNumber} is no longer active: choose the new PO and line.</p>}
        {!last && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">{emp.fullName} has no PO line on record: choose the PO and line.</p>}
        {changed && (
          <>
            <Field label="Project" required error={errors.projectId}>
              <select className="input" value={f.projectId} onChange={(e) => setF((s) => ({ ...s, projectId: e.target.value, poId: '', lineItemId: '' }))}>
                <option value="">Choose a project…</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            <PoLinePicker pos={pos} projectId={f.projectId} poId={f.poId} lineId={f.lineItemId} errors={errors}
              onPo={(v) => setF((s) => ({ ...s, poId: v, lineItemId: '' }))} onLine={(id) => setF((s) => ({ ...s, lineItemId: id }))} />
          </>
        )}
        {!changed && errors.lineItemId && <p className="text-xs font-medium text-rose-600">{errors.lineItemId}</p>}
      </div>
    </Modal>
  )
}

const addDay = (iso) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }

/**
 * A replacement position for this candidate: a brand-new one (the old position was closed or never opened), or the exact
 * position of someone who left - PO line, rate, title. "Reserve the position" keeps it open for them; "Place now" also starts them on it.
 */
function PositionModal({ emp, preset, onClose, onSaved }) {
  const toast = useToast()
  const { can } = useAuth()
  const { date } = useSystem()
  const today = date?.systemDate || new Date().toISOString().slice(0, 10)
  // a position already reserved for them, with nobody in the system recorded as leaving it: just place them on it
  const reservedNew = preset?.vacancy && !preset.employeeId ? preset.vacancy : null
  const [tab, setTab] = useState(preset ? 'leaver' : 'new')
  const [list, setList] = useState(null)
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState(null)
  const [start, setStart] = useState(today)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(null)
  // a brand-new position
  const { projects, pos } = usePickData(tab === 'new' && !reservedNew)
  const [f, setF] = useState({ projectId: '', role: emp.role || '', poId: '', lineItemId: '', monthlyRate: '', replacing: '', availableFrom: '', notes: '' })
  // start on the candidate's current project, if they have one
  useEffect(() => {
    const own = projects.find((p) => p.name === emp.currentAssignment?.projectName)
    if (own) setF((s) => (s.projectId ? s : { ...s, projectId: String(own.id) }))
  }, [projects, emp.currentAssignment?.projectName])
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }))
  const pickLine = (id, li) => setF((s) => ({ ...s, lineItemId: id, monthlyRate: li ? String(li.monthlyRate) : s.monthlyRate }))
  useEffect(() => {
    if (tab !== 'leaver' || reservedNew) return
    api.get('/api/employees/replacement-candidates' + qs({ forEmployee: emp.id }))
      .then((all) => {
        const leavers = all.filter((c) => c.status !== 'HIRED')
        setList(leavers)
        if (preset) setPicked(leavers.find((c) => c.employeeId === preset.employeeId) || null)
      })
      .catch(() => setList([]))
  }, [emp.id, preset, tab, reservedNew])
  useEffect(() => {
    if (!picked) return
    const after = picked.lastWorkingDay ? addDay(picked.lastWorkingDay) : today
    setStart(after > today ? after : today)
  }, [picked, today])
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (list || []).filter((c) => !n || [c.fullName, c.employeeId, c.role, c.poNumber, c.projectName].some((v) => v && v.toLowerCase().includes(n)))
  }, [list, q])
  const isNew = tab === 'new' && !reservedNew
  const send = async (mode) => {
    if (isNew) {
      const e = {}
      if (!f.projectId) e.projectId = 'Choose the project'
      if (!f.role.trim()) e.role = 'Job title is required'
      if (f.poId && !f.lineItemId) e.lineItemId = 'Choose the PO line, or set the PO back to "No PO yet"'
      if (mode === 'PLACE' && !f.lineItemId) e.lineItemId = 'Placing them now needs the PO line: pick it, or reserve the position until the PO arrives'
      setErrors(e)
      if (Object.keys(e).length) return
    }
    setBusy(mode); setErrors({})
    const body = reservedNew ? { vacancyId: reservedNew.id }
      : isNew ? { projectId: Number(f.projectId), role: f.role.trim(), lineItemId: f.lineItemId ? Number(f.lineItemId) : null,
          monthlyRate: f.monthlyRate === '' ? null : Number(f.monthlyRate), replacing: f.replacing.trim() || null,
          availableFrom: f.availableFrom || null, notes: f.notes.trim() || null }
      : { leaverId: picked.employeePk }
    try {
      const res = await api.post(`/api/employees/${emp.id}/replacement-position`, { ...body, mode, startDate: mode === 'PLACE' ? start : null })
      toast.success(mode === 'PLACE' ? `${emp.fullName} placed` : 'Position reserved', res.messages?.join(' '))
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error(mode === 'PLACE' ? 'Could not place them' : 'Could not reserve it', errorText(e)) } finally { setBusy(null) }
  }
  const ready = reservedNew || (isNew ? true : !!picked)
  const canReserve = !reservedNew && (isNew || !picked?.openVacancyId || !preset)
  const placeNeedsLine = isNew && !f.lineItemId
  const tabBtn = (key, label) => (
    <button type="button" onClick={() => { setTab(key); setErrors({}) }}
      className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${tab === key ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}>{label}</button>
  )
  return (
    <Modal open onClose={onClose} title={`Replacement position for ${emp.fullName}`} width="max-w-2xl"
      footer={<>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        {canReserve && (
          <button className="btn-secondary" disabled={!ready || !!busy} onClick={() => send('RESERVE')}
            title="Open the position on the Vacancies page, reserved for this candidate; place them later">
            {busy === 'RESERVE' ? <Spinner className="h-4 w-4" /> : <Briefcase className="h-4 w-4" />}Reserve the position</button>
        )}
        {can.emp.move && <button className="btn-primary" disabled={!ready || !start || !!busy || (reservedNew && !reservedNew.poNumber)} onClick={() => send('PLACE')}
          title={placeNeedsLine ? 'Pick the PO line first, or reserve the position until the PO arrives' : 'Start them on the position from the date: on the PO line and billed from then'}>
          {busy === 'PLACE' ? <Spinner className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}Place now</button>}
      </>}>
      <div className="space-y-4 text-sm">
        {reservedNew ? (
          <div className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 dark:border-indigo-400/30 dark:bg-indigo-500/10">
            <Briefcase className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-300" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{reservedNew.role} <span className="font-normal text-slate-500">· vacancy {posId(reservedNew.id)}</span></span>
              <span className="block text-xs text-slate-500">{reservedNew.projectName} · {reservedNew.poNumber ? `${reservedNew.poNumber} line ${reservedNew.lineNumber}` : 'no PO yet: assign one (Projects or Purchase orders) before placing them'}</span>
            </span>
          </div>
        ) : (
          <>
            {!preset && (
              <div className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {tabBtn('new', 'Open a new position')}
                {tabBtn('leaver', 'Someone who left')}
              </div>
            )}
            {isNew ? (
              <>
                <p className="text-slate-600 dark:text-slate-400">For a replacement whose position was closed or never opened: a new vacancy is opened on the project,
                  reserved for {emp.fullName}. It shows on the Vacancies page and the project's Positions tab.</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Project" required error={errors.projectId}>
                    <select className="input" value={f.projectId} onChange={(e) => setF((s) => ({ ...s, projectId: e.target.value, poId: '', lineItemId: '' }))}>
                      <option value="">Choose a project…</option>
                      {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Job title" required error={errors.role}>
                    <input className="input" value={f.role} maxLength={150} onChange={(e) => set('role', e.target.value)} />
                  </Field>
                </div>
                <PoLinePicker pos={pos} projectId={f.projectId} poId={f.poId} lineId={f.lineItemId} allowNone errors={errors}
                  onPo={(v) => setF((s) => ({ ...s, poId: v, lineItemId: '' }))} onLine={pickLine} />
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Replacing" error={errors.replacing} hint="Optional: who left this position">
                    <input className="input" value={f.replacing} maxLength={150} placeholder="e.g. Ahmed Ali" onChange={(e) => set('replacing', e.target.value)} />
                  </Field>
                  <Field label="Monthly rate" error={errors.monthlyRate} hint={f.lineItemId ? 'From the PO line' : 'Optional until the PO arrives'}>
                    <input type="number" min="0" step="0.01" className="input" value={f.monthlyRate} onChange={(e) => set('monthlyRate', e.target.value)} />
                  </Field>
                  <Field label="Needed from" error={errors.availableFrom} hint="Optional">
                    <input type="date" className="input" value={f.availableFrom} onChange={(e) => set('availableFrom', e.target.value)} />
                  </Field>
                </div>
                <Field label="Notes" error={errors.notes} hint="Optional">
                  <textarea className="input" rows={2} maxLength={400} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
                </Field>
              </>
            ) : (
              <>
                <p className="text-slate-600 dark:text-slate-400">People who are leaving or left in the last year and haven't been replaced. Their exact position is used:
                  the same PO line, monthly rate and title. If they already have an open vacancy, that one is used.</p>
                {picked ? (
                  <div className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 dark:border-indigo-400/30 dark:bg-indigo-500/10">
                    <Check className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-300" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{picked.fullName} <span className="font-mono text-xs font-normal">{picked.employeeId}</span></span>
                      <span className="block text-xs text-slate-500">{candidateLine(picked)}</span>
                    </span>
                    {!preset && <button className="btn-ghost shrink-0 px-2 py-1 text-xs" onClick={() => setPicked(null)}>Change</button>}
                  </div>
                ) : !list ? <div className="flex justify-center p-4"><Spinner /></div> : (
                  <>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input className="input pl-9" placeholder="Search name, HR code, role, PO or project…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people who left" />
                    </div>
                    <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                      {shown.map((c) => (
                        <li key={c.employeePk}>
                          <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-indigo-50 dark:hover:bg-[#4e5058]/30" onClick={() => setPicked(c)}>
                            <span className="w-20 shrink-0 font-mono text-xs font-semibold">{c.employeeId}</span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-medium">{c.fullName}</span>
                              <span className="block truncate text-xs text-slate-500">{candidateLine(c)}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                      {shown.length === 0 && <li className="p-4 text-center text-slate-500">Nobody{q ? ' matches' : ' is leaving or left without a replacement'}. Use "Open a new position" instead.</li>}
                    </ul>
                  </>
                )}
              </>
            )}
          </>
        )}
        {can.emp.move && (reservedNew || isNew || picked) && (
          <Field label="Starts on the position (for Place now)" error={errors.startDate}
            hint={isNew ? (f.lineItemId ? 'On the chosen PO line and billed from this day.' : 'Needs a PO line: without one, reserve the position for now.')
              : reservedNew ? 'On its PO line and billed from this day.' : `On ${picked.poNumber} line ${picked.lineNumber} and billed from this day.`}>
            <input type="date" className="input sm:w-56" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
        )}
        {['leaverId', 'vacancyId', 'effectiveDate'].map((k) => errors[k] && <p key={k} className="text-xs font-medium text-rose-600">{errors[k]}</p>)}
        {!isNew && errors.lineItemId && <p className="text-xs font-medium text-rose-600">{errors.lineItemId}</p>}
      </div>
    </Modal>
  )
}

const candidateLine = (c) => [c.role, c.status.charAt(0) + c.status.slice(1).toLowerCase() + (c.lastWorkingDay ? `, last day ${fmtDate(c.lastWorkingDay)}` : ''),
  `${c.poNumber} line ${c.lineNumber}`, c.openVacancyId ? `open vacancy ${posId(c.openVacancyId)}` : 'no open vacancy'].filter(Boolean).join(' · ')
