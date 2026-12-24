import { SeniorityBadge } from '../../components/Seniority'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { lazy } from '../../lib/lazy'
import { useNavigate } from 'react-router-dom'
import { Search, Users, ArrowRightLeft, Plus, AlertCircle } from 'lucide-react'
import MultiSelect from '../../components/MultiSelect'
import { api, errorText, qs } from '../../api'
import { useAuth, useSystem, useToast } from '../../context'
import { fmtDate, money } from '../../format'
import { Empty, Pager, StatusBadge, useDebounced, useKept, usePaged, employeeStatus, TableSkeleton } from '../../components/ui'
import { BulkBar } from '../../components/BulkActions'
import { NO_TEAM, TeamFilter, TeamInput, teamMatches } from '../../components/Teams'
import { HrCode } from '../../components/FieldUpdates'
import { SpecialPriceTag } from '../../components/UnitPrice'
import { PoStateTag } from '../../components/PoTiming'
import { updateBody } from '../../components/employeeUpdate'
import { sortRows, SortPicker, SortHeader, PositionFilter, facetRows, facetOptions, positionMatches } from './listTools'
import { phoneForms } from '../../lib/phone'
import { ClearText, FilterBar, FilterField, FilterGroup, someOf } from './FilterBar'
import { ClientFilter, clientMatches, useClients } from '../../components/Clients'

const EMPLOYEE_TABS = [['WAITING_TO_JOIN', 'Waiting to join'], ['HIRED', 'Hired'], ['RESIGNING', 'Resigning'], ['RESIGNED', 'Resigned'], ['DROPPED', 'Dropped']]
/** Which tab someone is under: dropped offers have their own, ended contracts are with the resigned. */
const tabOf = (e) => (employeeStatus(e) === 'DROPPED' ? 'DROPPED' : e.status)

// ---- "what happened in a month": who joined, was waiting to join at its end, resigned, left or dropped the offer
export const MONTH_EVENTS = [
  ['JOINED', 'Joined', 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300'],
  ['WAITING', 'Waiting to join', 'bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300'],
  ['RESIGNED', 'Resigned', 'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300'],
  ['LEFT', 'Left (last day)', 'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-700/50 dark:text-slate-200'],
  ['DROPPED', 'Dropped the offer', 'bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300'],
]

export const EVENT = Object.fromEntries(MONTH_EVENTS.map(([k, label, cls]) => [k, { label, cls }]))

export function MonthChips({ events }) {
  if (!events?.length) return null
  return (
    <p className="mt-1.5 flex flex-wrap gap-1">
      {events.map((x) => <span key={x.kind} className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${EVENT[x.kind].cls}`}>{EVENT[x.kind].label}{x.date && x.kind !== 'WAITING' ? ` · ${fmtDate(x.date)}` : x.date ? ` · starts ${fmtDate(x.date)}` : ''}</span>)}
    </p>
  )
}

/** Under a person's name: their HR code, then their title with seniority, then their team, each on its own line. */
export // the re-allocate pop-up: downloaded the first time someone is moved
const ReallocateModal = lazy(() => import('../../components/ReallocateModal'))

function EmployeeMeta({ e }) {
  return (
    <div className="mt-1.5 space-y-1 text-xs text-slate-500">
      <div><HrCode code={e.employeeId} temporary={e.systemEmployeeId} /></div>
      {(e.role || e.seniority) && (
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {e.role && <span className="break-words font-medium text-slate-600 dark:text-slate-300">{e.role}</span>}
          <SeniorityBadge value={e.seniority} />
        </p>
      )}
      {e.team && <p className="flex items-center gap-1 break-words"><Users className="h-3 w-3 shrink-0" />{e.team}</p>}
    </div>
  )
}

// The search box can look in one column only; the keys match the backend's EmployeeService.SEARCH_FIELDS
export const SEARCH_FIELDS = [
  { key: '', label: 'All fields' },
  { key: 'hrCode', label: 'HR code' },
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email (personal or work)' },
  { key: 'phone', label: 'Phone' },
  { key: 'role', label: 'Role' },
  { key: 'po', label: 'PO number' },
  { key: 'project', label: 'Project' },
  { key: 'team', label: 'Team' },
]

export function searchValues(e, field) {
  switch (field) {
    case 'hrCode': return [e.employeeId]
    case 'name': return [e.fullName, e.shortName]
    case 'email': return [e.email, e.workEmail]
    case 'phone': return phoneForms(e.phone)
    case 'role': return [e.role]
    case 'po': return [e.currentPoNumber]
    case 'project': return [e.projectName]
    case 'team': return [e.team]
    default: return [e.employeeId, e.fullName, e.email, e.workEmail, e.role, e.currentPoNumber, e.projectName, e.shortName, e.team, ...phoneForms(e.phone)]
  }
}

export const EMPLOYEE_STATUS_ORDER = { WAITING_TO_JOIN: 0, HIRED: 1, RESIGNING: 2, RESIGNED: 3 }

export const EMPLOYEE_SORTS = [
  { key: 'name', label: 'Name', get: (e) => e.fullName, type: 'text' },
  { key: 'role', label: 'Position', get: (e) => e.role?.trim(), type: 'text' },
  { key: 'project', label: 'Project', get: (e) => e.projectName, type: 'text' },
  { key: 'team', label: 'Team', get: (e) => e.team?.trim(), type: 'text' },
  { key: 'price', label: 'Price', get: (e) => (e.billingRate == null ? null : Number(e.billingRate)), type: 'number' },
  { key: 'hired', label: 'Hire date', get: (e) => e.hireDate, type: 'date' },
  { key: 'lwd', label: 'Last working day', get: (e) => e.lastWorkingDay, type: 'date' },
  { key: 'status', label: 'Status', get: (e) => EMPLOYEE_STATUS_ORDER[e.status], type: 'order' },
]

/** Profile details the server reports as still empty (only those the viewer may see), in this order. */
export const MISSING_FIELDS = [
  ['EMPLOYEE_ID', 'Employee ID (temporary)'], ['HIRE_DATE', 'Hiring date'], ['SALARY', 'Current salary'], ['POSITION_BUDGET', 'Position budget'], ['EMAIL', 'Email'],
  ['PHONE', 'Phone'], ['CONTRACT_END', 'Contract end'], ['TEAM', 'Team'],
]

export const MISSING_LABEL = Object.fromEntries(MISSING_FIELDS)

export const MISSING_ORDER = Object.fromEntries(MISSING_FIELDS.map(([k], i) => [k, i]))

/** picked: field keys, or ANY = anything missing; nothing picked = everyone */
export const missingMatches = (e, picked) => !picked.length || (picked.includes('ANY') ? (e.missing || []).length > 0 : (e.missing || []).some((m) => picked.includes(m)))

/** How many of the picked fields (all of them when none / ANY) the person is missing: what "Missing info" sorts by. */
export const missingCount = (e, picked) => {
  const fields = picked.filter((p) => p !== 'ANY')
  return (e.missing || []).filter((m) => !fields.length || fields.includes(m)).length
}

/**
 * How each missing detail is filled from the list: who may, the box shown, and how it is saved. Saved the same way
 * as on the profile (same checks, recorded in its history).
 */
export const MISSING_EDIT = {
  EMPLOYEE_ID: { may: (c) => c.edit.nameId, type: 'text', placeholder: 'Real HR code', field: 'employeeId' },
  HIRE_DATE: { may: (c) => c.edit.hr || c.emp.fill || c.emp.add, type: 'date' },
  SALARY: { may: (c) => c.edit.salary, type: 'number', placeholder: 'Monthly salary', field: 'monthlySalary', numeric: true },
  POSITION_BUDGET: { may: (c) => c.edit.budget, type: 'number', placeholder: 'Monthly budget', field: 'positionBudget', numeric: true },
  EMAIL: { may: (c) => c.edit.contacts, type: 'email', placeholder: 'name@company.com', field: 'email' },
  PHONE: { may: (c) => c.edit.contacts, type: 'tel', placeholder: 'Phone number', field: 'phone' },
  CONTRACT_END: { may: (c) => c.edit.hr, type: 'date', field: 'contractEndDate' },
  TEAM: { may: (c) => c.edit.team, type: 'team', field: 'team' },
}

/**
 * The empty profile details of one person, as small chips (the ones filtered on stand out). While the "missing"
 * filter is used, a chip the user may fill opens a small box right there, so the profile needn't be opened.
 */
export function MissingChips({ e, picked, editable, onSaved }) {
  const { can } = useAuth()
  const toast = useToast()
  const [open, setOpen] = useState(null)        // the key being filled
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const list = [...(e.missing || [])].sort((a, b) => MISSING_ORDER[a] - MISSING_ORDER[b])
  if (!list.length) return <p className="mt-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">Profile complete</p>
  const mayFill = (m) => editable && MISSING_EDIT[m] && MISSING_EDIT[m].may(can)
  const start = (m) => { setOpen(m); setValue(''); setError(null) }
  const close = () => { setOpen(null); setValue(''); setError(null) }
  const save = async (keep = false) => {
    const cfg = MISSING_EDIT[open]
    const raw = String(value).trim()
    if (!keep && !raw) { setError('Enter a value, or press Esc'); return }
    const val = cfg.numeric ? Number(raw) : raw
    if (cfg.numeric && (Number.isNaN(val) || val < 0)) { setError('Enter a positive number'); return }
    setBusy(true); setError(null)
    try {
      if (keep) await api.put(`/api/employees/${e.id}/confirm-employee-id`)
      else if (open === 'HIRE_DATE') await api.put(`/api/employees/${e.id}/hire-date`, { hireDate: raw })
      else if (open === 'WORK_EMAIL') await api.put(`/api/employees/${e.id}/work-email`, { workEmail: raw })
      else {
        // the whole profile goes back with just this field changed, as the profile's own quick add does
        const full = await api.get(`/api/employees/${e.id}`)
        await api.put(`/api/employees/${e.id}`, updateBody(full, { [cfg.field]: val }))
      }
      toast.success(keep ? 'Employee ID kept' : `${MISSING_LABEL[open]} added`, e.fullName)
      close(); onSaved()
    } catch (err) {
      setError((err.fieldErrors && (err.fieldErrors[cfg.field] || Object.values(err.fieldErrors)[0])) || errorText(err))
    } finally { setBusy(false) }
  }
  const cfg = open && MISSING_EDIT[open]
  return (
    // clicks here never open the profile (the row's own click)
    <div className="mt-1.5" onClick={(ev) => ev.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-1" title={`Missing: ${list.map((m) => MISSING_LABEL[m]).join(', ')}`}>
        <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Missing {list.length}:</span>
        {list.map((m) => {
          const cls = `rounded px-1.5 py-0.5 text-[10px] font-medium ${picked.includes(m)
            ? 'bg-amber-500 text-white dark:bg-amber-500/80'
            : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30'}`
          return mayFill(m) ? (
            <button key={m} type="button" onClick={() => (open === m ? close() : start(m))} aria-expanded={open === m}
              title={`Set ${MISSING_LABEL[m].toLowerCase()} here`}
              className={`${cls} inline-flex items-center gap-0.5 transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${open === m ? 'ring-2 ring-indigo-400 dark:ring-cyan-400' : ''}`}>
              <Plus className="h-2.5 w-2.5" />{MISSING_LABEL[m] || m}
            </button>
          ) : <span key={m} className={cls}>{MISSING_LABEL[m] || m}</span>
        })}
      </div>
      {cfg && (
        <div className="mt-2 max-w-sm rounded-lg border border-slate-200 bg-white p-2 shadow-sm dark:border-white/10 dark:bg-[#232428]">
          <p className="mb-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">{MISSING_LABEL[open]}</p>
          <div className="flex flex-wrap items-center gap-1.5"
            onKeyDown={(ev) => { if (ev.key === 'Escape') { ev.preventDefault(); close() } if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') { ev.preventDefault(); save() } }}>
            {cfg.type === 'team'
              ? <TeamInput className="input h-8 min-w-0 basis-full px-2 py-1 text-sm" value={value} onChange={setValue} autoFocus id={`team-names-m-${e.id}`} />
              : <input autoFocus type={cfg.type} className="input h-8 min-w-0 basis-full px-2 py-1 text-sm" value={value} onChange={(ev) => setValue(ev.target.value)}
                  placeholder={cfg.placeholder} min={cfg.numeric ? 0 : undefined} step={cfg.numeric ? 'any' : undefined} aria-label={MISSING_LABEL[open]} />}
            <button type="button" className="btn-primary ml-auto h-7 px-2.5 py-1 text-xs" disabled={busy} onClick={() => save()}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className="btn-secondary h-7 px-2 py-1 text-xs" disabled={busy} onClick={close}>Cancel</button>
          </div>
          {open === 'EMPLOYEE_ID' && (
            <button type="button" disabled={busy} onClick={() => save(true)} className="mt-1.5 text-[11px] font-medium text-indigo-600 hover:underline dark:text-cyan-400">
              Or keep {e.employeeId} as the real ID
            </button>
          )}
          {error && <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">{error}</p>}
        </div>
      )}
    </div>
  )
}

export function EmployeeTable() {
  const { version, refresh, date } = useSystem()
  const { can } = useAuth()
  const navigate = useNavigate()
  // the filters stay as they were when coming back (from a profile, or later in this tab) until changed
  const [q, setQ] = useKept('emp.q', '')
  const [field, setField] = useKept('emp.field', '')
  const [statuses, setStatuses] = useKept('emp.statuses', [])   // one status or several; none = everyone
  const [project, setProject] = useKept('emp.project', '')
  const clientsInfo = useClients()
  const [client, setClient] = useKept('emp.client', '')   // '' all, 'none', or a client id
  const [move, setMove] = useState(null)
  const dq = useDebounced(q, 250)
  const [rows, setRows] = useState(null)

  useEffect(() => {
    // every status at once: the tabs pick here, so each can show its count
    const stop = new AbortController()   // typing on: the earlier search is stopped, so a late answer can't replace a newer one
    api.get('/api/employees' + qs({ q: dq, field }), { signal: stop.signal }).then(setRows).catch(() => setRows([]))
    return () => stop.abort()
  }, [dq, field, version])

  // a month: only people something happened to in it (and which of those things)
  const [month, setMonth] = useKept('emp.month', '')
  const [monthKinds, setMonthKinds] = useKept('emp.monthKinds', [])
  const [monthEvents, setMonthEvents] = useState(null)   // Map id → events
  useEffect(() => {
    if (!month) { setMonthEvents(null); return }
    api.get('/api/employees/month-events' + qs({ month })).then((list) => setMonthEvents(new Map(list.map((x) => [x.id, x.events])))).catch(() => setMonthEvents(new Map()))
  }, [month, version])

  const [team, setTeam] = useKept('emp.team', '')
  const [positions, setPositions] = useKept('emp.positions', [])
  const [sort, setSort] = useKept('emp.sort', '')
  const [missingKept, setMissingPicked] = useKept('emp.missing', [])   // "Missing info" filter: field keys, or ANY
  const missingPicked = useMemo(() => missingKept.filter((k) => k === 'ANY' || MISSING_LABEL[k]), [missingKept])   // a remembered field that no longer counts is dropped
  const [showMissing, setShowMissing] = useKept('emp.showMissing', false)    // show what each person is missing
  const chips = showMissing || missingPicked.length > 0
  // Missing info sorts by how many of the picked fields (all, when none) each person is missing
  const sorts = useMemo(() => [...EMPLOYEE_SORTS, { key: 'missing', label: 'Missing info', get: (e) => missingCount(e, missingPicked), type: 'count' }], [missingPicked])
  // the filters narrow each other: each one lists only what the others leave
  const tests = useMemo(() => ({
    status: (e) => !statuses.length || statuses.includes(tabOf(e)),
    client: (e) => clientMatches(client, clientsInfo.clientOfName(e.projectName)),
    project: (e) => !project || e.projectName === project,
    team: (e) => teamMatches(e.team, team),
    position: (e) => positionMatches(e.role, positions),
    missing: (e) => missingMatches(e, missingPicked),
    month: (e) => !monthEvents || (monthEvents.get(e.id) || []).some((x) => !monthKinds.length || monthKinds.includes(x.kind)),
  }), [statuses, client, clientsInfo, project, team, positions, missingPicked, monthEvents, monthKinds])
  const monthCounts = useMemo(() => {
    if (!monthEvents) return {}
    const left = facetRows(rows, tests, 'month'), c = {}
    left.forEach((e) => (monthEvents.get(e.id) || []).forEach((x) => { c[x.kind] = (c[x.kind] || 0) + 1 }))
    return c
  }, [rows, tests, monthEvents])
  // each tab counts what the other filters leave, so the numbers always add up to what you'd see
  const matching = useMemo(() => facetRows(rows, tests, 'status'), [rows, tests])
  const statusCounts = useMemo(() => matching.reduce((c, e) => { const k = tabOf(e); c[k] = (c[k] || 0) + 1; return c }, {}), [matching])
  const shown = useMemo(() => sortRows(facetRows(rows, tests), sorts, sort), [rows, tests, sort, sorts])
  // pages over what the search and filters found: a new search or filter starts again from page 1
  const paged = usePaged(shown, 'employees', JSON.stringify([dq, statuses, field, client, project, team, positions, missingPicked, month, monthKinds, sort]))
  const listTop = useRef(null)
  const goPage = (p) => { paged.setPage(p); listTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const projects = useMemo(() => facetOptions(facetRows(rows, tests, 'project').map((e) => e.projectName), project), [rows, tests, project])
  const teamRows = useMemo(() => facetRows(rows, tests, 'team'), [rows, tests])
  const teamChoices = useMemo(() => facetOptions(teamRows.map((e) => e.team), team, NO_TEAM), [teamRows, team])
  const positionRows = useMemo(() => facetRows(rows, tests, 'position'), [rows, tests])
  // the Missing info choices, each with how many people (left by the other filters) miss it
  const missingOptions = useMemo(() => {
    const left = facetRows(rows, tests, 'missing')
    const n = (k) => left.filter((e) => (e.missing || []).includes(k)).length
    const any = left.filter((e) => (e.missing || []).length).length
    return [{ value: 'ANY', label: `Anything missing (${any})` }, ...MISSING_FIELDS.filter(([k]) => n(k) > 0 || missingPicked.includes(k)).map(([k, l]) => ({ value: k, label: `${l} (${n(k)})` }))]
  }, [rows, tests, missingPicked])
  const today = date?.systemDate || ''
  // the filters in use, shown as tags under the search
  const active = [
    client && { key: 'client', label: 'Client', value: clientsInfo.byId.get(String(client))?.name || '…', clear: () => { setClient(''); setProject('') } },
    project && { key: 'project', label: 'Project', value: project, clear: () => setProject('') },
    team && { key: 'team', label: 'Team', value: team === NO_TEAM ? 'No team' : team, clear: () => setTeam('') },
    positions.length > 0 && { key: 'positions', label: 'Position', value: someOf(positions), clear: () => setPositions([]) },
    missingPicked.length > 0 && { key: 'missing', label: 'Missing info', value: someOf(missingPicked.map((k) => (k === 'ANY' ? 'anything' : MISSING_LABEL[k]))), clear: () => setMissingPicked([]) },
    month && { key: 'month', label: 'In the month', clear: () => { setMonth(''); setMonthKinds([]) },
      value: [new Date(`${month}-01T00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), someOf(monthKinds.map((k) => EVENT[k].label))].filter(Boolean).join(' · ') },
  ].filter(Boolean)
  const clearFilters = () => { setClient(''); setProject(''); setTeam(''); setPositions([]); setMissingPicked([]); setMonth(''); setMonthKinds([]) }
  const clearAll = () => { setQ(''); setField(''); setStatuses([]); clearFilters() }

  // ---- several search terms at once (commas, or a pasted column): which ones found nobody?
  const terms = useMemo(() => dq.split(/[,;|\t\r\n]+/).map((t) => t.trim()).filter(Boolean), [dq])
  const notFound = useMemo(() => (terms.length < 2 || !rows ? [] : terms.filter((t) => !rows.some((e) =>
    searchValues(e, field).some((v) => v && v.toLowerCase().includes(t.toLowerCase()))))), [terms, rows, field])
  const fieldLabel = SEARCH_FIELDS.find((f) => f.key === field)?.label
  // a pasted column (new lines / tabs) becomes a comma-separated list in the one-line search box
  const onPaste = (ev) => {
    const text = ev.clipboardData.getData('text')
    if (!/[\r\n\t]/.test(text)) return
    ev.preventDefault()
    const list = text.split(/[\r\n\t]+/).map((s) => s.trim()).filter(Boolean).join(', ')
    setQ((cur) => (cur.trim() ? `${cur.trim().replace(/,$/, '')}, ${list}` : list))
  }

  // ---- selection for bulk actions (kept across searches, so several searches can build one selection)
  const [selected, setSelected] = useState(() => new Map())
  const toggle = (e) => setSelected((m) => { const n = new Map(m); if (n.has(e.id)) n.delete(e.id); else n.set(e.id, e); return n })
  const allShown = shown.length > 0 && shown.every((e) => selected.has(e.id))
  const toggleAll = () => setSelected((m) => {
    const n = new Map(m)
    if (allShown) shown.forEach((e) => n.delete(e.id)); else shown.forEach((e) => n.set(e.id, e))
    return n
  })
  // refresh the stored rows after a reload (status, PO may have changed); drop people who no longer exist
  useEffect(() => {
    if (!rows || !selected.size || q) return
    setSelected((m) => { const n = new Map(); m.forEach((v, k) => { const fresh = rows.find((r) => r.id === k); if (fresh) n.set(k, fresh) }); return n })
  }, [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  const box = (e) => (
    <input type="checkbox" className="h-4 w-4 cursor-pointer accent-indigo-600" checked={selected.has(e.id)} aria-label={`Select ${e.fullName}`}
      onClick={(ev) => ev.stopPropagation()} onChange={() => toggle(e)} />
  )

  return (
    <div className="card">
      <FilterBar tabs={EMPLOYEE_TABS.map(([key, label]) => ({ key, label, count: rows ? statusCounts[key] || 0 : undefined }))} total={rows ? matching.length : undefined}
        statuses={statuses} onStatuses={setStatuses} active={active} onClear={clearFilters} searching={!!q} onReset={clearAll}
        sort={<SortPicker value={sort} onChange={setSort} sorts={sorts} />}
        search={(
          <div className="flex overflow-hidden rounded-lg border border-slate-300 bg-white transition focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20 dark:rounded-xl dark:border-transparent dark:bg-[#1e1f22]">
            <select className="input !w-32 shrink-0 !rounded-none !border-0 !bg-transparent !ring-0 text-slate-500 dark:text-slate-400" value={field} onChange={(e) => setField(e.target.value)} aria-label="Search in">
              {SEARCH_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.key ? f.label : 'All fields'}</option>)}
            </select>
            <div className="relative min-w-0 flex-1 border-l border-slate-200 dark:border-white/10">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input !rounded-none !border-0 !bg-transparent !ring-0 pl-9 pr-9" aria-label="Search employees"
                placeholder={field ? `Search by ${fieldLabel}…` : 'Search name, HR code, email, phone, role, PO or project…'}
                value={q} onChange={(e) => setQ(e.target.value)} onPaste={onPaste} title="Several at once: separate them with commas, or paste a column from Excel" />
              <ClearText value={q} onClear={() => setQ('')} />
            </div>
          </div>
        )}>
        <FilterGroup title="Where they work">
          {(clientsInfo.list.length > 1 || client) && <FilterField label="Client"><ClientFilter value={client} onChange={(v) => { setClient(v); setProject('') }} clients={clientsInfo.list} className="w-full" /></FilterField>}
          <FilterField label="Project">
            <select className="input" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
              <option value="">All projects</option>{projects.map((p) => <option key={p}>{p}</option>)}
            </select>
          </FilterField>
          <FilterField label="Team"><TeamFilter value={team} onChange={setTeam} teams={teamChoices} noTeam={team === NO_TEAM || teamRows.some((e) => !e.team?.trim())} className="w-full" /></FilterField>
        </FilterGroup>
        <FilterGroup title="About them">
          <FilterField label="Position"><PositionFilter rows={positionRows} value={positions} onChange={setPositions} /></FilterField>
          <FilterField label="Missing info"><MultiSelect options={missingOptions} value={missingPicked} onChange={setMissingPicked} allLabel="Any or none" noun="missing fields" icon={AlertCircle} ariaLabel="Missing info" /></FilterField>
        </FilterGroup>
        <FilterGroup title="What happened in a month">
          <FilterField label="Month">
            <input type="month" className="input" value={month} max={today ? today.slice(0, 7) : undefined}
              onChange={(e) => { setMonth(e.target.value); setMonthKinds([]) }} aria-label="Month" />
          </FilterField>
          {month ? (
            <FilterField label="Only those who (pick one or several)" wide>
              <div className="flex flex-wrap gap-1.5">
                {MONTH_EVENTS.map(([k, label, cls]) => {
                  const on = monthKinds.includes(k)
                  return (
                    <button key={k} type="button" onClick={() => setMonthKinds((ks) => (on ? ks.filter((x) => x !== k) : [...ks, k]))}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ring-1 ring-inset transition ${on ? cls : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-100 dark:bg-transparent dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-white/5'}`}
                      aria-pressed={on}>{label} {monthCounts[k] || 0}</button>
                  )
                })}
              </div>
            </FilterField>
          ) : <p className="self-end pb-2 text-xs text-slate-500">Who joined, was waiting to join, resigned, left or dropped the offer in it.</p>}
        </FilterGroup>
      </FilterBar>
      <div className="overflow-hidden rounded-b-2xl">
      {rows && (
        <div ref={listTop} className="flex scroll-mt-20 flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
          <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-600 dark:text-slate-300" title="Every person the search and filters found, on all pages">
            <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={allShown} disabled={!shown.length} onChange={toggleAll} />
            Select all {shown.length} found
          </label>
          <span>{shown.length} of {rows.length} people{terms.length > 1 && ` · ${terms.length} search terms`}</span>
          <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-600 dark:text-slate-300">
            <input type="checkbox" className="h-4 w-4 accent-amber-500" checked={chips} disabled={missingPicked.length > 0} onChange={(ev) => setShowMissing(ev.target.checked)} />
            Show what's missing{rows.some((e) => (e.missing || []).length) && ` (${rows.filter((e) => (e.missing || []).length).length} incomplete)`}
          </label>
          {notFound.length > 0 && <span className="text-amber-700 dark:text-amber-300">Not found: {notFound.join(', ')}</span>}
        </div>
      )}
      <BulkBar selected={[...selected.values()]} onClear={() => setSelected(new Map())} onDone={refresh} />
      {/* Desktop: fixed-width columns that wrap, so nothing scrolls sideways */}
      <table className="hidden w-full table-fixed divide-y divide-slate-200 lg:table dark:divide-slate-800">
        <colgroup>
          <col className="w-10" />
          <col className="w-[29%] xl:w-[24%]" />
          <col className="hidden xl:table-column xl:w-[19%]" />
          <col className="w-[19%] xl:w-[14%]" />
          <col className="w-[17%] xl:w-[15%]" />
          <col className="w-[16%] xl:w-[14%]" />
          <col className="w-[19%] xl:w-[14%]" />
        </colgroup>
        <thead><tr>
          <th className="th px-3"><span className="sr-only">Select</span></th>
          <SortHeader k="name" sort={sort} onSort={setSort} sorts={sorts}>Employee</SortHeader>
          <th className="th hidden xl:table-cell">Contact</th>
          <SortHeader k="project" sort={sort} onSort={setSort} sorts={sorts}>PO / project</SortHeader>
          <SortHeader k="price" sort={sort} onSort={setSort} sorts={sorts} className="whitespace-normal text-right">{can.see.unitPrice ? (can.see.budget ? 'Price / budget' : 'Price') : 'Budget'}</SortHeader>
          <SortHeader k="hired" sort={sort} onSort={setSort} sorts={sorts} className="whitespace-normal">Hired / LWD</SortHeader>
          <SortHeader k="status" sort={sort} onSort={setSort} sorts={sorts}>Status</SortHeader>
        </tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {(paged.pageRows || []).map((e) => (
            <tr key={e.id} onClick={() => navigate(`/employees/${e.id}`)} className={`cursor-pointer align-top hover:bg-slate-50 dark:hover:bg-slate-800/40 ${selected.has(e.id) ? 'bg-indigo-50/60 dark:bg-indigo-500/5' : ''}`}>
              <td className="px-3 py-3">{box(e)}</td>
              <td className="px-4 py-3 text-sm">
                <p className="break-words font-semibold leading-snug">{e.fullName}{e.blacklisted && <span className="ml-2 inline-block rounded bg-rose-600 px-1.5 py-px align-middle text-[10px] font-semibold uppercase tracking-wide text-white" title="Blacklisted: can't be added again or re-hired without approval">Blacklisted</span>}</p>
                <EmployeeMeta e={e} />
                {chips && <MissingChips e={e} picked={missingPicked} editable={missingPicked.length > 0} onSaved={refresh} />}
                {monthEvents && <MonthChips events={monthEvents.get(e.id)} />}
              </td>
              <td className="hidden px-4 py-3 text-sm xl:table-cell">
                {can.see.contacts ? <>
                  <p className="truncate" title={e.email || ''}>{e.email || '—'}</p>
                  <p className="truncate text-xs text-slate-500">{e.phone}</p>
                </> : <p className="text-xs text-slate-400">Hidden</p>}
              </td>
              <td className="px-4 py-3 text-sm">
                {e.currentPoNumber ? <><p className="font-medium">{e.currentPoNumber} · L{e.currentLineNumber}</p><p className="break-words text-xs text-slate-500">{e.projectName}</p><PoStateTag state={e.poState} className="mt-1" /></> : e.status === 'RESIGNED' ? <span className="text-slate-400">—</span>
                  : can.emp.move ? <button className="btn-secondary px-2 py-1 text-xs" onClick={(ev) => { ev.stopPropagation(); setMove(e) }} title="Put them on a PO line"><ArrowRightLeft className="h-3.5 w-3.5" />Assign PO</button>
                  : <span className="inline-flex rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30" title="Not on a PO yet: someone allowed to allocate people will assign one">PO required</span>}
              </td>
              <td className="px-4 py-3 text-right text-sm tabular-nums">
                {can.see.unitPrice && <><p>{e.billingRate ? money(e.billingRate, e.currency) : '—'}</p><SpecialPriceTag price={e.billingRate} linePrice={e.linePrice} currency={e.currency} /></>}
                <p className="text-xs text-slate-500">{!can.see.budget ? '' : e.positionBudget != null ? money(e.positionBudget, e.currency) : '—'}</p>
              </td>
              <td className="px-4 py-3 text-sm">
                <p className="whitespace-nowrap">{fmtDate(e.hireDate)}</p>
                {e.status !== 'WAITING_TO_JOIN' && <p className="whitespace-nowrap text-xs text-slate-500">{e.lastWorkingDay ? `LWD ${fmtDate(e.lastWorkingDay)}` : e.status === 'RESIGNING' ? <span className="font-semibold text-amber-600 dark:text-amber-400">LWD missing</span> : '—'}</p>}
              </td>
              <td className="px-3 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={employeeStatus(e)} />
                  {can.emp.move && e.status !== 'RESIGNED' && e.currentPoNumber && (
                    <button className="btn-secondary px-2 py-1 text-xs" onClick={(ev) => { ev.stopPropagation(); setMove(e) }}
                      title={e.currentPoNumber ? 'Re-allocate to another PO from a chosen date' : 'Assign to a PO'} aria-label={`${e.currentPoNumber ? 'Re-allocate' : 'Assign'} ${e.fullName}`}>
                      <ArrowRightLeft className="h-3.5 w-3.5" /><span className="hidden 2xl:inline">{e.currentPoNumber ? 'Re-allocate' : 'Assign'}</span>
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Phones and tablets: one card per person */}
      <ul className="divide-y divide-slate-100 lg:hidden dark:divide-slate-800">
        {(paged.pageRows || []).map((e) => (
          <li key={e.id} onClick={() => navigate(`/employees/${e.id}`)} className="cursor-pointer p-4 hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <div className="flex items-start gap-3">
              <div className="pt-0.5">{box(e)}</div>
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{e.fullName}{e.blacklisted && <span className="ml-2 inline-block rounded bg-rose-600 px-1.5 py-px align-middle text-[10px] font-semibold uppercase tracking-wide text-white">Blacklisted</span>}</p>
                <EmployeeMeta e={e} />
                {chips && <MissingChips e={e} picked={missingPicked} editable={missingPicked.length > 0} onSaved={refresh} />}
                {monthEvents && <MonthChips events={monthEvents.get(e.id)} />}
              </div>
              <StatusBadge status={employeeStatus(e)} />
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
              <div><dt className="text-slate-400">PO</dt><dd className="font-medium">{e.currentPoNumber ? <>{e.currentPoNumber} · L{e.currentLineNumber} <PoStateTag state={e.poState} /></> : e.status === 'RESIGNED' ? '—' : can.emp.move ? <button className="font-semibold text-indigo-600 hover:underline dark:text-cyan-300" onClick={(ev) => { ev.stopPropagation(); setMove(e) }}>Assign PO</button> : <span className="text-amber-700 dark:text-amber-300">PO required</span>}</dd></div>
              <div><dt className="text-slate-400">Project</dt><dd className="break-words">{e.projectName || '—'}</dd></div>
              {can.see.unitPrice && <div><dt className="text-slate-400">Unit price</dt><dd className="tabular-nums">{e.billingRate ? money(e.billingRate, e.currency) : '—'} <SpecialPriceTag price={e.billingRate} linePrice={e.linePrice} currency={e.currency} /></dd></div>}
              <div><dt className="text-slate-400">{e.lastWorkingDay ? 'LWD' : 'Hired'}</dt><dd>{fmtDate(e.lastWorkingDay || e.hireDate)}</dd></div>
            </dl>
            {can.emp.move && e.status !== 'RESIGNED' && (
              <button className="btn-secondary mt-3 px-2.5 py-1.5 text-xs" onClick={(ev) => { ev.stopPropagation(); setMove(e) }}>
                <ArrowRightLeft className="h-3.5 w-3.5" />{e.currentPoNumber ? 'Re-allocate' : 'Assign PO'}
              </button>
            )}
          </li>
        ))}
      </ul>
      {!rows && <TableSkeleton rows={10} cols={6} />}
      {rows && shown.length > 0 && <Pager paged={{ ...paged, setPage: goPage }} noun="people" className="border-t border-slate-200 px-4 py-3 dark:border-slate-800" />}
      {rows && shown.length === 0 && <Empty icon={Users} title="No employees found">Adjust the search, status or filters.</Empty>}
      </div>
      {move && <Suspense fallback={null}><ReallocateModal open onClose={() => setMove(null)} onSaved={refresh}
        emp={move && { id: move.id, employeeId: move.employeeId, fullName: move.fullName, hireDate: move.hireDate, positionBudget: move.positionBudget }}
        current={move?.currentPoNumber ? { poNumber: move.currentPoNumber, projectName: move.projectName, lineNumber: move.currentLineNumber,
          lineItemId: move.currentLineItemId, monthlyRate: move.billingRate, currency: move.currency } : null} /></Suspense>}
    </div>
  )
}
