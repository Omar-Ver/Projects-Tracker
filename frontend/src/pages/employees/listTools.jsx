import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Briefcase, ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react'
import MultiSelect from '../../components/MultiSelect'

export const digits = (s) => (s || '').replace(/\D/g, '')

// ---- position filter and sorting, shared by the employee and vacancy tabs
export const byText = (a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true })

export const sameText = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()

/** How each kind of value reads, first way then reversed (the picker offers both; a header click switches). */
export const DIRS = { text: ['A–Z', 'Z–A'], date: ['oldest first', 'newest first'], number: ['low to high', 'high to low'], order: ['in order', 'reversed'], count: ['fewest first', 'most first'] }

/**
 * sorts: [{ key, label, get(row), type }]. The sort is "key" or "key:desc".
 * Empty values always go last; equal ones keep the list's own order.
 */
export function sortRows(rows, sorts, sort) {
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

export function SortPicker({ value, onChange, sorts }) {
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
    </div>
  )
}

/** A column heading that sorts: click for A–Z (or oldest first), again to reverse, a third time for the default order. */
export function SortHeader({ k, sort, onSort, sorts, children, className = '' }) {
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
export function PositionFilter({ rows, value, onChange }) {
  // what is ticked stays listed even when the other filters leave nobody in it (so it can be unticked)
  const options = useMemo(() => uniqueText([...(rows || []).map((r) => r.role), ...value]).map((t) => ({ value: t, label: t })), [rows, value])
  return <MultiSelect options={options} value={value} onChange={onChange} allLabel="All positions" noun="positions" icon={Briefcase} ariaLabel="Position" />
}

/** Text values once each (case and spaces ignored), A–Z. */
export const uniqueText = (list) => {
  const seen = new Map()
  list.forEach((t) => { const x = (t || '').trim(); if (x && !seen.has(x.toLowerCase())) seen.set(x.toLowerCase(), x) })
  return [...seen.values()].sort(byText)
}

/**
 * Each filter lists only what the other filters leave: tick "Vacant" and the projects, teams and positions on offer are
 * those that have a vacant position; pick a project too and they narrow to that project. tests: { name: row => bool }.
 */
export const facetRows = (rows, tests, skip) => (rows || []).filter((r) => Object.entries(tests).every(([k, t]) => k === skip || t(r)))

/** The choices of a single-pick filter, with the picked one kept even when nothing is left in it. */
export const facetOptions = (values, picked, ignore) => uniqueText([...values, picked && picked !== ignore ? picked : null])

export const positionMatches = (role, picked) => !picked.length || picked.some((p) => sameText(p, role))

/** A person's name on the vacancies list, linking to their profile. */
export function PersonLink({ id, name }) {
  if (!id) return <>{name}</>
  return <Link to={`/employees/${id}`} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">{name}</Link>
}
