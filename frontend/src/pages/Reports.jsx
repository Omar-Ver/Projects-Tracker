// Reports: pick a report, a period, a grouping and filters; see the table, chart it, export it, save the setup.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, ChevronDown, ChevronRight, Download, FileText, Save, Trash2, Table2, LineChart, AlignLeft, Columns3, LayoutList, EyeOff,
  Maximize2, Minimize2, GripVertical, ArrowUp, ArrowDown, ArrowUpNarrowWide, ArrowDownWideNarrow, ChartBar, ChartColumnStacked, ChartArea, SquareSplitHorizontal, Users, Lock } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useToast } from '../context'
import { fmtDate, plainAmount } from '../format'
import { Field, PageHeader, Spinner, useDebounced, CardSkeleton, Skeleton } from '../components/ui'

/** Reports while its options load: the same two columns (settings on the left, result on the right). */
function ReportsSkeleton() {
  return (
    <div role="status" aria-label="Loading reports">
      <div className="mb-5 space-y-2.5"><Skeleton className="h-3 w-24" /><Skeleton className="h-7 w-40" /><Skeleton className="h-3.5 w-full max-w-md" /></div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <CardSkeleton lines={8} />
        <CardSkeleton lines={10} />
      </div>
    </div>
  )
}
import ReportChart, { CHART_KINDS } from '../components/ReportChart'
import { ClientFilter, clientMatches, useClients } from '../components/Clients'
import { NoPoTag } from './dashboard/parts'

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

/** Remembered per browser; storage can be off (private window): then nothing is remembered and nothing breaks. */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v) } catch { return d } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* not remembered */ } },
}
const SECTIONS = [['report', 'Report & period'], ['rows', 'Rows & layout'], ['filters', 'Filters'], ['columns', 'Columns'],
  ['arrange', 'Order & sorting'], ['pdf', 'PDF contents'], ['saved', 'Saved reports']]
const PDF_PARTS = { highlights: 'Headline figures', chart: 'Chart (as shown on screen)', table: 'Table', notes: 'Notes' }
const ARRANGE = { sortBy: '', sortDir: 'asc', compact: true, pdf: Object.keys(PDF_PARTS).map((k) => [k, true]) }

export default function Reports() {
  const toast = useToast()
  const [opts, setOpts] = useState(null)
  const [def, setDef] = useState(null)        // the report definition
  const clientsInfo = useClients()
  const [preset, setPreset] = useState('12m')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState([])
  const [showBuilder, setShowBuilder] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [saveShared, setSaveShared] = useState(false)
  const { can } = useAuth()
  const [folded, setFolded] = useState(() => new Set(store.get('reports.folded', [])))
  const [maxi, setMaxi] = useState(false)
  const resultRef = useRef(null)
  const chartRef = useRef(null)               // the chart on screen, for the PDF
  /** phones and tablets: fold the settings away and go to the report they just shaped */
  const seeReport = () => {
    setShowBuilder(false); setMaxi(false)
    requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const toggleFold = (k) => setFolded((s) => {
    const n = new Set(s)
    if (n.has(k)) n.delete(k); else n.add(k)
    store.set('reports.folded', [...n])
    return n
  })

  const loadSaved = () => api.get('/api/saved-filters?scope=reports').then(setSaved).catch(() => {})
  useEffect(() => {
    api.get('/api/reports/options').then((o) => {
      setOpts(o)
      const [from, to] = presetRange('12m', o.today)
      const first = o.datasets[0]
      setDef({ dataset: first.key, groupBy: first.key === 'projects' ? 'line' : first.groupBys[0]?.key || '', filter: first.filters[0]?.key || '',
        projectId: '', status: '', from, to, columns: first.defaultColumns, layout: 'outline', people: 'current', ...ARRANGE })
    }).catch((e) => setError(errorText(e)))
    loadSaved()
  }, []) // eslint-disable-line

  const ds = opts?.datasets.find((d) => d.key === def?.dataset)
  const set = (patch) => setDef((d) => ({ ...d, ...patch }))
  const pickDataset = (key) => {
    const d = opts.datasets.find((x) => x.key === key)
    set({ dataset: key, groupBy: key === 'projects' ? 'line' : d.groupBys[0]?.key || '', filter: d.filters[0]?.key || '', status: '',
      columns: d.defaultColumns, layout: 'outline', people: 'current', sortBy: '' })
  }
  const pickPreset = (key) => {
    setPreset(key)
    const r = presetRange(key, opts.today)
    if (r) set({ from: r[0], to: r[1] })
  }
  /** click a column heading: sort by it, again to reverse, a third time back to the report's own order */
  const sortBy = (key) => set(def.sortBy !== key ? { sortBy: key, sortDir: 'asc' } : def.sortDir === 'asc' ? { sortDir: 'desc' } : { sortBy: '', sortDir: 'asc' })

  // run whenever the definition settles (what goes in the PDF doesn't change the report: no re-run for that)
  const custom = def?.dataset === 'projects'
  const runKey = def ? JSON.stringify({ ...def, pdf: null }) : ''
  const body = useMemo(() => def && ({ dataset: def.dataset, from: def.from, to: def.to, projectId: def.projectId ? Number(def.projectId) : null,
    clientId: def.clientId ? Number(def.clientId) : null,
    groupBy: def.groupBy || null, filter: def.filter || null, status: def.status || null, columns: def.columns?.length ? def.columns : null,
    layout: def.dataset === 'projects' ? def.layout || 'outline' : null, people: def.dataset === 'projects' ? def.people || 'current' : null,
    sortBy: def.sortBy || null, sortDir: def.sortDir || 'asc', compact: def.compact !== false }), [runKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const debounced = useDebounced(body, 300)
  useEffect(() => {
    if (!debounced) return
    let cancel = false
    setLoading(true); setError(null)
    api.post('/api/reports/run', debounced).then((r) => !cancel && setResult(r))
      .catch((e) => !cancel && setError(errorText(e))).finally(() => !cancel && setLoading(false))
    return () => { cancel = true }
  }, [debounced])
  // the sort column left the report (unticked, or not at this level): back to the report's own order, said in the picker too
  useEffect(() => {
    if (result && def?.sortBy && !result.columns.some((c) => c.key === def.sortBy)) set({ sortBy: '', sortDir: 'asc' })
  }, [result]) // eslint-disable-line react-hooks/exhaustive-deps

  const [exporting, setExporting] = useState('')
  const exportAs = async (format) => {
    setExporting(format)
    const pdfSections = (def.pdf || ARRANGE.pdf).filter(([, on]) => on).map(([k]) => k)
    const payload = format === 'pdf' ? { ...body, pdfSections, chart: pdfSections.includes('chart') ? chartRef.current : null } : body
    try { await api.download(`/api/reports/export?format=${format}`, payload) } catch (e) { toast.error('Could not export', errorText(e)) } finally { setExporting('') }
  }
  const saveSetup = async () => {
    if (!saveName.trim()) { toast.error('Name the report setup first'); return }
    try {
      await api.post('/api/saved-filters?scope=reports', { name: saveName.trim(), filters: JSON.stringify({ ...def, preset }), shared: saveShared })
      toast.success('Report saved', `${saveName.trim()}: ${saveShared ? 'everyone who can open Reports sees it under "Shared reports".' : 'pick it from "My reports" any time.'}`)
      setSaveName(''); setSaveShared(false); loadSaved()
    } catch (e) { toast.error('Could not save', errorText(e)) }
  }
  const loadSetup = (id) => {
    const s = saved.find((x) => String(x.id) === id)
    if (!s) return
    try {
      const d = JSON.parse(s.filters)
      const p = d.preset && d.preset !== 'custom' ? presetRange(d.preset, opts.today) : null   // "last 3 months" stays relative to today
      setPreset(d.preset || 'custom')
      setDef({ ...ARRANGE, ...d, ...(p ? { from: p[0], to: p[1] } : {}) })   // setups saved before sorting existed get the defaults
    } catch { toast.error('That saved report could not be read') }
  }
  const shareSetup = async (s) => {
    try { await api.put(`/api/saved-filters/${s.id}/shared`, { shared: !s.shared }); toast.success(s.shared ? 'Now personal' : 'Shared', s.shared ? `Only you see ${s.name}.` : `Everyone who can open Reports sees ${s.name}.`); loadSaved() }
    catch (e) { toast.error('Could not change sharing', errorText(e)) }
  }
  const removeSetup = async (id) => {
    try { await api.del(`/api/saved-filters/${id}`); loadSaved() } catch (e) { toast.error('Could not delete', errorText(e)) }
  }

  if (error && !opts) return <div className="card p-6 text-sm text-rose-600">{error}</div>
  if (!opts || !def) return <ReportsSkeleton />

  const outlineNow = custom && def.layout !== 'table'
  /** Each settings section's fields; null when the section has nothing for this report. */
  const section = (key) => {
    switch (key) {
      case 'report': return (
        <div className="space-y-4">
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
        </div>
      )
      case 'rows': return !(ds?.groupBys.length > 0 || custom) ? null : (
        <div className="space-y-4">
          {ds?.groupBys.length > 0 && (
            <Field label={custom ? 'Show down to' : 'Group by'}>
              <select className="input" value={def.groupBy} onChange={(e) => set({ groupBy: e.target.value })}>
                {ds.groupBys.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
              </select>
            </Field>
          )}
          {custom && (
            <div>
              <p className="label">Layout</p>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
                {[['outline', 'Organized', 'Each project, then its POs, lines and people, with sub-totals'], ['table', 'Flat table', 'One row each, details repeated: best for filtering in Excel']].map(([k, l, tip]) => (
                  <button key={k} title={tip} onClick={() => set({ layout: k })}
                    className={`rounded-md px-2 py-1.5 font-semibold ${def.layout === k ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}>{l}</button>
                ))}
              </div>
            </div>
          )}
          {custom && def.groupBy === 'person' && (
            <Field label="People to list">
              <select className="input" value={def.people} onChange={(e) => set({ people: e.target.value })}>
                {PEOPLE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
          )}
        </div>
      )
      case 'filters': return (
        <div className="space-y-4">
          {ds?.filters.length > 0 && (
            <Field label={custom ? 'Which POs' : 'Who / which'}>
              <select className="input" value={def.filter} onChange={(e) => set({ filter: e.target.value })}>
                {ds.filters.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
              </select>
            </Field>
          )}
          {clientsInfo.list.length > 1 && (
            <Field label="Client">
              <ClientFilter value={def.clientId || ''} onChange={(v) => set({ clientId: v, projectId: '' })} clients={clientsInfo.list} />
            </Field>
          )}
          <Field label="Project">
            <select className="input" value={def.projectId} onChange={(e) => set({ projectId: e.target.value })}>
              <option value="">{def.clientId ? 'All its projects' : 'All projects'}</option>
              {opts.projects.filter((p) => clientMatches(def.clientId, clientsInfo.clientOf(p.key))).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </Field>
          {STATUSES[def.dataset] && (
            <Field label={custom ? 'PO status' : 'Status'}>
              <select className="input" value={def.status} onChange={(e) => set({ status: e.target.value })}>
                {STATUSES[def.dataset].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
          )}
        </div>
      )
      case 'columns':
        if (def.dataset === 'employees') return (
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-700">
            {ds.columns.map((c) => (
              <label key={c.key} className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={def.columns.includes(c.key)}
                  onChange={() => set({ columns: def.columns.includes(c.key) ? def.columns.filter((k) => k !== c.key) : [...def.columns, c.key] })} />
                {c.label}
              </label>
            ))}
          </div>
        )
        if (custom) return <CustomColumns ds={ds} def={def} set={set} />
        return null
      case 'arrange': return (
        <div className="space-y-4">
          {(def.dataset === 'employees' || custom) && <ColumnOrder ds={ds} def={def} set={set} outline={outlineNow} />}
          <div>
            <p className="label">Sort rows by</p>
            <div className="flex gap-2">
              <select className="input min-w-0 flex-1" value={def.sortBy} onChange={(e) => set({ sortBy: e.target.value })}>
                <option value="">The report's own order</option>
                {(result?.columns || []).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                {def.sortBy && !(result?.columns || []).some((c) => c.key === def.sortBy) && <option value={def.sortBy}>{def.sortBy}</option>}
              </select>
              <div className="flex shrink-0 rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800" role="group" aria-label="Sort direction">
                {[['asc', 'Low → high', ArrowUpNarrowWide], ['desc', 'High → low', ArrowDownWideNarrow]].map(([k, l, Icon]) => (
                  <button key={k} title={l} aria-label={l} aria-pressed={def.sortDir === k} disabled={!def.sortBy} onClick={() => set({ sortDir: k })}
                    className={`rounded-md px-2 py-1.5 font-semibold disabled:opacity-40 ${def.sortDir === k ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}><Icon className="h-4 w-4" /></button>
                ))}
              </div>
            </div>
            <p className="mt-1 text-xs text-slate-500">{outlineNow ? 'Organized layout: each project’s POs, each PO’s lines and people are sorted among themselves.' : 'Or click a column heading in the table.'}</p>
          </div>
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600" checked={def.compact !== false} onChange={(e) => set({ compact: e.target.checked })} />
            <span>Say repeated details once
              <span className="block text-xs text-slate-500">A detail that is the same on every row (e.g. PO status "Active") is named once under the title{custom ? '; in the organized layout one shared by all of a project’s POs (e.g. their SPOC) shows on the project row only' : ''}.</span>
            </span>
          </label>
        </div>
      )
      case 'pdf': return <PdfParts value={def.pdf || ARRANGE.pdf} onChange={(pdf) => set({ pdf })} />
      case 'saved': return (
        <div className="space-y-2">
          {[['My reports', saved.filter((s) => s.mine)], ['Shared reports', saved.filter((s) => !s.mine)]].map(([title, list]) => (
            <div key={title}>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</p>
              {list.length > 0 ? (
                <ul className="space-y-1">
                  {list.map((s) => (
                    <li key={s.id} className="flex items-center gap-1">
                      <button className="min-w-0 flex-1 rounded-md px-2 py-1 text-left hover:bg-indigo-50 dark:hover:bg-[#4e5058]/30" onClick={() => loadSetup(String(s.id))}>
                        <span className="block truncate text-sm font-medium text-indigo-700 dark:text-cyan-300">{s.name}</span>
                        {!s.mine && <span className="block truncate text-[11px] text-slate-500">by {s.owner}</span>}
                      </button>
                      {s.mine && (
                        <button className={`rounded-md p-1 ${s.shared ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'} hover:text-indigo-600`} onClick={() => shareSetup(s)}
                          title={s.shared ? 'Shared with everyone: click to make it personal' : 'Personal: click to share with everyone'} aria-label={s.shared ? `Make ${s.name} personal` : `Share ${s.name}`}>
                          {s.shared ? <Users className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                        </button>
                      )}
                      {(s.mine || can.admin) && <button className="rounded-md p-1 text-slate-400 hover:text-rose-600" onClick={() => removeSetup(s.id)} aria-label={`Delete saved report ${s.name}`}><Trash2 className="h-3.5 w-3.5" /></button>}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-xs text-slate-500">{title === 'My reports' ? 'None yet. Name this setup to reuse it; "Last 3 months" style periods stay relative to the day you open it.' : 'Nobody has shared a report yet.'}</p>}
            </div>
          ))}
          <div className="flex gap-2">
            <input className="input min-w-0" maxLength={80} placeholder="Name this report…" value={saveName} onChange={(e) => setSaveName(e.target.value)} />
            <button className="btn-secondary shrink-0" onClick={saveSetup}><Save className="h-4 w-4" />Save</button>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={saveShared} onChange={(e) => setSaveShared(e.target.checked)} />
            Share with everyone who can open Reports
          </label>
        </div>
      )
      default: return null
    }
  }
  const sections = SECTIONS.map(([k, title]) => [k, title, section(k)]).filter(([, , body]) => body)
  const summary = `${ds?.label} · ${PRESETS.find(([k]) => k === preset)?.[1]}${custom ? ` · ${ds?.groupBys.find((g) => g.key === def.groupBy)?.label}` : ''}`
  const rowsText = result && !loading ? ` · ${result.rows.length} row${result.rows.length === 1 ? '' : 's'}` : ''

  return (
    <div>
      <PageHeader eyebrow="Analysis" title="Reports" subtitle="Build a report, chart it and export it to Excel or PDF. Save the setups you use often." />
      {/* grid-cols-1 = minmax(0, 1fr): nothing inside (a long saved-report name, a wide table) can make the page wider than a phone */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[22rem_minmax(0,1fr)]">
        {/* ---------------- builder */}
        <aside className="card h-fit min-w-0 p-4 xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto">
          {/* phones and tablets: the settings fold away so the report is what you see first */}
          <div className="flex items-center gap-2">
            <button className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left xl:pointer-events-none" onClick={() => setShowBuilder((s) => !s)} aria-expanded={showBuilder}>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">Report settings</span>
                <span className="block truncate text-xs text-slate-500">{summary}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-cyan-300 xl:hidden">{showBuilder ? 'Close' : 'Change'}<ChevronDown className={`h-4 w-4 transition ${showBuilder ? 'rotate-180' : ''}`} /></span>
            </button>
            <button className="hidden shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:text-cyan-300 dark:hover:bg-[#4e5058]/30 sm:flex"
              onClick={() => setMaxi(true)} title="Open the settings full screen" aria-label="Expand the report settings">
              <Maximize2 className="h-4 w-4" />Expand
            </button>
          </div>
          <div className={`${showBuilder ? 'mt-3 border-t border-slate-100 pt-1 dark:border-slate-800' : 'hidden'} xl:mt-3 xl:block xl:border-t xl:pt-1`}>
            {sections.map(([k, title, content]) => (
              <SettingsSection key={k} title={title} folded={folded.has(k)} onToggle={() => toggleFold(k)}>{content}</SettingsSection>
            ))}
            {/* phones and tablets: always within reach while scrolling the settings */}
            <div className="sticky bottom-0 z-10 -mx-4 -mb-4 rounded-b-2xl border-t border-slate-100 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur dark:border-slate-800 dark:bg-surface-card/95 xl:hidden">
              <button className="btn-primary w-full" onClick={seeReport}>
                {loading ? <Spinner className="h-4 w-4" /> : <BarChart3 className="h-4 w-4" />}
                See the report{rowsText}
              </button>
            </div>
          </div>
        </aside>

        {/* ---------------- result */}
        <section ref={resultRef} className="min-w-0 scroll-mt-20 space-y-5">
          {error && <div className="card p-4 text-sm text-rose-600">{error}</div>}
          {result && <Result result={result} loading={loading} onExport={exportAs} exporting={exporting} dataset={def.dataset} groupBy={def.groupBy}
            sort={{ by: def.sortBy, dir: def.sortDir }} onSort={sortBy} chartRef={chartRef} />}
          {!result && !error && <CardSkeleton lines={10} />}
        </section>
      </div>
      {maxi && <SettingsOverlay sections={sections} summary={summary + rowsText} loading={loading} onClose={() => setMaxi(false)} onSee={seeReport} />}
    </div>
  )
}

/** One part of the settings, folded open and shut by its heading (remembered). */
function SettingsSection({ title, folded, onToggle, children }) {
  return (
    <section className="border-b border-slate-100 py-3 last:border-0 dark:border-slate-800">
      <button className="flex w-full items-center justify-between gap-2 text-left" onClick={onToggle} aria-expanded={!folded}>
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{title}</span>
        <ChevronDown className={`h-4 w-4 text-slate-400 transition ${folded ? '-rotate-90' : ''}`} />
      </button>
      {!folded && <div className="mt-3">{children}</div>}
    </section>
  )
}

/** The settings full screen: every section open, side by side, with a list to jump between them. */
function SettingsOverlay({ sections, summary, loading, onClose, onSee }) {
  const bodyRef = useRef(null)
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') onClose() }
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = before }
  }, [onClose])
  const jump = (k) => bodyRef.current?.querySelector(`#rs-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return (
    <div className="fixed inset-0 z-50 flex bg-slate-950/50 p-0 backdrop-blur-sm sm:p-4 lg:p-8" role="dialog" aria-modal="true" aria-label="Report settings" onClick={onClose}>
      <div className="mx-auto flex h-full w-full max-w-7xl flex-col overflow-hidden bg-white shadow-2xl dark:bg-surface-card sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800 sm:px-6">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Report settings</h2>
            <p className="truncate text-xs text-slate-500">{summary}{loading && <Spinner className="ml-2 inline h-3 w-3" />}</p>
          </div>
          <button className="btn-primary" onClick={onSee}><BarChart3 className="h-4 w-4" />See the report</button>
          <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-[#4e5058]/30" onClick={onClose} aria-label="Back to the normal view" title="Back to the normal view (Esc)"><Minimize2 className="h-5 w-5" /></button>
        </header>
        <div className="flex min-h-0 flex-1">
          <nav className="hidden w-52 shrink-0 space-y-0.5 overflow-y-auto border-r border-slate-200 p-3 dark:border-slate-800 md:block" aria-label="Settings sections">
            {sections.map(([k, title]) => (
              <button key={k} onClick={() => jump(k)} className="block w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#4e5058]/30">{title}</button>
            ))}
          </nav>
          <div ref={bodyRef} className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="columns-1 gap-4 lg:columns-2 2xl:columns-3">
              {sections.map(([k, title, content]) => (
                <section key={k} id={`rs-${k}`} className="mb-4 scroll-mt-4 break-inside-avoid rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{title}</h3>
                  {content}
                </section>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** The chosen columns in the order they print: drag them, or use the arrows. */
function ColumnOrder({ ds, def, set, outline }) {
  const level = LEVEL[def.groupBy] ?? 1
  const byKey = new Map(ds.columns.map((c) => [c.key, c]))
  const custom = def.dataset === 'projects'
  const visible = def.columns.filter((k) => byKey.has(k) && (!custom || (columnFits(byKey.get(k), level, outline) && !(outline && IDENTITY.includes(k)))))
  const [drag, setDrag] = useState(null)
  const move = (from, to) => {
    if (to < 0 || to >= visible.length || from === to) return
    const next = [...visible]
    const [k] = next.splice(from, 1)
    next.splice(to, 0, k)
    // columns not listed here (they don't show at this level) keep their places
    const slots = def.columns.map((c, i) => (visible.includes(c) ? i : -1)).filter((i) => i >= 0)
    const columns = [...def.columns]
    slots.forEach((slot, j) => { columns[slot] = next[j] })
    set({ columns })
  }
  if (!visible.length) return null
  return (
    <div>
      <p className="label">Column order{outline ? ' (after the name column)' : ''}</p>
      <ol className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-1.5 dark:border-slate-700">
        {visible.map((k, i) => (
          <li key={k} draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null) }}
            className={`flex items-center gap-1.5 rounded-md bg-slate-50 py-1 pl-1.5 pr-1 text-sm dark:bg-slate-800/60 ${drag === i ? 'opacity-50' : ''}`}>
            <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-400" aria-hidden="true" />
            <span className="w-5 shrink-0 text-right text-xs tabular-nums text-slate-400">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">{byKey.get(k).label}</span>
            <button className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${byKey.get(k).label} up`}><ArrowUp className="h-3.5 w-3.5" /></button>
            <button className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700" disabled={i === visible.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${byKey.get(k).label} down`}><ArrowDown className="h-3.5 w-3.5" /></button>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** What the PDF holds and in which order. */
function PdfParts({ value, onChange }) {
  const move = (i, to) => {
    if (to < 0 || to >= value.length) return
    const next = [...value]
    const [x] = next.splice(i, 1)
    next.splice(to, 0, x)
    onChange(next)
  }
  return (
    <div>
      <ol className="space-y-1">
        {value.map(([k, on], i) => (
          <li key={k} className="flex items-center gap-2 rounded-md bg-slate-50 py-1 pl-2 pr-1 text-sm dark:bg-slate-800/60">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-indigo-600" checked={on} aria-label={`Include ${PDF_PARTS[k]}`}
              onChange={() => onChange(value.map(([kk, o]) => [kk, kk === k ? !o : o]))} />
            <span className={`min-w-0 flex-1 truncate ${on ? '' : 'text-slate-400 line-through'}`}>{PDF_PARTS[k]}</span>
            <button className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${PDF_PARTS[k]} up`}><ArrowUp className="h-3.5 w-3.5" /></button>
            <button className="rounded p-1 text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700" disabled={i === value.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${PDF_PARTS[k]} down`}><ArrowDown className="h-3.5 w-3.5" /></button>
          </li>
        ))}
      </ol>
      <p className="mt-1.5 text-xs text-slate-500">Very wide tables print in column sets, each repeating the first column. The chart prints as it is on screen (hide it there to leave it out).</p>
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
        <p className="text-xs text-slate-500">
          {outline ? 'The first column names each project, PO, line and person; parent rows add up what is under them.' : 'Each row repeats its project and PO details, ready for filtering in Excel.'}
        </p>
        <button className="shrink-0 text-xs font-medium text-indigo-600 hover:underline dark:text-cyan-300" onClick={() => set({ columns: ds.defaultColumns })}>Reset</button>
      </div>
      <div className="mt-1.5 max-h-[26rem] space-y-3 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-700">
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

/** People with no running PO, and the groups made of them. */
const NO_PO_ROW = '[&>td:first-child]:shadow-[inset_3px_0_0_#d97706]'
const NO_PO_VALUES = ['No PO yet', 'PO ended']

const KIND_ICON = { columns: Columns3, bars: ChartBar, stacked: ChartColumnStacked, lines: LineChart, area: ChartArea, share: AlignLeft, split: SquareSplitHorizontal }

function Result({ result, loading, onExport, exporting, dataset, groupBy, sort, onSort, chartRef }) {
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

  // lines and area only over time; stacked once two measures are shown
  const kinds = CHART_KINDS.filter((k) => !k.needs || (k.needs === 'time' ? timeSeries : (chart?.series.length || 0) > 1))
  const shownKind = kinds.some((k) => k.key === kind) ? kind : 'columns'
  const oneMeasure = ['share', 'split', 'area'].includes(shownKind)
  const fmt = (v) => fmtValue(v, chart?.type || 'int')
  // the chart as it is on screen goes into the PDF; hidden here, it stays out of the PDF too
  useEffect(() => {
    if (!chartRef) return
    chartRef.current = showChart && chart && chart.categories.length ? {
      kind: shownKind, type: chart.type || 'int',
      title: (oneMeasure ? chart.series.slice(0, 1) : chart.series.slice(0, 3)).map((s) => s.label).join(', '),
      categories: chart.categories.map((c) => String(c ?? '')),
      series: (oneMeasure ? chart.series.slice(0, 1) : chart.series.slice(0, 3)).map((s) => ({ label: s.label, values: s.values.map((v) => Number(v) || 0) })),
    } : null
  }, [chart, shownKind, showChart, oneMeasure, chartRef])
  const wide = (c) => ['names', 'description', 'item'].includes(c.key)
  const wideClass = 'min-w-[11rem] max-w-[28rem] whitespace-normal break-words sm:min-w-[14rem]'
  // the first column of the organized layout: wide enough that names rarely wrap, and when they do, under the text, not the arrow
  const itemClass = 'min-w-[14rem] max-w-[40rem] whitespace-normal sm:min-w-[28rem]'

  // the table full screen: Esc or the button brings it back
  const [full, setFull] = useState(false)
  useEffect(() => {
    if (!full) return
    const key = (e) => e.key === 'Escape' && setFull(false)
    window.addEventListener('keydown', key)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = overflow }
  }, [full])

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
            {/* chart type on one row, what to show on the next; both wrap instead of sliding off the screen */}
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <div className="basis-full">
                <div className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800" role="group" aria-label="Chart type">
                  {kinds.map(({ key: k, label: l }) => {
                    const Icon = KIND_ICON[k]
                    return <button key={k} onClick={() => setKind(k)} aria-pressed={shownKind === k} className={`flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 font-semibold ${shownKind === k ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}><Icon className="h-3.5 w-3.5" />{l}</button>
                  })}
                </div>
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
                <div className="flex basis-full flex-wrap items-center gap-1.5">
                  <span className="shrink-0 text-slate-500">Show<span className="hidden sm:inline"> (up to 3, same unit)</span>:</span>
                  {numeric.map((c) => (
                    <label key={c.key} className={`flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 ring-1 ${metrics.includes(c.key) ? 'bg-indigo-50 font-semibold text-indigo-800 ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-200 dark:ring-indigo-400/30' : 'text-slate-600 ring-slate-200 dark:text-slate-300 dark:ring-slate-700'}`}>
                      <input type="checkbox" className="h-3.5 w-3.5 accent-indigo-600" checked={metrics.includes(c.key)} onChange={() => pick(c.key)} />{c.label}
                    </label>
                  ))}
                </div>
              )}
            </div>
            <ReportChart kind={shownKind} title={result.title} categories={chart.categories}
              series={oneMeasure ? chart.series.slice(0, 1) : chart.series} format={fmt} shortFormat={short} />
            {oneMeasure && chart.series.length > 1 && <p className="mt-2 text-xs text-slate-500">{CHART_KINDS.find((k) => k.key === shownKind)?.label} shows the first measure only ({chart.series[0].label}).</p>}
          </>
        )}
      </div>

      <div className={full ? 'fixed inset-0 z-50 flex flex-col bg-white dark:bg-surface-card' : 'card overflow-hidden'}
        role={full ? 'dialog' : undefined} aria-modal={full || undefined} aria-label={full ? `${result.title}: table` : undefined}>
        {full && (
          <div className="flex items-start gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800 sm:px-6">
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">{result.title}{loading && <Spinner className="ml-2 inline h-3.5 w-3.5" />}</h2>
              <p className="text-xs text-slate-500">{result.subtitle} · {result.rows.length} row{result.rows.length === 1 ? '' : 's'}</p>
            </div>
            <button className="btn-secondary" onClick={() => onExport('pdf')} disabled={!!exporting}>{exporting === 'pdf' ? <Spinner className="h-4 w-4" /> : <FileText className="h-4 w-4" />}PDF</button>
            <button className="btn-primary" onClick={() => onExport('xlsx')} disabled={!!exporting}>{exporting === 'xlsx' ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" />}Excel</button>
          </div>
        )}
        {(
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
            <button className="ml-auto flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#4e5058]/30"
              onClick={() => setFull((f) => !f)} title={full ? 'Back to the normal view (Esc)' : 'Show the table full screen'}>
              {full ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}{full ? 'Exit full screen' : 'Full screen'}
            </button>
          </div>
        )}
        {cards ? (
          <div className={full ? 'min-h-0 flex-1 overflow-auto' : ''}>
            <ResultCards result={result} visible={visible} outline={outline} collapsed={collapsed} toggleRow={toggleRow} dataset={dataset} groupBy={groupBy} />
          </div>
        ) : (
        <div className={full ? 'min-h-0 flex-1 overflow-auto' : 'max-h-[36rem] overflow-auto'}>
          <table className="min-w-full text-sm">
            <thead className="sticky top-0 z-10 bg-white dark:bg-surface-card">
              <tr>{result.columns.map((c) => {
                const on = sort?.by === c.key
                return (
                  <th key={c.key} className={`th whitespace-nowrap ${NUMERIC.includes(c.type) ? 'text-right' : ''}`}
                    aria-sort={on ? (sort.dir === 'desc' ? 'descending' : 'ascending') : undefined}>
                    {onSort ? (
                      <button className={`inline-flex items-center gap-1 hover:text-indigo-700 dark:hover:text-cyan-300 ${on ? 'text-indigo-700 dark:text-cyan-300' : ''}`}
                        onClick={() => onSort(c.key)} title={on ? (sort.dir === 'asc' ? 'Sorted low to high: click for high to low' : 'Sorted high to low: click for the report’s own order') : `Sort by ${c.label}`}>
                        {c.label}{on && (sort.dir === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                      </button>
                    ) : c.label}
                  </th>
                )
              })}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visible.map(([r, i, hasKids]) => {
                const lv = outline ? r._level : -1
                const folded = collapsed.has(i)
                return (
                  <tr key={i} className={`${outline ? LEVEL_ROW[lv] || '' : ''} ${r._noPo ? NO_PO_ROW : ''} ${hasKids ? 'cursor-pointer' : ''} hover:bg-slate-100/70 dark:hover:bg-slate-800/60`}
                    onClick={hasKids ? () => toggleRow(i) : undefined} title={hasKids ? (folded ? 'Show the rows under it' : 'Fold the rows under it') : undefined}>
                    {result.columns.map((c, ci) => (
                      <td key={c.key} style={outline && ci === 0 ? { paddingLeft: 12 + lv * 18 } : undefined}
                        className={`px-4 py-2 align-top ${NUMERIC.includes(c.type) ? 'whitespace-nowrap text-right tabular-nums' : outline && ci === 0 ? itemClass : wide(c) ? wideClass : 'whitespace-nowrap'}`}>
                        {outline && ci === 0 ? (
                          <span className="flex items-start gap-1">
                            {hasKids
                              ? (folded ? <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" /> : <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />)
                              : <span className="w-3.5 shrink-0" />}
                            <ItemLabel text={r.item} />
                          </span>
                        ) : c.key === 'poState' && NO_PO_VALUES.includes(r.poState) ? <NoPoTag>{r.poState}</NoPoTag> : fmtValue(r[c.key], c.type)}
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
  'working · no po yet': 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
  'working · po ended': 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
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

/** A row's name. Long codes without spaces (ITAI&AUTOMATION…, BI/DWH…) may break after & / . - rather than mid-word. */
function ItemLabel({ text }) {
  const parts = String(text ?? '').split(/(?<=[&/.\-_,:;)+|·])/)
  return <span className="min-w-0 break-words">{parts.map((p, i) => <Fragment key={i}>{p}{i < parts.length - 1 && <wbr />}</Fragment>)}</span>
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
                {r._noPo && !status && <span className="mt-1 block"><NoPoTag>{r.poState || 'No running PO'}</NoPoTag></span>}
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
