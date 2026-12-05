// Reports: pick a report, a period, a grouping and filters; see the table, chart it, export it, save the setup.
import { useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, ChevronDown, ChevronRight, Download, FileText, Save, Trash2, Table2, LineChart, AlignLeft, Columns3, LayoutList, EyeOff } from 'lucide-react'
import { api, errorText } from '../api'
import { useToast } from '../context'
import { fmtDate, plainAmount } from '../format'
import { Field, PageHeader, Spinner, useDebounced } from '../components/ui'
import ReportChart from '../components/ReportChart'

const ym = (d) => d.toISOString().slice(0, 10)
function presetRange(key, todayIso) {
  const t = new Date(todayIso + 'T00:00:00Z'), y = t.getUTCFullYear(), m = t.getUTCMonth()
  const first = (yy, mm) => ym(new Date(Date.UTC(yy, mm, 1))), last = (yy, mm) => ym(new Date(Date.UTC(yy, mm + 1, 0)))
  switch (key) {
    case 'this-month': return [first(y, m), todayIso]
    case 'last-month': return [first(y, m - 1), last(y, m - 1)]
    case '3m': return [first(y, m - 2), todayIso]
    case '6m': return [first(y, m - 5), todayIso]
    case '12m': return [first(y, m - 11), todayIso]
    case 'ytd': return [first(y, 0), todayIso]
    case 'last-year': return [first(y - 1, 0), last(y - 1, 11)]
    case 'next-3m': return [todayIso, last(y, m + 3)]
    default: return null
  }
}
const PRESETS = [['this-month', 'This month'], ['last-month', 'Last month'], ['3m', 'Last 3 months'], ['6m', 'Last 6 months'],
  ['12m', 'Last 12 months'], ['ytd', 'This year'], ['last-year', 'Last year'], ['next-3m', 'Next 3 months'], ['custom', 'Custom dates']]
const PO_STATUSES = [['', 'Any status'], ['ACTIVE', 'Active'], ['ENDED', 'Ended'], ['CLOSED', 'Closed']]
const STATUSES = {
  employees: [['', 'Any status'], ['WAITING_TO_JOIN', 'Waiting to join'], ['HIRED', 'Hired'], ['RESIGNING', 'Resigning'], ['RESIGNED', 'Resigned']],
  pos: PO_STATUSES,
  projects: PO_STATUSES,
}
const NUMERIC = ['money', 'int', 'num', 'pct']
const LEVEL = { project: 0, po: 1, line: 2, person: 3 }
const PEOPLE = [['current', 'On the line at the period end'], ['period', 'On the line during the period'], ['all', 'Everyone ever on the line']]
/** Custom report: can this column show at this level? (outline: on this row or a parent row; table: on this row, or repeated from a parent) */
const columnFits = (c, level, outline) => !c.levels || (outline
  ? c.levels.some((l) => l <= level)
  : c.levels.includes(level) || (c.inherit && c.levels.some((l) => l < level)))
const IDENTITY = ['project', 'poNumber', 'lineNumber', 'description', 'employeeId', 'employeeName']

function fmtValue(v, type) {
  if (v === null || v === undefined || v === '') return '—'
  if (type === 'money') return plainAmount(v)
  if (type === 'num') return Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 })
  if (type === 'int') return Number(v).toLocaleString()
  if (type === 'pct') return `${Number(v).toFixed(1)}%`
  if (type === 'date') return fmtDate(v)
  return String(v)
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2026-03" -> "Mar 26" for chart axes; anything else unchanged. */
const monthLabel = (v) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(v ?? ''))
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1].slice(2)}` : v
}
const short = (v) => {
  const a = Math.abs(v)
  if (a >= 1e6) return `${(v / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`
  if (a >= 1e3) return `${(v / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`
  return Number(v.toFixed(2)).toLocaleString()
}

/** True on a phone-sized screen (under Tailwind's sm breakpoint), kept in step when the screen turns. */
function usePhone() {
  const query = '(max-width: 639px)'
  const [phone, setPhone] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const on = () => setPhone(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return phone
}

export default function Reports() {
  const toast = useToast()
  const [opts, setOpts] = useState(null)
  const [def, setDef] = useState(null)        // the report definition
  const [preset, setPreset] = useState('12m')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState([])
  const [showBuilder, setShowBuilder] = useState(false)
  const [saveName, setSaveName] = useState('')
  const resultRef = useRef(null)
  /** phones and tablets: fold the settings away and go to the report they just shaped */
  const seeReport = () => {
    setShowBuilder(false)
    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  const loadSaved = () => api.get('/api/saved-filters?scope=reports').then(setSaved).catch(() => {})
  useEffect(() => {
    api.get('/api/reports/options').then((o) => {
      setOpts(o)
      const [from, to] = presetRange('12m', o.today)
      const first = o.datasets[0]
      setDef({ dataset: first.key, groupBy: first.key === 'projects' ? 'line' : first.groupBys[0]?.key || '', filter: first.filters[0]?.key || '',
        projectId: '', status: '', from, to, columns: first.defaultColumns, layout: 'outline', people: 'current' })
    }).catch((e) => setError(errorText(e)))
    loadSaved()
  }, []) // eslint-disable-line

  const ds = opts?.datasets.find((d) => d.key === def?.dataset)
  const set = (patch) => setDef((d) => ({ ...d, ...patch }))
  const pickDataset = (key) => {
    const d = opts.datasets.find((x) => x.key === key)
    set({ dataset: key, groupBy: key === 'projects' ? 'line' : d.groupBys[0]?.key || '', filter: d.filters[0]?.key || '', status: '',
      columns: d.defaultColumns, layout: 'outline', people: 'current' })
  }
  const pickPreset = (key) => {
    setPreset(key)
    const r = presetRange(key, opts.today)
    if (r) set({ from: r[0], to: r[1] })
  }

  // run whenever the definition settles
  const custom = def?.dataset === 'projects'
  const body = useMemo(() => def && ({ ...def, projectId: def.projectId ? Number(def.projectId) : null, groupBy: def.groupBy || null,
    filter: def.filter || null, status: def.status || null, columns: def.columns?.length ? def.columns : null,
    layout: def.dataset === 'projects' ? def.layout || 'outline' : null, people: def.dataset === 'projects' ? def.people || 'current' : null }), [def])
  const debounced = useDebounced(body, 300)
  useEffect(() => {
    if (!debounced) return
    let cancel = false
    setLoading(true); setError(null)
    api.post('/api/reports/run', debounced).then((r) => !cancel && setResult(r))
      .catch((e) => !cancel && setError(errorText(e))).finally(() => !cancel && setLoading(false))
    return () => { cancel = true }
  }, [debounced])

  const [exporting, setExporting] = useState('')
  const exportAs = async (format) => {
    setExporting(format)
    try { await api.download(`/api/reports/export?format=${format}`, body) } catch (e) { toast.error('Could not export', errorText(e)) } finally { setExporting('') }
  }
  const saveSetup = async () => {
    if (!saveName.trim()) { toast.error('Name the report setup first'); return }
    try {
      await api.post('/api/saved-filters?scope=reports', { name: saveName.trim(), filters: JSON.stringify({ ...def, preset }) })
      toast.success('Report saved', `${saveName.trim()}: pick it from "Saved reports" any time.`)
      setSaveName(''); loadSaved()
    } catch (e) { toast.error('Could not save', errorText(e)) }
  }
  const loadSetup = (id) => {
    const s = saved.find((x) => String(x.id) === id)
    if (!s) return
    try {
      const d = JSON.parse(s.filters)
      const p = d.preset && d.preset !== 'custom' ? presetRange(d.preset, opts.today) : null   // "last 3 months" stays relative to today
      setPreset(d.preset || 'custom')
      setDef({ ...d, ...(p ? { from: p[0], to: p[1] } : {}) })
    } catch { toast.error('That saved report could not be read') }
  }
  const removeSetup = async (id) => {
    try { await api.del(`/api/saved-filters/${id}`); loadSaved() } catch (e) { toast.error('Could not delete', errorText(e)) }
  }

  if (error && !opts) return <div className="card p-6 text-sm text-rose-600">{error}</div>
  if (!opts || !def) return <div className="flex justify-center p-16"><Spinner /></div>

  return (
    <div>
      <PageHeader eyebrow="Analysis" title="Reports" subtitle="Build a report, chart it and export it to Excel or PDF. Save the setups you use often." />
      {/* grid-cols-1 = minmax(0, 1fr): nothing inside (a long saved-report name, a wide table) can make the page wider than a phone */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[22rem_minmax(0,1fr)]">
        {/* ---------------- builder */}
        <aside className="card h-fit min-w-0 p-4">
          {/* phones and tablets: the settings fold away so the report is what you see first */}
          <button className="flex w-full items-center justify-between gap-2 text-left xl:hidden" onClick={() => setShowBuilder((s) => !s)} aria-expanded={showBuilder}>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">Report settings</span>
              <span className="block truncate text-xs text-slate-500">{ds?.label} · {PRESETS.find(([k]) => k === preset)?.[1]}{custom ? ` · ${ds?.groupBys.find((g) => g.key === def.groupBy)?.label}` : ''}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-cyan-300">{showBuilder ? 'Close' : 'Change'}<ChevronDown className={`h-4 w-4 transition ${showBuilder ? 'rotate-180' : ''}`} /></span>
          </button>
          <div className={`space-y-4 ${showBuilder ? 'mt-4 border-t border-slate-100 pt-4 dark:border-slate-800' : 'hidden'} xl:mt-0 xl:block xl:border-0 xl:pt-0`}>
          <Field label="Report">
            <select className="input" value={def.dataset} onChange={(e) => pickDataset(e.target.value)}>
              {opts.datasets.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
            </select>
          </Field>
          <p className="-mt-2 text-xs text-slate-500">{ds?.description}</p>
          <Field label="Period">
            <select className="input" value={preset} onChange={(e) => pickPreset(e.target.value)}>
              {PRESETS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="From"><input type="date" className="input" value={def.from} onChange={(e) => { setPreset('custom'); set({ from: e.target.value }) }} /></Field>
            <Field label="To"><input type="date" className="input" value={def.to} onChange={(e) => { setPreset('custom'); set({ to: e.target.value }) }} /></Field>
          </div>
          {ds?.groupBys.length > 0 && (
            <Field label={custom ? 'Show down to' : 'Group by'}>
              <select className="input" value={def.groupBy} onChange={(e) => set({ groupBy: e.target.value })}>
                {ds.groupBys.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
              </select>
            </Field>
          )}
          {custom && (
            <>
              <div>
                <p className="label">Layout</p>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
                  {[['outline', 'Organized', 'Each project, then its POs, lines and people, with sub-totals'], ['table', 'Flat table', 'One row each, details repeated: best for filtering in Excel']].map(([k, l, tip]) => (
                    <button key={k} title={tip} onClick={() => set({ layout: k })}
                      className={`rounded-md px-2 py-1.5 font-semibold ${def.layout === k ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}>{l}</button>
                  ))}
                </div>
              </div>
              {def.groupBy === 'person' && (
                <Field label="People to list">
                  <select className="input" value={def.people} onChange={(e) => set({ people: e.target.value })}>
                    {PEOPLE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </Field>
              )}
            </>
          )}
          {ds?.filters.length > 0 && (
            <Field label={custom ? 'Which POs' : 'Who / which'}>
              <select className="input" value={def.filter} onChange={(e) => set({ filter: e.target.value })}>
                {ds.filters.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
              </select>
            </Field>
          )}
          <Field label="Project">
            <select className="input" value={def.projectId} onChange={(e) => set({ projectId: e.target.value })}>
              <option value="">All projects</option>
              {opts.projects.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </Field>
          {STATUSES[def.dataset] && (
            <Field label={custom ? 'PO status' : 'Status'}>
              <select className="input" value={def.status} onChange={(e) => set({ status: e.target.value })}>
                {STATUSES[def.dataset].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
          )}
          {def.dataset === 'employees' && (
            <div>
              <p className="label">Columns</p>
              <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                {ds.columns.map((c) => (
                  <label key={c.key} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={def.columns.includes(c.key)}
                      onChange={() => set({ columns: def.columns.includes(c.key) ? def.columns.filter((k) => k !== c.key) : [...def.columns, c.key] })} />
                    {c.label}
                  </label>
                ))}
              </div>
            </div>
          )}
          {custom && <CustomColumns ds={ds} def={def} set={set} />}
          <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <p className="label">Saved reports</p>
            {saved.length > 0 ? (
              <ul className="space-y-1">
                {saved.map((s) => (
                  <li key={s.id} className="flex items-center gap-1">
                    <button className="flex-1 truncate rounded-md px-2 py-1 text-left text-sm font-medium text-indigo-700 hover:bg-indigo-50 dark:text-cyan-300 dark:hover:bg-white/5" onClick={() => loadSetup(String(s.id))}>{s.name}</button>
                    <button className="rounded-md p-1 text-slate-400 hover:text-rose-600" onClick={() => removeSetup(s.id)} aria-label={`Delete saved report ${s.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-slate-500">None yet. Name this setup to reuse it; "Last 3 months" style periods stay relative to the day you open it.</p>}
            <div className="flex gap-2">
              <input className="input min-w-0" maxLength={80} placeholder="Name this report…" value={saveName} onChange={(e) => setSaveName(e.target.value)} />
              <button className="btn-secondary shrink-0" onClick={saveSetup}><Save className="h-4 w-4" />Save</button>
            </div>
          </div>
          {/* phones and tablets: always within reach while scrolling the settings */}
          <div className="sticky bottom-0 z-10 -mx-4 -mb-4 rounded-b-2xl border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur dark:border-slate-800 dark:bg-[#0f1b30]/95 xl:hidden">
            <button className="btn-primary w-full" onClick={seeReport}>
              {loading ? <Spinner className="h-4 w-4" /> : <BarChart3 className="h-4 w-4" />}
              See the report{result && !loading ? ` · ${result.rows.length} row${result.rows.length === 1 ? '' : 's'}` : ''}
            </button>
          </div>
          </div>
        </aside>

        {/* ---------------- result */}
        <section ref={resultRef} className="min-w-0 scroll-mt-20 space-y-5">
          {error && <div className="card p-4 text-sm text-rose-600">{error}</div>}
          {result && <Result result={result} loading={loading} onExport={exportAs} exporting={exporting} dataset={def.dataset} groupBy={def.groupBy} />}
          {!result && !error && <div className="flex justify-center p-16"><Spinner /></div>}
        </section>
      </div>
    </div>
  )
}

/** Column picker for the custom report: in sections, only the columns that fit the chosen level and layout. */
function CustomColumns({ ds, def, set }) {
  const level = LEVEL[def.groupBy] ?? 1
  const outline = def.layout !== 'table'
  const fits = ds.columns.filter((c) => columnFits(c, level, outline) && !(outline && IDENTITY.includes(c.key)))
  const groups = [...new Set(fits.map((c) => c.group))]
  const chosen = new Set(def.columns)
  const toggle = (key) => set({ columns: chosen.has(key) ? def.columns.filter((k) => k !== key) : [...def.columns, key] })
  const setGroup = (g, on) => {
    const keys = fits.filter((c) => c.group === g).map((c) => c.key)
    set({ columns: on ? [...new Set([...def.columns, ...keys])] : def.columns.filter((k) => !keys.includes(k)) })
  }
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <p className="label">Columns</p>
        <button className="text-xs font-medium text-indigo-600 hover:underline dark:text-cyan-300" onClick={() => set({ columns: ds.defaultColumns })}>Reset</button>
      </div>
      <p className="mb-1.5 text-xs text-slate-500">
        {outline ? 'The first column names each project, PO, line and person; parent rows add up what is under them.' : 'Each row repeats its project and PO details, ready for filtering in Excel.'}
      </p>
      <div className="max-h-[26rem] space-y-3 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-700">
        {groups.map((g) => {
          const cs = fits.filter((c) => c.group === g)
          const all = cs.every((c) => chosen.has(c.key))
          return (
            <div key={g}>
              <div className="mb-0.5 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{g}</p>
                <button className="text-[11px] font-medium text-indigo-600 hover:underline dark:text-cyan-300" onClick={() => setGroup(g, !all)}>{all ? 'None' : 'All'}</button>
              </div>
              {cs.map((c) => (
                <label key={c.key} className="flex cursor-pointer items-center gap-2 py-0.5 text-sm">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-indigo-600" checked={chosen.has(c.key)} onChange={() => toggle(c.key)} />
                  {c.label}
                </label>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

const LEVEL_ROW = [
  'bg-indigo-50/80 font-semibold text-indigo-950 dark:bg-indigo-500/10 dark:text-indigo-100',
  'bg-slate-50 font-medium dark:bg-slate-800/40',
  '',
  'text-slate-600 dark:text-slate-400',
]

function Result({ result, loading, onExport, exporting, dataset, groupBy }) {
  const numeric = result.columns.filter((c) => NUMERIC.includes(c.type))
  const textCols = result.columns.filter((c) => c.type === 'text')
  const outline = result.layout === 'outline'
  const [showChart, setShowChart] = useState(true)
  const [kind, setKind] = useState('columns')
  const [metrics, setMetrics] = useState([])
  const [countBy, setCountBy] = useState('')
  const [collapsed, setCollapsed] = useState(() => new Set())
  const timeSeries = (dataset === 'workforce' || dataset === 'billing') && groupBy === 'month'
  // phones show the rows as cards unless they pick the table
  const phone = usePhone()
  const [view, setView] = useState(null)
  const cards = (view ?? (phone ? 'cards' : 'table')) === 'cards' && phone
  // phones, two tiles a row: a long value (an amount with its currency) takes a whole row, and so does the last
  // short tile when the short ones don't pair up, so no row is left half empty
  const wideTile = useMemo(() => {
    const long = (result.highlights || []).map((h) => String(h.value ?? '').length > 10)
    const shortOnes = long.map((l, i) => (l ? -1 : i)).filter((i) => i >= 0)
    if (shortOnes.length % 2) long[shortOnes[shortOnes.length - 1]] = true
    return long
  }, [result])

  // sensible defaults whenever the report's shape changes
  const shape = result.columns.map((c) => c.key).join(',')
  useEffect(() => {
    const prefer = { workforce: ['headcount'], billing: ['amount'], pos: ['people', 'openVacancies'], projects: ['working', 'waiting'], employees: [] }[dataset] || []
    const first = numeric.filter((c) => prefer.includes(c.key))
    setMetrics((first.length ? first : numeric.slice(0, 1)).map((c) => c.key))
    setKind(timeSeries ? 'lines' : 'columns')
    setCountBy(textCols.find((c) => ['status', 'project', 'team', 'role'].includes(c.key))?.key || textCols[0]?.key || '')
  }, [shape, dataset]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setCollapsed(new Set()), [result])

  const metricType = numeric.find((c) => c.key === metrics[0])?.type
  const pick = (key) => {
    const type = numeric.find((c) => c.key === key).type
    setMetrics((m) => {
      if (m.includes(key)) return m.length > 1 ? m.filter((k) => k !== key) : m
      const same = m.filter((k) => numeric.find((c) => c.key === k)?.type === type)   // one axis: one unit at a time
      return [...same, key].slice(-3)
    })
  }

  // chart data: per row (category axis = the first text column), or for a list, counted / summed by a column
  const chart = useMemo(() => {
    if (dataset === 'employees') {
      if (!countBy) return null
      const groups = new Map()
      result.rows.forEach((r) => { const k = r[countBy] ?? '(none)'; groups.set(k, (groups.get(k) || 0) + (metrics[0] === '__count' || !metrics[0] ? 1 : Number(r[metrics[0]]) || 0)) })
      const label = metrics[0] && metrics[0] !== '__count' ? numeric.find((c) => c.key === metrics[0])?.label : 'People'
      return { categories: [...groups.keys()].map(String), series: [{ key: 'v', label, values: [...groups.values()] }],
        type: metrics[0] && metrics[0] !== '__count' ? numeric.find((c) => c.key === metrics[0])?.type : 'int' }
    }
    let rows = result.rows
    let label
    if (dataset === 'projects') {
      if (outline) {
        // the first level with more than one row: projects, or the POs / lines of a single project
        const at = (l) => result.rows.filter((r) => r._level === l)
        let lv = 0
        while (at(lv).length === 1 && at(lv + 1).length > 0) lv++
        rows = at(lv)
        label = (r) => r.item
      } else {
        label = (r) => ({ project: r.project, po: r.poNumber, line: [r.poNumber, r.lineNumber && `L${r.lineNumber}`].filter(Boolean).join(' · '), person: r.employeeName }[groupBy] ?? '')
      }
    } else {
      const cat = result.columns[0]
      label = (r) => [monthLabel(r[cat.key]), dataset === 'pos' && r.lineNumber ? `L${r.lineNumber}` : null, r.currency && dataset === 'billing' ? r.currency : null].filter(Boolean).join(' · ')
    }
    return { categories: rows.map(label), series: metrics.map((k) => ({ key: k, label: numeric.find((c) => c.key === k)?.label || k, values: rows.map((r) => Number(r[k]) || 0) })), type: metricType }
  }, [result, metrics, countBy, dataset, outline, groupBy]) // eslint-disable-line react-hooks/exhaustive-deps

  // outline rows that show: a collapsed project or PO hides the rows under it
  const visible = useMemo(() => {
    if (!outline) return result.rows.map((r, i) => [r, i, false])
    const out = []
    let hide = Infinity
    result.rows.forEach((r, i) => {
      const lv = r._level
      if (lv <= hide) hide = Infinity
      if (lv > hide) return
      out.push([r, i, i + 1 < result.rows.length && result.rows[i + 1]._level > lv])
      if (collapsed.has(i)) hide = lv
    })
    return out
  }, [result, collapsed, outline])
  const collapseLevel = (lv) => setCollapsed(new Set(result.rows.map((r, i) => (r._level === lv && result.rows[i + 1]?._level > lv ? i : -1)).filter((i) => i >= 0)))
  const levels = outline ? [...new Set(result.rows.map((r) => r._level))] : []
  const toggleRow = (i) => setCollapsed((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })

  const kinds = [['columns', 'Columns', Columns3], ...(timeSeries ? [['lines', 'Lines', LineChart]] : []), ['share', 'Share of total', AlignLeft]]
  const fmt = (v) => fmtValue(v, chart?.type || 'int')
  const wide = (c) => ['names', 'description', 'item'].includes(c.key)
  const wideClass = 'min-w-[11rem] max-w-[28rem] whitespace-normal break-words sm:min-w-[14rem]'

  return (
    <>
      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1 basis-48">
            <h2 className="font-semibold">{result.title}{loading && <Spinner className="ml-2 inline h-3.5 w-3.5" />}</h2>
            <p className="text-xs text-slate-500">{result.subtitle} · {result.rows.length} row{result.rows.length === 1 ? '' : 's'}</p>
          </div>
          {/* phones: an icon next to the title; the two exports share the next line, half each */}
          <button className="btn-secondary px-2.5 sm:px-3.5" onClick={() => setShowChart((s) => !s)} aria-pressed={showChart}
            title={showChart ? 'Hide chart' : 'Show chart'} aria-label={showChart ? 'Hide chart' : 'Show chart'}>
            {showChart ? <EyeOff className="h-4 w-4" /> : <BarChart3 className="h-4 w-4" />}<span className="hidden sm:inline">{showChart ? 'Hide chart' : 'Show chart'}</span>
          </button>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <button className="btn-secondary" onClick={() => onExport('pdf')} disabled={!!exporting}>{exporting === 'pdf' ? <Spinner className="h-4 w-4" /> : <FileText className="h-4 w-4" />}PDF</button>
            <button className="btn-primary" onClick={() => onExport('xlsx')} disabled={!!exporting}>{exporting === 'xlsx' ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" />}Excel</button>
          </div>
        </div>
        {result.highlights?.length > 0 && (
          <div className="mb-4 grid grid-flow-row-dense grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-6">
            {result.highlights.map((h, i) => (
              <div key={h.label} className={`min-w-0 rounded-xl p-2.5 sm:p-3 ${wideTile[i] ? 'col-span-2 sm:col-span-1' : ''} ${i === 0 ? 'bg-[#0a2240] text-white' : 'bg-slate-50 dark:bg-slate-800/50'}`}>
                <p className={`text-[10px] font-semibold uppercase leading-tight tracking-wide ${i === 0 ? 'text-cyan-200' : 'text-cyan-700 dark:text-cyan-400'}`}>{h.label}</p>
                <p className="mt-1 break-words text-base font-bold leading-snug tabular-nums sm:text-lg">{h.value}</p>
                {h.sub && <p className={`mt-0.5 break-words text-[11px] leading-snug ${i === 0 ? 'text-cyan-100/80' : 'text-slate-500'}`}>{h.sub}</p>}
              </div>
            ))}
          </div>
        )}
        {showChart && chart && (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <div className="flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                {kinds.map(([k, l, Icon]) => (
                  <button key={k} onClick={() => setKind(k)} className={`flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 font-semibold ${kind === k ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}><Icon className="h-3.5 w-3.5" />{l}</button>
                ))}
              </div>
              {dataset === 'employees' ? (
                <>
                  <span className="text-slate-500">Chart</span>
                  <select className="input w-auto py-1 text-xs" value={metrics[0] || '__count'} onChange={(e) => setMetrics([e.target.value])}>
                    <option value="__count">Number of people</option>
                    {numeric.filter((c) => c.type === 'money').map((c) => <option key={c.key} value={c.key}>Total {c.label.toLowerCase()}</option>)}
                  </select>
                  <span className="text-slate-500">by</span>
                  <select className="input w-auto py-1 text-xs" value={countBy} onChange={(e) => setCountBy(e.target.value)}>
                    {textCols.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                  </select>
                </>
              ) : (
                // phones: one row of chips that slides sideways, edge to edge, instead of a tall stack of checkboxes
                <div className="scroll-strip -mx-4 flex w-[calc(100%+2rem)] items-center gap-1.5 px-4 pb-0.5 sm:mx-0 sm:w-auto sm:flex-1 sm:flex-wrap sm:px-0">
                  <span className="shrink-0 text-slate-500">Show<span className="hidden sm:inline"> (up to 3, same unit)</span>:</span>
                  {numeric.map((c) => (
                    <label key={c.key} className={`flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 ring-1 ${metrics.includes(c.key) ? 'bg-indigo-50 font-semibold text-indigo-800 ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-200 dark:ring-indigo-400/30' : 'text-slate-600 ring-slate-200 dark:text-slate-300 dark:ring-slate-700'}`}>
                      <input type="checkbox" className="h-3.5 w-3.5 accent-indigo-600" checked={metrics.includes(c.key)} onChange={() => pick(c.key)} />{c.label}
                    </label>
                  ))}
                </div>
              )}
            </div>
            <ReportChart kind={kind === 'share' ? 'share' : kind} title={result.title} categories={chart.categories}
              series={kind === 'share' ? chart.series.slice(0, 1) : chart.series} format={fmt} shortFormat={short} />
            {kind === 'share' && chart.series.length > 1 && <p className="mt-2 text-xs text-slate-500">Share of total shows the first measure only ({chart.series[0].label}).</p>}
          </>
        )}
      </div>

      <div className="card overflow-hidden">
        {(phone || (outline && levels.length > 1)) && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2 text-xs dark:border-slate-800 sm:px-4">
            {phone && (
              <div className="flex shrink-0 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800" role="group" aria-label="How to show the rows">
                {[['cards', 'Cards', LayoutList], ['table', 'Table', Table2]].map(([k, l, Icon]) => (
                  <button key={k} onClick={() => setView(k)} aria-pressed={(cards ? 'cards' : 'table') === k}
                    className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${(cards ? 'cards' : 'table') === k ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}><Icon className="h-3.5 w-3.5" />{l}</button>
                ))}
              </div>
            )}
            {outline && levels.length > 1 && (
              <div className="scroll-strip flex min-w-0 basis-full items-center gap-1.5 sm:basis-auto">
                <span className="shrink-0 text-slate-500">Show:</span>
                {[[0, 'Projects only', 'Projects'], ...(levels.includes(2) ? [[1, 'Down to POs', 'To POs']] : []), ...(levels.includes(3) ? [[2, 'Down to lines', 'To lines']] : []), [null, 'Everything', 'All']].map(([lv, l, s]) => (
                  <button key={l} className="shrink-0 whitespace-nowrap rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                    onClick={() => (lv === null ? setCollapsed(new Set()) : collapseLevel(lv))}>
                    <span className="sm:hidden">{s}</span><span className="hidden sm:inline">{l}</span>
                  </button>
                ))}
                <span className="hidden shrink-0 text-slate-400 sm:inline">· click a project or PO to fold it</span>
              </div>
            )}
          </div>
        )}
        {cards ? (
          <ResultCards result={result} visible={visible} outline={outline} collapsed={collapsed} toggleRow={toggleRow} dataset={dataset} groupBy={groupBy} />
        ) : (
        <div className="max-h-[36rem] overflow-auto">
          <table className="min-w-full text-sm">
            <thead className="sticky top-0 z-10 bg-white dark:bg-[#0f1b30]">
              <tr>{result.columns.map((c) => <th key={c.key} className={`th whitespace-nowrap ${NUMERIC.includes(c.type) ? 'text-right' : ''}`}>{c.label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visible.map(([r, i, hasKids]) => {
                const lv = outline ? r._level : -1
                const folded = collapsed.has(i)
                return (
                  <tr key={i} className={`${outline ? LEVEL_ROW[lv] || '' : ''} ${hasKids ? 'cursor-pointer' : ''} hover:bg-slate-100/70 dark:hover:bg-slate-800/60`}
                    onClick={hasKids ? () => toggleRow(i) : undefined} title={hasKids ? (folded ? 'Show the rows under it' : 'Fold the rows under it') : undefined}>
                    {result.columns.map((c, ci) => (
                      <td key={c.key} style={outline && ci === 0 ? { paddingLeft: 12 + lv * 18 } : undefined}
                        className={`px-4 py-2 align-top ${NUMERIC.includes(c.type) ? 'whitespace-nowrap text-right tabular-nums' : wide(c) ? wideClass : 'whitespace-nowrap'}`}>
                        {outline && ci === 0 && (hasKids
                          ? (folded ? <ChevronRight className="mr-1 inline h-3.5 w-3.5 text-slate-400" /> : <ChevronDown className="mr-1 inline h-3.5 w-3.5 text-slate-400" />)
                          : <span className="mr-1 inline-block w-3.5" />)}
                        {outline && ci === 0 ? r.item : fmtValue(r[c.key], c.type)}
                      </td>
                    ))}
                  </tr>
                )
              })}
              {!result.rows.length && <tr><td className="px-4 py-8 text-center text-slate-500" colSpan={result.columns.length}>No rows for these settings.</td></tr>}
            </tbody>
            {result.totals && Object.keys(result.totals).length > 0 && result.rows.length > 0 && (
              <tfoot className="sticky bottom-0 bg-slate-100 font-semibold dark:bg-slate-900">
                <tr>{result.columns.map((c, i) => <td key={c.key} className={`whitespace-nowrap px-4 py-2 ${NUMERIC.includes(c.type) ? 'text-right tabular-nums' : ''}`}>
                  {c.key in result.totals ? fmtValue(result.totals[c.key], c.type) : i === 0 ? 'Total' : ''}</td>)}</tr>
              </tfoot>
            )}
          </table>
        </div>
        )}
        {result.notes.length > 0 && <ul className="space-y-1 border-t border-slate-100 p-4 text-xs text-slate-500 dark:border-slate-800">{result.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      </div>
    </>
  )
}

// ---------------------------------------------------------------- phones: the rows as cards

const CARD_LEVEL = [
  'border-indigo-200 bg-indigo-50/80 dark:border-indigo-400/20 dark:bg-indigo-500/10',   // project
  'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/40',             // PO
  'border-slate-200 bg-white dark:border-slate-700/70 dark:bg-transparent',              // line
  'border-dashed border-slate-300 bg-white dark:border-slate-700 dark:bg-transparent',   // person
]
const STATUS_KEYS = ['poStatus', 'personStatus', 'status']
const STATUS_TONE = {
  active: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  working: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  hired: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  ended: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
  resigning: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
  closed: 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300',
  'waiting to join': 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300',
  waiting_to_join: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300',
}
const present = (v) => v !== null && v !== undefined && v !== ''

/** A card's heading: in the organized layout the row's own name; in a flat list the person / line / PO it is about,
 *  with what it belongs to underneath. `used` = columns already shown in the heading. */
function cardHead(r, columns, dataset, groupBy, outline) {
  if (outline) return { title: r.item, sub: '', used: new Set(['item']) }
  const has = (k) => columns.some((c) => c.key === k) && present(r[k])
  const join = (parts) => { const p = parts.filter(([k]) => has(k)); return [p.map(([k, f]) => f(r[k])).join(' · '), p.map(([k]) => k)] }
  const id = (v) => String(v), po = (v) => `PO ${v}`, ln = (v) => `Line ${v}`
  let t, s
  if (dataset === 'projects') {
    t = join({ project: [['project', id]], po: [['poNumber', po]], line: [['lineNumber', ln], ['description', id]], person: [['employeeName', id], ['employeeId', id]] }[groupBy] || [])
    s = join({ po: [['project', id]], line: [['project', id], ['poNumber', po]], person: [['project', id], ['poNumber', po], ['lineNumber', ln]] }[groupBy] || [])
  } else if (dataset === 'employees') {
    t = join([['fullName', id]]); s = join([['employeeId', id], ['role', id]])
  } else if (dataset === 'pos') {
    t = join([['poNumber', po], ['lineNumber', ln]]); s = join([['description', id], ['project', id]])
  } else {
    t = ['', []]; s = join([['currency', id]])
  }
  if (!t[0]) { const c = columns[0]; t = [monthLabel(fmtValue(r[c.key], c.type)), [c.key]] }
  return { title: t[0], sub: s[0], used: new Set([...t[1], ...s[1]]) }
}

/** Label over value, two (or three, on a bigger phone) a row; long text gets the whole row. */
function CardFields({ items, dark }) {
  if (!items.length) return null
  return (
    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 min-[420px]:grid-cols-3">
      {items.map(({ c, v }) => {
        const num = NUMERIC.includes(c.type)
        const text = fmtValue(v, c.type)
        return (
          <div key={c.key} className={`min-w-0 ${!num && (['names', 'description'].includes(c.key) || text.length > 22) ? 'col-span-full' : ''}`}>
            <dt className={`break-words text-[10px] font-semibold uppercase leading-tight tracking-wide ${dark ? 'text-cyan-200' : 'text-slate-500 dark:text-slate-400'}`}>{c.label}</dt>
            <dd className={`mt-0.5 break-words text-[13px] leading-snug ${num ? 'font-semibold tabular-nums' : ''}`}>{text}</dd>
          </div>
        )
      })}
    </dl>
  )
}

function ResultCards({ result, visible, outline, collapsed, toggleRow, dataset, groupBy }) {
  const PAGE = 60
  const [limit, setLimit] = useState(PAGE)
  useEffect(() => setLimit(PAGE), [result])
  const cols = result.columns
  // the tag on a card: a person's own status on a person, the PO's status on a project / PO / line
  const statusOf = (r, lv) => ((outline ? lv === 3 : groupBy === 'person') ? ['personStatus', 'poStatus', 'status'] : STATUS_KEYS)
    .find((k) => cols.some((c) => c.key === k) && present(r[k]))
  const shown = visible.slice(0, limit)
  const totals = result.totals && result.rows.length > 0
    ? cols.filter((c) => c.key in result.totals && present(result.totals[c.key])).map((c) => ({ c, v: result.totals[c.key] }))
    : []

  if (!result.rows.length) return <p className="px-4 py-8 text-center text-sm text-slate-500">No rows for these settings.</p>
  return (
    <div className="space-y-2 p-3">
      {shown.map(([r, i, hasKids]) => {
        const lv = outline ? Math.min(r._level ?? 0, 3) : 2
        const { title, sub, used } = cardHead(r, cols, dataset, groupBy, outline)
        const statusKey = statusOf(r, lv)
        const status = statusKey && !used.has(statusKey) ? String(r[statusKey]) : null
        const fields = cols.filter((c) => !used.has(c.key) && c.key !== statusKey && present(r[c.key])).map((c) => ({ c, v: r[c.key] }))
        const folded = collapsed.has(i)
        const Head = hasKids ? 'button' : 'div'
        return (
          <article key={i} className={`rounded-xl border p-3 ${CARD_LEVEL[outline ? lv : 2]}`} style={outline ? { marginLeft: lv * 10 } : undefined}>
            <Head {...(hasKids ? { type: 'button', onClick: () => toggleRow(i), 'aria-expanded': !folded } : {})} className="flex w-full items-start gap-2 text-left">
              {hasKids && (folded ? <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> : <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />)}
              <span className="min-w-0 flex-1">
                <span className={`block break-words font-semibold leading-snug ${outline && lv === 0 ? 'text-[15px] text-indigo-950 dark:text-indigo-100' : 'text-sm'}`}>{title}</span>
                {sub && <span className="mt-0.5 block break-words text-xs text-slate-500">{sub}</span>}
              </span>
              {status && <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[status.toLowerCase()] || 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{status}</span>}
            </Head>
            {/* folding hides the rows under it; its own figures (the sub-totals) stay */}
            <CardFields items={fields} />
          </article>
        )
      })}
      {visible.length > limit && (
        <button className="btn-secondary w-full" onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, visible.length - limit)} more of {visible.length - limit} left</button>
      )}
      {totals.length > 0 && (
        <article className="rounded-xl bg-[#0a2240] p-3 text-white">
          <p className="text-sm font-semibold">Total</p>
          <CardFields items={totals} dark />
        </article>
      )}
    </div>
  )
}
