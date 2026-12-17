import { SeniorityBadge } from '../components/Seniority'
import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Search, Users, UserPlus, Briefcase, Ban, ArrowRightLeft, TrendingUp, Link2, Plus, Pause, Play, ArrowUpDown, ArrowUp, ArrowDown, ChevronDown, Check, AlertCircle } from 'lucide-react'
import MultiSelect from '../components/MultiSelect'
import { api, errorText, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money } from '../format'
import { Empty, PageHeader, Spinner, StatusBadge, Tabs, useDebounced, employeeStatus } from '../components/ui'
import ReallocateModal from '../components/ReallocateModal'
import AnnualIncreaseModal from '../components/AnnualIncrease'
import Renewals from '../components/Renewals'
import { AssignPoModal, PoMissingBadge, PositionModal } from '../components/Positions'
import { BulkBar } from '../components/BulkActions'
import { ExcelExportButton } from '../components/ExcelExport'
import { CancelVacancyModal, HoldVacancyModal, VacancyLinksModal } from '../components/VacancyEdit'
import { NO_TEAM, TeamFilter, TeamInput, teamMatches } from '../components/Teams'
import { HrCode } from '../components/FieldUpdates'
import { SpecialPriceTag } from '../components/UnitPrice'

export default function Employees() {
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'employees'
  const [increaseOpen, setIncreaseOpen] = useState(false)
  // the positions list has its own page now (Talent › Opened Positions); old links still land there
  if (tab === 'vacancies') return <Navigate to="/positions" replace />
  return (
    <div>
      <PageHeader
        eyebrow="Talent"
        title="Employees"
        subtitle="Everyone hired: waiting to join, working, resigning and resigned. Contract renewals, project assignments and workforce status."
        actions={(can.employees || can.admin || can.exportExcel) && (
          <div className="flex flex-col items-stretch gap-2">
            {(can.emp.add || can.emp.fill) && <Link to="/add" className="btn-primary justify-center"><UserPlus className="h-4 w-4" />Add candidate</Link>}
            {/* administrators only */}
            {can.admin && <button className="btn-secondary justify-center" onClick={() => setIncreaseOpen(true)}><TrendingUp className="h-4 w-4" />Annual increase</button>}
            {/* only users given "Excel exports"; starts on the open tab */}
            <ExcelExportButton key={tab} source={tab === 'renewals' ? 'RENEWALS' : 'EMPLOYEES'} />
          </div>
        )}
      />
      {increaseOpen && <AnnualIncreaseModal onClose={() => setIncreaseOpen(false)} />}
      <div className="mb-4">
        <Tabs active={tab} onChange={(t) => setParams({ tab: t })}
          tabs={[{ key: 'employees', label: 'Employees' }, { key: 'renewals', label: 'Upcoming renewals' }]} />
      </div>
      {tab === 'renewals' ? <Renewals /> : <EmployeeTable />}
    </div>
  )
}

// The search box can look in one column only; the keys match the backend's EmployeeService.SEARCH_FIELDS
const SEARCH_FIELDS = [
  { key: '', label: 'All fields' },
  { key: 'hrCode', label: 'HR code' },
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'role', label: 'Role' },
  { key: 'po', label: 'PO number' },
  { key: 'project', label: 'Project' },
  { key: 'team', label: 'Team' },
]
const digits = (s) => (s || '').replace(/\D/g, '')
function searchValues(e, field) {
  switch (field) {
    case 'hrCode': return [e.employeeId]
    case 'name': return [e.fullName, e.shortName]
    case 'email': return [e.email]
    case 'phone': return [e.phone, digits(e.phone)]
    case 'role': return [e.role]
    case 'po': return [e.currentPoNumber]
    case 'project': return [e.projectName]
    case 'team': return [e.team]
    default: return [e.employeeId, e.fullName, e.email, e.role, e.currentPoNumber, e.projectName, e.shortName, e.team, e.phone, digits(e.phone)]
  }
}

// ---- position filter and sorting, shared by the employee and vacancy tabs
const byText = (a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true })
const sameText = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()
/** How each kind of value reads, first way then reversed (the picker offers both; a header click switches). */
const DIRS = { text: ['A–Z', 'Z–A'], date: ['oldest first', 'newest first'], number: ['low to high', 'high to low'], order: ['in order', 'reversed'], count: ['fewest first', 'most first'] }
/**
 * sorts: [{ key, label, get(row), type }]. The sort is "key" or "key:desc".
 * Empty values always go last; equal ones keep the list's own order.
 */
function sortRows(rows, sorts, sort) {
  const [key, d] = (sort || '').split(':')
  const o = sorts.find((x) => x.key === key)
  if (!o) return rows
  const desc = d === 'desc'
  return [...rows].sort((a, b) => {
    const x = o.get(a), y = o.get(b)
    const ex = x == null || x === '', ey = y == null || y === ''
    if (ex || ey) return ex === ey ? 0 : ex ? 1 : -1
    const r = typeof x === 'number' && typeof y === 'number' ? x - y : byText(x, y)
    return desc ? -r : r
  })
}
function SortPicker({ value, onChange, sorts }) {
  return (
    <div className="relative min-w-0">
      <ArrowUpDown className={`pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${value ? 'text-indigo-500 dark:text-cyan-400' : 'text-slate-400'}`} />
      <select className={`input cursor-pointer appearance-none truncate pl-9 pr-9 dark:[color-scheme:dark] ${value ? 'border-indigo-400 font-medium dark:border-cyan-400/50' : ''}`}
        value={value} onChange={(e) => onChange(e.target.value)} aria-label="Sort by">
        <option value="">Default order</option>
        {sorts.map((s) => (
          <optgroup key={s.key} label={s.label}>
            <option value={s.key}>{s.label}: {DIRS[s.type][0]}</option>
            <option value={`${s.key}:desc`}>{s.label}: {DIRS[s.type][1]}</option>
          </optgroup>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    </div>
  )
}
/** A column heading that sorts: click for A–Z (or oldest first), again to reverse, a third time for the default order. */
function SortHeader({ k, sort, onSort, sorts, children, className = '' }) {
  const s = sorts.find((x) => x.key === k)
  const [key, d] = (sort || '').split(':')
  const on = key === k
  const next = !on ? k : d === 'desc' ? '' : `${k}:desc`
  const right = className.includes('text-right')
  return (
    <th className={`th ${className}`} aria-sort={on ? (d === 'desc' ? 'descending' : 'ascending') : undefined}>
      <button type="button" onClick={() => onSort(next)}
        title={!on ? `Sort by ${s.label}: ${DIRS[s.type][0]}` : d === 'desc' ? 'Back to the default order' : `Sort by ${s.label}: ${DIRS[s.type][1]}`}
        className={`group inline-flex items-center gap-1 uppercase hover:text-indigo-700 dark:hover:text-cyan-300 ${right ? 'flex-row-reverse' : ''} ${on ? 'text-indigo-700 dark:text-cyan-300' : ''}`}>
        {children}
        {on ? (d === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-30 group-hover:opacity-70" />}
      </button>
    </th>
  )
}
/** Tick one or several positions (roles); nothing ticked = all. */
function PositionFilter({ rows, value, onChange }) {
  // what is ticked stays listed even when the other filters leave nobody in it (so it can be unticked)
  const options = useMemo(() => uniqueText([...(rows || []).map((r) => r.role), ...value]).map((t) => ({ value: t, label: t })), [rows, value])
  return <MultiSelect options={options} value={value} onChange={onChange} allLabel="All positions" noun="positions" icon={Briefcase} ariaLabel="Position" />
}
/** Text values once each (case and spaces ignored), A–Z. */
const uniqueText = (list) => {
  const seen = new Map()
  list.forEach((t) => { const x = (t || '').trim(); if (x && !seen.has(x.toLowerCase())) seen.set(x.toLowerCase(), x) })
  return [...seen.values()].sort(byText)
}
/**
 * Each filter lists only what the other filters leave: tick "Vacant" and the projects, teams and positions on offer are
 * those that have a vacant position; pick a project too and they narrow to that project. tests: { name: row => bool }.
 */
const facetRows = (rows, tests, skip) => (rows || []).filter((r) => Object.entries(tests).every(([k, t]) => k === skip || t(r)))
/** The choices of a single-pick filter, with the picked one kept even when nothing is left in it. */
const facetOptions = (values, picked, ignore) => uniqueText([...values, picked && picked !== ignore ? picked : null])
const positionMatches = (role, picked) => !picked.length || picked.some((p) => sameText(p, role))

const EMPLOYEE_STATUS_ORDER = { WAITING_TO_JOIN: 0, HIRED: 1, RESIGNING: 2, RESIGNED: 3 }
const EMPLOYEE_SORTS = [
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
const MISSING_FIELDS = [
  ['EMPLOYEE_ID', 'Employee ID (temporary)'], ['HIRE_DATE', 'Hiring date'], ['SALARY', 'Current salary'], ['POSITION_BUDGET', 'Position budget'], ['EMAIL', 'Email'],
  ['PHONE', 'Phone'], ['CONTRACT_END', 'Contract end'], ['TEAM', 'Team'],
]
const MISSING_LABEL = Object.fromEntries(MISSING_FIELDS)
const MISSING_ORDER = Object.fromEntries(MISSING_FIELDS.map(([k], i) => [k, i]))
/** picked: field keys, or ANY = anything missing; nothing picked = everyone */
const missingMatches = (e, picked) => !picked.length || (picked.includes('ANY') ? (e.missing || []).length > 0 : (e.missing || []).some((m) => picked.includes(m)))
/** How many of the picked fields (all of them when none / ANY) the person is missing: what "Missing info" sorts by. */
const missingCount = (e, picked) => {
  const fields = picked.filter((p) => p !== 'ANY')
  return (e.missing || []).filter((m) => !fields.length || fields.includes(m)).length
}

/** The empty profile details of one person, as small chips (the ones filtered on stand out). */
function MissingChips({ e, picked }) {
  const list = [...(e.missing || [])].sort((a, b) => MISSING_ORDER[a] - MISSING_ORDER[b])
  if (!list.length) return <p className="mt-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">Profile complete</p>
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1" title={`Missing: ${list.map((m) => MISSING_LABEL[m]).join(', ')}`}>
      <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Missing {list.length}:</span>
      {list.map((m) => (
        <span key={m} className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${picked.includes(m)
          ? 'bg-amber-500 text-white dark:bg-amber-500/80'
          : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/30'}`}>{MISSING_LABEL[m] || m}</span>
      ))}
    </div>
  )
}
function EmployeeTable() {
  const { version, refresh, date } = useSystem()
  const { can } = useAuth()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [field, setField] = useState('')
  const [status, setStatus] = useState('')
  const [project, setProject] = useState('')
  const [move, setMove] = useState(null)
  const dq = useDebounced(q, 250)
  const [rows, setRows] = useState(null)

  useEffect(() => {
    api.get('/api/employees' + qs({ q: dq, status, field })).then(setRows).catch(() => setRows([]))
  }, [dq, status, field, version])

  const [team, setTeam] = useState('')
  const [positions, setPositions] = useState([])
  const [sort, setSort] = useState('')
  const [missingPicked, setMissingPicked] = useState([])   // "Missing info" filter: field keys, or ANY
  const [showMissing, setShowMissing] = useState(false)    // show what each person is missing
  const chips = showMissing || missingPicked.length > 0
  // Missing info sorts by how many of the picked fields (all, when none) each person is missing
  const sorts = useMemo(() => [...EMPLOYEE_SORTS, { key: 'missing', label: 'Missing info', get: (e) => missingCount(e, missingPicked), type: 'count' }], [missingPicked])
  // the filters narrow each other: each one lists only what the others leave
  const tests = useMemo(() => ({
    project: (e) => !project || e.projectName === project,
    team: (e) => teamMatches(e.team, team),
    position: (e) => positionMatches(e.role, positions),
    missing: (e) => missingMatches(e, missingPicked),
  }), [project, team, positions, missingPicked])
  const shown = useMemo(() => sortRows(facetRows(rows, tests), sorts, sort), [rows, tests, sort, sorts])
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
    <div className="card overflow-hidden">
      <div className="space-y-3 border-b border-slate-200 p-4 dark:border-slate-800">
        <div className="flex gap-2">
          <select className="input w-36 shrink-0" value={field} onChange={(e) => setField(e.target.value)} aria-label="Search in">
            {SEARCH_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.key ? f.label : 'All fields'}</option>)}
          </select>
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" aria-label="Search employees"
              placeholder={field ? `Search by ${fieldLabel}… (several: separate with commas or paste a list)` : 'Search by HR code, name, email, phone, role, PO or project… (several: separate with commas or paste a list)'}
              value={q} onChange={(e) => setQ(e.target.value)} onPaste={onPaste} title="Separate several values with commas, or paste a column from Excel" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          <select className="input" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
            <option value="">All projects</option>{projects.map((p) => <option key={p}>{p}</option>)}
          </select>
          <TeamFilter value={team} onChange={setTeam} teams={teamChoices} noTeam={team === NO_TEAM || teamRows.some((e) => !e.team?.trim())} className="w-full" />
          <PositionFilter rows={positionRows} value={positions} onChange={setPositions} />
          <MultiSelect options={missingOptions} value={missingPicked} onChange={setMissingPicked} allLabel="Missing info: any or none" noun="missing fields" icon={AlertCircle} ariaLabel="Missing info" />
          <SortPicker value={sort} onChange={setSort} sorts={sorts} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['', 'WAITING_TO_JOIN', 'HIRED', 'RESIGNING', 'RESIGNED', 'DROPPED'].map((s) => (
            <button key={s || 'all'} onClick={() => setStatus(s)}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${status === s ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`}>
              {s === 'WAITING_TO_JOIN' ? 'Waiting to join' : s ? s.charAt(0) + s.slice(1).toLowerCase() : 'All'}
            </button>
          ))}
        </div>
      </div>
      {rows && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
          <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-600 dark:text-slate-300">
            <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={allShown} disabled={!shown.length} onChange={toggleAll} />
            Select all {shown.length} shown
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
          <col className="w-[31%] xl:w-[25%]" />
          <col className="hidden xl:table-column xl:w-[19%]" />
          <col className="w-[19%] xl:w-[14%]" />
          <col className="w-[17%] xl:w-[15%]" />
          <col className="w-[16%] xl:w-[14%]" />
          <col className="w-[17%] xl:w-[13%]" />
        </colgroup>
        <thead><tr>
          <th className="th px-3"><span className="sr-only">Select</span></th>
          <SortHeader k="name" sort={sort} onSort={setSort} sorts={sorts}>Employee</SortHeader>
          <th className="th hidden xl:table-cell">Contact</th>
          <SortHeader k="project" sort={sort} onSort={setSort} sorts={sorts}>PO / project</SortHeader>
          <SortHeader k="price" sort={sort} onSort={setSort} sorts={sorts} className="whitespace-normal text-right">Price / budget</SortHeader>
          <SortHeader k="hired" sort={sort} onSort={setSort} sorts={sorts} className="whitespace-normal">Hired / LWD</SortHeader>
          <SortHeader k="status" sort={sort} onSort={setSort} sorts={sorts}>Status</SortHeader>
        </tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {shown.map((e) => (
            <tr key={e.id} onClick={() => navigate(`/employees/${e.id}`)} className={`cursor-pointer align-top hover:bg-slate-50 dark:hover:bg-slate-800/40 ${selected.has(e.id) ? 'bg-indigo-50/60 dark:bg-indigo-500/5' : ''}`}>
              <td className="px-3 py-3">{box(e)}</td>
              <td className="px-4 py-3 text-sm">
                <p className="break-words font-semibold leading-snug">{e.fullName}{e.blacklisted && <span className="ml-2 inline-block rounded bg-rose-600 px-1.5 py-px align-middle text-[10px] font-semibold uppercase tracking-wide text-white" title="Blacklisted: can't be added again or re-hired without approval">Blacklisted</span>}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 break-words text-xs text-slate-500">
                  <HrCode code={e.employeeId} temporary={e.systemEmployeeId} /><span className="inline-flex items-center gap-1.5"><span>{e.role}</span><SeniorityBadge value={e.seniority} /></span>{e.team && <span>· {e.team}</span>}
                </p>
                {chips && <MissingChips e={e} picked={missingPicked} />}
              </td>
              <td className="hidden px-4 py-3 text-sm xl:table-cell">
                {can.see.contacts ? <>
                  <p className="truncate" title={e.email || ''}>{e.email || '—'}</p>
                  <p className="truncate text-xs text-slate-500">{e.phone}</p>
                </> : <p className="text-xs text-slate-400">Hidden</p>}
              </td>
              <td className="px-4 py-3 text-sm">
                {e.currentPoNumber ? <><p className="font-medium">{e.currentPoNumber} · L{e.currentLineNumber}</p><p className="break-words text-xs text-slate-500">{e.projectName}</p></> : e.status === 'RESIGNED' ? <span className="text-slate-400">—</span>
                  : can.emp.move ? <button className="btn-secondary px-2 py-1 text-xs" onClick={(ev) => { ev.stopPropagation(); setMove(e) }} title="Put them on a PO line"><ArrowRightLeft className="h-3.5 w-3.5" />Assign PO</button>
                  : <span className="inline-flex rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30" title="Not on a PO yet: someone allowed to allocate people will assign one">PO required</span>}
              </td>
              <td className="px-4 py-3 text-right text-sm tabular-nums">
                <p>{e.billingRate ? money(e.billingRate, e.currency) : '—'}</p><SpecialPriceTag price={e.billingRate} linePrice={e.linePrice} currency={e.currency} />
                <p className="text-xs text-slate-500">{!can.see.budget ? '' : e.positionBudget != null ? money(e.positionBudget, e.currency) : '—'}</p>
              </td>
              <td className="px-4 py-3 text-sm">
                <p className="whitespace-nowrap">{fmtDate(e.hireDate)}</p>
                {e.status === 'WAITING_TO_JOIN'
                  ? <p className="text-xs font-semibold text-sky-600">joins {fmtDate(e.hireDate)}</p>
                  : <p className="whitespace-nowrap text-xs text-slate-500">{e.lastWorkingDay ? `LWD ${fmtDate(e.lastWorkingDay)}` : e.status === 'RESIGNING' ? <span className="font-semibold text-amber-600 dark:text-amber-400">LWD missing</span> : '—'}</p>}
              </td>
              <td className="px-4 py-3 text-sm">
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
        {shown.map((e) => (
          <li key={e.id} onClick={() => navigate(`/employees/${e.id}`)} className="cursor-pointer p-4 hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <div className="flex items-start gap-3">
              <div className="pt-0.5">{box(e)}</div>
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{e.fullName}{e.blacklisted && <span className="ml-2 inline-block rounded bg-rose-600 px-1.5 py-px align-middle text-[10px] font-semibold uppercase tracking-wide text-white">Blacklisted</span>}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 break-words text-xs text-slate-500"><HrCode code={e.employeeId} temporary={e.systemEmployeeId} /><span className="inline-flex items-center gap-1.5"><span>{e.role}</span><SeniorityBadge value={e.seniority} /></span></p>
                {chips && <MissingChips e={e} picked={missingPicked} />}
              </div>
              <StatusBadge status={employeeStatus(e)} />
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
              <div><dt className="text-slate-400">PO</dt><dd className="font-medium">{e.currentPoNumber ? `${e.currentPoNumber} · L${e.currentLineNumber}` : e.status === 'RESIGNED' ? '—' : can.emp.move ? <button className="font-semibold text-indigo-600 hover:underline dark:text-cyan-300" onClick={(ev) => { ev.stopPropagation(); setMove(e) }}>Assign PO</button> : <span className="text-amber-700 dark:text-amber-300">PO required</span>}</dd></div>
              <div><dt className="text-slate-400">Project</dt><dd className="break-words">{e.projectName || '—'}</dd></div>
              <div><dt className="text-slate-400">Unit price</dt><dd className="tabular-nums">{e.billingRate ? money(e.billingRate, e.currency) : '—'} <SpecialPriceTag price={e.billingRate} linePrice={e.linePrice} currency={e.currency} /></dd></div>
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
      {!rows && <div className="flex justify-center p-10"><Spinner /></div>}
      {rows && shown.length === 0 && <Empty icon={Users} title="No employees found">Adjust the search, project or status filter.</Empty>}
      <ReallocateModal open={!!move} onClose={() => setMove(null)} onSaved={refresh}
        emp={move && { id: move.id, employeeId: move.employeeId, fullName: move.fullName, hireDate: move.hireDate, positionBudget: move.positionBudget }}
        current={move?.currentPoNumber ? { poNumber: move.currentPoNumber, projectName: move.projectName, lineNumber: move.currentLineNumber,
          lineItemId: move.currentLineItemId, monthlyRate: move.billingRate, currency: move.currency } : null} />
    </div>
  )
}

const days = (n) => `${n ?? 0} day${n === 1 ? '' : 's'}`

// An open position is either a new slot (vacant) or a replacement for someone leaving or gone.
// Filled positions aren't listed (the person is under Employees: waiting to join, then hired), except ones still waiting for their PO.
const VACANCY_STATUSES = [['VACANT', 'Vacant', 'bg-sky-500'], ['REPLACEMENT', 'Replacement', 'bg-amber-500'], ['ON_HOLD', 'On hold', 'bg-violet-500'], ['CANCELLED', 'Cancelled', 'bg-slate-400']]
const VACANCY_STATUS_ORDER = { VACANT: 0, REPLACEMENT: 1, ON_HOLD: 2, CANCELLED: 3, FILLED: 4 }
const positionKind = (v) => (v.status === 'OPEN' ? (v.vacatedById || v.vacatedByEmployeeId ? 'REPLACEMENT' : 'VACANT') : v.status)
const VACANCY_SORTS = [
  { key: 'role', label: 'Position', get: (v) => v.role?.trim(), type: 'text' },
  { key: 'project', label: 'Project', get: (v) => v.projectName, type: 'text' },
  { key: 'team', label: 'Team', get: (v) => v.team?.trim(), type: 'text' },
  { key: 'rate', label: 'Rate', get: (v) => (v.monthlyRate == null ? null : Number(v.monthlyRate)), type: 'number' },
  { key: 'opened', label: 'Opened', get: (v) => v.openedOn, type: 'date' },
  { key: 'status', label: 'Status', get: (v) => VACANCY_STATUS_ORDER[positionKind(v)], type: 'order' },
]

export function VacancyTable() {
  const { version, refresh } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  // one status or several; nothing ticked = all of them
  const [statuses, setStatuses] = useState([])
  const [positions, setPositions] = useState([])
  const [sort, setSort] = useState('')
  const [q, setQ] = useState('')
  const [project, setProject] = useState('')
  const [team, setTeam] = useState('')
  const dq = useDebounced(q, 200)
  const [rows, setRows] = useState(null)
  const [assigning, setAssigning] = useState(null)
  const [opening, setOpening] = useState(false)
  // rows ticked for an Excel export (only for users given "Excel exports")
  const [picked, setPicked] = useState(() => new Map())
  const pick = (v) => setPicked((m) => { const n = new Map(m); n.has(v.id) ? n.delete(v.id) : n.set(v.id, v); return n })

  useEffect(() => {
    // every status at once: the status chips filter here, so ticking more never waits for the server
    // filled ones stay only while they still wait for their PO (Assign PO is done here)
    api.get('/api/vacancies').then((r) => setRows(r.filter((v) => v.status !== 'FILLED'))).catch(() => setRows([]))
  }, [version])

  // the filters narrow each other: each one (status chips included) lists only what all the others leave, so ticking
  // "Vacant" offers only projects, teams and positions that have a vacant one, and combining them narrows further.
  // Same search as for employees: role, recruiting notes, PO, line, project, who it replaces or who filled it, #id
  const tests = useMemo(() => {
    const needle = dq.trim().toLowerCase()
    return {
      search: (v) => !needle || [
        v.role, v.team, v.notes, v.poNumber, `l${v.lineNumber}`, v.lineDescription, v.projectName,
        v.vacatedByEmployeeId, v.vacatedByName, v.filledByEmployeeId, v.filledByName, `#${v.id}`, String(v.id),
      ].some((x) => x && String(x).toLowerCase().includes(needle)),
      status: (v) => !statuses.length || statuses.includes(positionKind(v)),
      project: (v) => !project || v.projectName === project,
      team: (v) => teamMatches(v.team, team),
      position: (v) => positionMatches(v.role, positions),
    }
  }, [dq, statuses, project, team, positions])
  // the chips count what the other filters leave, so the numbers always add up to what you'd see
  const matching = useMemo(() => facetRows(rows, tests, 'status'), [rows, tests])
  const counts = useMemo(() => Object.fromEntries(VACANCY_STATUSES.map(([k]) => [k, matching.filter((v) => positionKind(v) === k).length])), [matching])
  const shown = useMemo(() => sortRows(facetRows(rows, tests), VACANCY_SORTS, sort), [rows, tests, sort])
  const projects = useMemo(() => facetOptions(facetRows(rows, tests, 'project').map((v) => v.projectName), project), [rows, tests, project])
  const teamRows = useMemo(() => facetRows(rows, tests, 'team'), [rows, tests])
  const teamChoices = useMemo(() => facetOptions(teamRows.map((v) => v.team), team, NO_TEAM), [teamRows, team])
  const positionRows = useMemo(() => facetRows(rows, tests, 'position'), [rows, tests])
  const toggleStatus = (k) => setStatuses((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))
  const allStatuses = !statuses.length || statuses.length === VACANCY_STATUSES.length

  // the team of a position: set or changed in place
  const [teamEdit, setTeamEdit] = useState(null) // { id, value }
  const saveTeam = async () => {
    try {
      await api.put(`/api/vacancies/${teamEdit.id}/team`, { team: teamEdit.value.trim() || null })
      toast.success('Team saved', `#${teamEdit.id}: ${teamEdit.value.trim() || 'no team'}`)
      setTeamEdit(null); refresh()
    } catch (e) { toast.error('Could not save the team', errorText(e)) }
  }

  // cancelling asks for the reason; "Replacing / filled by" links the vacancy to the people involved
  const [cancelling, setCancelling] = useState(null)
  const [linking, setLinking] = useState(null)
  const canLink = can.vacancyLinks
  // on hold: the slot is kept but it can't be filled; resuming opens it again (the held days are added up)
  const [holding, setHolding] = useState(null)
  const [resuming, setResuming] = useState(null)
  const resume = async (v) => {
    setResuming(v.id)
    try {
      const r = await api.post(`/api/vacancies/${v.id}/resume`)
      toast.success('Vacancy open again', `#${v.id}: ${r.daysOnHold} day${r.daysOnHold === 1 ? '' : 's'} on hold in all`)
      refresh()
    } catch (e) { toast.error('Could not resume', errorText(e)) } finally { setResuming(null) }
  }

  return (
    <div className="card overflow-hidden">
      <div className="space-y-3 border-b border-slate-200 p-4 dark:border-slate-800">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search by role, PO, line, project, notes, or who it replaces…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search vacancies" />
          </div>
          {can.po.positions && <button className="btn-secondary shrink-0" onClick={() => setOpening(true)}><Plus className="h-4 w-4" /><span className="hidden sm:inline">Open position</span></button>}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <select className="input" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
            <option value="">All projects</option>{projects.map((p) => <option key={p}>{p}</option>)}
          </select>
          <TeamFilter value={team} onChange={setTeam} teams={teamChoices} noTeam={team === NO_TEAM || teamRows.some((v) => !v.team?.trim())} className="w-full" />
          <PositionFilter rows={positionRows} value={positions} onChange={setPositions} />
          <SortPicker value={sort} onChange={setSort} sorts={VACANCY_SORTS} />
        </div>
        {/* status: tick one or several; "All" ticks every one */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Status (tick one or several)">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Status</span>
          <button type="button" onClick={() => setStatuses([])} aria-pressed={allStatuses}
            className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 transition ${allStatuses ? 'bg-indigo-600 text-white ring-indigo-600' : 'text-slate-600 ring-slate-200 hover:bg-slate-100 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800'}`}>
            All <span className="tabular-nums opacity-80">{matching.length}</span>
          </button>
          {VACANCY_STATUSES.map(([k, l, dot]) => {
            const on = statuses.includes(k)
            return (
              <button key={k} type="button" onClick={() => toggleStatus(k)} aria-pressed={on}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 transition ${on ? 'bg-indigo-50 text-indigo-800 ring-indigo-300 dark:bg-indigo-500/15 dark:text-indigo-200 dark:ring-indigo-400/40' : 'text-slate-600 ring-slate-200 hover:bg-slate-100 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800'}`}>
                <span className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 dark:border-slate-600'}`}>{on && <Check className="h-3 w-3" />}</span>
                <span className={`h-2 w-2 rounded-full ${dot}`} />{l}<span className="tabular-nums text-slate-500 dark:text-slate-400">{counts[k]}</span>
              </button>
            )
          })}
          {statuses.length > 1 && !allStatuses && <span className="text-xs text-slate-500">· {statuses.length} statuses</span>}
        </div>
      </div>
      {rows && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
          <span>{shown.length} of {rows.length} positions</span>
          {can.exportExcel && shown.length > 0 && (
            <button type="button" className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              onClick={() => setPicked(shown.every((v) => picked.has(v.id)) ? new Map() : new Map(shown.map((v) => [v.id, v])))}>
              {shown.every((v) => picked.has(v.id)) ? 'Unselect all' : 'Select all shown'}
            </button>
          )}
          {picked.size > 0 && <>
            <span className="font-semibold text-indigo-700 dark:text-indigo-300">{picked.size} selected</span>
            <button type="button" className="underline underline-offset-2" onClick={() => setPicked(new Map())}>clear</button>
            <ExcelExportButton key={picked.size} className="btn-secondary px-2 py-1 text-xs" label={`Export ${picked.size} to Excel`} source="VACANCIES"
              selected={[...picked.values()].map((v) => ({ id: v.id, label: v.role }))} />
          </>}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] table-fixed divide-y divide-slate-200 lg:min-w-0 dark:divide-slate-800">
          <colgroup>
            <col className="w-[30%] md:w-[26%]" /><col className="w-[28%] md:w-[24%]" /><col className="w-[20%] md:w-[16%]" /><col className="hidden md:table-column md:w-[18%]" /><col className="w-[22%] md:w-[16%]" />
          </colgroup>
          <thead><tr>
            <SortHeader k="role" sort={sort} onSort={setSort} sorts={VACANCY_SORTS} className="whitespace-normal">Role</SortHeader>
            <SortHeader k="project" sort={sort} onSort={setSort} sorts={VACANCY_SORTS} className="whitespace-normal">PO / project</SortHeader>
            <SortHeader k="rate" sort={sort} onSort={setSort} sorts={VACANCY_SORTS} className="whitespace-normal text-right">Rate / budget</SortHeader>
            <th className="th hidden whitespace-normal md:table-cell">Replacing / filled by</th>
            <SortHeader k="opened" sort={sort} onSort={setSort} sorts={VACANCY_SORTS} className="whitespace-normal">Status / opened</SortHeader>
          </tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {shown.map((v) => (
              <tr key={v.id} className="align-top hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="px-4 py-3 text-sm">
                  <p className="break-words font-semibold">
                    {can.exportExcel && <input type="checkbox" className="mr-2 h-4 w-4 cursor-pointer align-[-2px] accent-indigo-600" checked={picked.has(v.id)}
                      onChange={() => pick(v)} aria-label={`Select vacancy #${v.id}`} />}
                    {v.role} <span className="font-mono text-xs font-normal text-slate-400">#{v.id}</span></p>
                  {teamEdit?.id === v.id ? (
                    <div className="mt-1 flex items-center gap-1">
                      <TeamInput className="input h-7 px-2 py-0.5 text-xs" value={teamEdit.value} autoFocus id={`team-names-${v.id}`}
                        onChange={(val) => setTeamEdit({ id: v.id, value: val })}
                        onKeyDown={(e) => { if (e.key === 'Enter') saveTeam(); if (e.key === 'Escape') setTeamEdit(null) }} />
                      <button className="btn-primary px-2 py-0.5 text-xs" onClick={saveTeam}>Save</button>
                      <button className="btn-secondary px-2 py-0.5 text-xs" onClick={() => setTeamEdit(null)}>Cancel</button>
                    </div>
                  ) : (
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                      {v.team ? <span className="chip">{v.team}</span> : <span className="text-slate-400">No team</span>}
                      {can.teams && <button className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setTeamEdit({ id: v.id, value: v.team || '' })}>
                        {v.team ? 'Change' : 'Set team'}</button>}
                    </p>
                  )}
                  {v.notes && <p className="break-words text-xs text-slate-500">{v.notes}</p>}
                </td>
                <td className="px-4 py-3 text-sm">
                  {v.poMissing
                    ? <><PoMissingBadge /><p className="mt-1 text-xs text-slate-500 [overflow-wrap:anywhere]">{v.projectName}</p></>
                    : <><p className="font-medium">{v.poNumber} · L{v.lineNumber}</p><p className="text-xs text-slate-500 [overflow-wrap:anywhere]">{v.projectName} · {v.lineDescription}</p></>}
                </td>
                <td className="px-4 py-3 text-right text-sm tabular-nums">{v.monthlyRate != null ? money(v.monthlyRate, v.currency) : '—'}{v.positionBudget != null && <p className="text-xs text-slate-500">{money(v.positionBudget, v.currency)}</p>}</td>
                <td className="hidden px-4 py-3 text-sm md:table-cell">
                  {v.vacatedByEmployeeId && <p className="break-words text-xs"><span className="text-slate-400">Replacing</span> <PersonLink id={v.vacatedById} name={v.vacatedByName} /> <span className="font-mono text-slate-400">{v.vacatedByEmployeeId}</span></p>}
                  {v.availableFrom && <p className="text-xs text-slate-500">from {fmtDate(v.availableFrom)}</p>}
                  {v.filledByEmployeeId && <p className="break-words text-xs"><span className="text-slate-400">Filled by</span> <PersonLink id={v.filledById} name={v.filledByName} /> <span className="font-mono text-slate-400">{v.filledByEmployeeId}</span> · {fmtDate(v.filledAt)}</p>}
                  {!v.vacatedByEmployeeId && !v.availableFrom && !v.filledByEmployeeId && <span className="text-slate-400">—</span>}
                </td>
                <td className="px-4 py-3 text-sm">
                  <StatusBadge status={v.status} title={v.status === 'ON_HOLD' && v.heldBy ? `Put on hold by ${v.heldBy}` : undefined} />
                  {/* how long it was open (holds left out) and how long it was on hold */}
                  <p className="mt-1 text-xs tabular-nums text-slate-500" title={v.openedOn ? `Opened on ${fmtDate(v.openedOn)}` : undefined}>
                    Open {days(v.daysOpen)}{(v.daysOnHold > 0 || v.status === 'ON_HOLD') && <> · <span className="text-violet-700 dark:text-violet-300">on hold {days(v.daysOnHold)}</span></>}
                  </p>
                  {v.status === 'ON_HOLD' && (
                    <p className="mt-0.5 break-words text-xs text-slate-600 dark:text-slate-400">
                      <span className="text-slate-400">Since</span> {fmtDate(v.holdSince)}{v.holdReason && <> · {v.holdReason}</>}</p>
                  )}
                  {/* phones hide the "Replacing / filled by" column: show it here */}
                  <div className="mt-1 space-y-0.5 text-xs md:hidden">
                    {v.vacatedByName && <p className="break-words"><span className="text-slate-400">Replacing</span> <PersonLink id={v.vacatedById} name={v.vacatedByName} /></p>}
                    {v.filledByName && <p className="break-words"><span className="text-slate-400">Filled by</span> <PersonLink id={v.filledById} name={v.filledByName} /></p>}
                  </div>
                  {v.status === 'CANCELLED' && v.cancelReason && (
                    <p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-400" title={v.cancelledBy ? `Cancelled by ${v.cancelledBy}` : undefined}>
                      <span className="text-slate-400">Reason:</span> {v.cancelReason}</p>
                  )}
                  {can.po.positions && (v.status === 'OPEN' || v.status === 'ON_HOLD') && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {v.status === 'OPEN'
                        ? <button onClick={() => setHolding(v)} className="btn-secondary px-2 py-1 text-xs" title="Pause recruiting: the slot is kept but it can't be filled"><Pause className="h-3.5 w-3.5" />Hold</button>
                        : <button onClick={() => resume(v)} disabled={resuming === v.id} className="btn-primary px-2 py-1 text-xs" title="Open it again"><Play className="h-3.5 w-3.5" />Resume</button>}
                      {v.status === 'ON_HOLD' && <button onClick={() => setCancelling(v)} className="btn-secondary px-2 py-1 text-xs" title="Cancel this vacancy"><Ban className="h-3.5 w-3.5" />Cancel</button>}
                    </div>
                  )}
                  {can.po.assign && v.status === 'FILLED' && v.poMissing && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button onClick={() => setAssigning(v)} className="btn-primary px-2 py-1 text-xs" title="Hired before the PO arrived: put the position and the person on its PO line"><Link2 className="h-3.5 w-3.5" />Assign PO</button>
                    </div>
                  )}
                  {v.status !== 'CANCELLED' && canLink && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {v.status === 'OPEN' && (v.poMissing
                        ? <>
                          {can.po.assign && <button onClick={() => setAssigning(v)} className="btn-primary px-2 py-1 text-xs" title="Put this position on its PO line"><Link2 className="h-3.5 w-3.5" />Assign PO</button>}
                          {can.hireWithoutPo && can.emp.fill && <Link to={`/add?vacancy=${v.id}`} className="btn-secondary px-2 py-1 text-xs" title="Onboard someone now; put them on a PO line once the PO arrives"><UserPlus className="h-3.5 w-3.5" />Fill without PO</Link>}
                        </>
                        : can.emp.fill && <Link to={`/add?vacancy=${v.id}`} className="btn-primary px-2 py-1 text-xs" title="Onboard someone into this vacancy"><UserPlus className="h-3.5 w-3.5" />Fill</Link>)}
                      <button onClick={() => setLinking(v)} className="btn-secondary px-2 py-1 text-xs" title="Set who this vacancy replaces and who filled it">
                        <Users className="h-3.5 w-3.5" />Replacing / filled by</button>
                      {v.status === 'OPEN' && can.po.positions && <button onClick={() => setCancelling(v)} className="btn-secondary px-2 py-1 text-xs" title="Cancel this vacancy"><Ban className="h-3.5 w-3.5" />Cancel</button>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows && <div className="flex justify-center p-10"><Spinner /></div>}
        {rows && shown.length === 0 && <Empty icon={Briefcase} title={rows.length ? "No matching vacancies" : "No vacancies"}>{rows.length ? "Change the search, project or status filter." : "Vacancies are created when a departing employee needs a replacement, or with Open position."}</Empty>}
      </div>
      <PositionModal open={opening} onClose={() => setOpening(false)} />
      <AssignPoModal vacancy={assigning} onClose={() => setAssigning(null)} />
      {cancelling && <CancelVacancyModal vacancy={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); refresh() }} />}
      {holding && <HoldVacancyModal vacancy={holding} onClose={() => setHolding(null)} onDone={() => { setHolding(null); refresh() }} />}
      {linking && <VacancyLinksModal vacancy={linking} onClose={() => setLinking(null)} onDone={() => { setLinking(null); refresh() }} />}
    </div>
  )
}

/** A person's name on the vacancies list, linking to their profile. */
function PersonLink({ id, name }) {
  if (!id) return <>{name}</>
  return <Link to={`/employees/${id}`} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">{name}</Link>
}
