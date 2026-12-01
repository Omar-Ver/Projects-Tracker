// Reports: pick a report, a period, a grouping and filters; see the table, chart it, export it, save the setup.
import { useEffect, useMemo, useState } from 'react'
import { BarChart3, Download, Save, Trash2, Table2, LineChart, AlignLeft, Columns3 } from 'lucide-react'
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
const STATUSES = {
  employees: [['', 'Any status'], ['WAITING_TO_JOIN', 'Waiting to join'], ['HIRED', 'Hired'], ['RESIGNING', 'Resigning'], ['RESIGNED', 'Resigned']],
  pos: [['', 'Any status'], ['ACTIVE', 'Active'], ['CLOSED', 'Closed']],
}

function fmtValue(v, type) {
  if (v === null || v === undefined || v === '') return '—'
  if (type === 'money') return plainAmount(v)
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

export default function Reports() {
  const toast = useToast()
  const [opts, setOpts] = useState(null)
  const [def, setDef] = useState(null)        // the report definition
  const [preset, setPreset] = useState('12m')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState([])
  const [saveName, setSaveName] = useState('')

  const loadSaved = () => api.get('/api/saved-filters?scope=reports').then(setSaved).catch(() => {})
  useEffect(() => {
    api.get('/api/reports/options').then((o) => {
      setOpts(o)
      const [from, to] = presetRange('12m', o.today)
      setDef({ dataset: 'workforce', groupBy: 'month', filter: '', projectId: '', status: '', from, to, columns: [] })
    }).catch((e) => setError(errorText(e)))
    loadSaved()
  }, []) // eslint-disable-line

  const ds = opts?.datasets.find((d) => d.key === def?.dataset)
  const set = (patch) => setDef((d) => ({ ...d, ...patch }))
  const pickDataset = (key) => {
    const d = opts.datasets.find((x) => x.key === key)
    set({ dataset: key, groupBy: d.groupBys[0]?.key || '', filter: d.filters[0]?.key || '', status: '', columns: d.defaultColumns })
  }
  const pickPreset = (key) => {
    setPreset(key)
    const r = presetRange(key, opts.today)
    if (r) set({ from: r[0], to: r[1] })
  }

  // run whenever the definition settles
  const body = useMemo(() => def && ({ ...def, projectId: def.projectId ? Number(def.projectId) : null, groupBy: def.groupBy || null,
    filter: def.filter || null, status: def.status || null, columns: def.columns?.length ? def.columns : null }), [def])
  const debounced = useDebounced(body, 300)
  useEffect(() => {
    if (!debounced) return
    let cancel = false
    setLoading(true); setError(null)
    api.post('/api/reports/run', debounced).then((r) => !cancel && setResult(r))
      .catch((e) => !cancel && setError(errorText(e))).finally(() => !cancel && setLoading(false))
    return () => { cancel = true }
  }, [debounced])

  const exportXlsx = async () => {
    try { await api.download('/api/reports/export', body) } catch (e) { toast.error('Could not export', errorText(e)) }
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
      <PageHeader eyebrow="Analysis" title="Reports" subtitle="Build a report, chart it and export it to Excel. Save the setups you use often." />
      <div className="grid gap-5 xl:grid-cols-[22rem_1fr]">
        {/* ---------------- builder */}
        <aside className="card h-fit space-y-4 p-4">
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
            <Field label="Group by">
              <select className="input" value={def.groupBy} onChange={(e) => set({ groupBy: e.target.value })}>
                {ds.groupBys.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
              </select>
            </Field>
          )}
          {ds?.filters.length > 0 && (
            <Field label="Who / which">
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
            <Field label="Status">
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
              <input className="input" maxLength={80} placeholder="Name this report…" value={saveName} onChange={(e) => setSaveName(e.target.value)} />
              <button className="btn-secondary shrink-0" onClick={saveSetup}><Save className="h-4 w-4" />Save</button>
            </div>
          </div>
        </aside>

        {/* ---------------- result */}
        <section className="min-w-0 space-y-5">
          {error && <div className="card p-4 text-sm text-rose-600">{error}</div>}
          {result && <Result result={result} loading={loading} onExport={exportXlsx} dataset={def.dataset} groupBy={def.groupBy} />}
          {!result && !error && <div className="flex justify-center p-16"><Spinner /></div>}
        </section>
      </div>
    </div>
  )
}

function Result({ result, loading, onExport, dataset, groupBy }) {
  const numeric = result.columns.filter((c) => ['money', 'int', 'pct'].includes(c.type))
  const textCols = result.columns.filter((c) => c.type === 'text')
  const [showChart, setShowChart] = useState(true)
  const [kind, setKind] = useState('columns')
  const [metrics, setMetrics] = useState([])
  const [countBy, setCountBy] = useState('')
  const timeSeries = (dataset === 'workforce' || dataset === 'billing') && groupBy === 'month'

  // sensible defaults whenever the report's shape changes
  const shape = result.columns.map((c) => c.key).join(',')
  useEffect(() => {
    const prefer = { workforce: ['headcount'], billing: ['amount'], pos: ['people', 'openVacancies'], employees: [] }[dataset] || []
    const first = numeric.filter((c) => prefer.includes(c.key))
    setMetrics((first.length ? first : numeric.slice(0, 1)).map((c) => c.key))
    setKind(timeSeries ? 'lines' : 'columns')
    setCountBy(textCols.find((c) => ['status', 'project', 'team', 'role'].includes(c.key))?.key || textCols[0]?.key || '')
  }, [shape, dataset]) // eslint-disable-line react-hooks/exhaustive-deps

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
    const cat = result.columns[0]
    const cats = result.rows.map((r) => [monthLabel(r[cat.key]),dataset === 'pos' && r.lineNumber ? `L${r.lineNumber}` : null, r.currency && dataset === 'billing' ? r.currency : null].filter(Boolean).join(' · '))
    return { categories: cats, series: metrics.map((k) => ({ key: k, label: numeric.find((c) => c.key === k)?.label || k, values: result.rows.map((r) => Number(r[k]) || 0) })), type: metricType }
  }, [result, metrics, countBy, dataset]) // eslint-disable-line react-hooks/exhaustive-deps

  const kinds = [['columns', 'Columns', Columns3], ...(timeSeries ? [['lines', 'Lines', LineChart]] : []), ['share', 'Share of total', AlignLeft]]
  const fmt = (v) => fmtValue(v, chart?.type || 'int')

  return (
    <>
      <div className="card p-4">
        <div className="mb-3 flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">{result.title}{loading && <Spinner className="ml-2 inline h-3.5 w-3.5" />}</h2>
            <p className="text-xs text-slate-500">{result.subtitle} · {result.rows.length} row{result.rows.length === 1 ? '' : 's'}</p>
          </div>
          <button className="btn-secondary" onClick={() => setShowChart((s) => !s)}>{showChart ? <><Table2 className="h-4 w-4" />Hide chart</> : <><BarChart3 className="h-4 w-4" />Show chart</>}</button>
          <button className="btn-primary" onClick={onExport}><Download className="h-4 w-4" />Export to Excel</button>
        </div>
        {showChart && chart && (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <div className="flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                {kinds.map(([k, l, Icon]) => (
                  <button key={k} onClick={() => setKind(k)} className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${kind === k ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}><Icon className="h-3.5 w-3.5" />{l}</button>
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
                <>
                  <span className="text-slate-500">Show (up to 3, same unit):</span>
                  {numeric.map((c) => (
                    <label key={c.key} className={`flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 ${metrics.includes(c.key) ? 'bg-indigo-50 font-semibold text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-200' : 'text-slate-600 dark:text-slate-300'}`}>
                      <input type="checkbox" className="h-3.5 w-3.5 accent-indigo-600" checked={metrics.includes(c.key)} onChange={() => pick(c.key)} />{c.label}
                    </label>
                  ))}
                </>
              )}
            </div>
            <ReportChart kind={kind === 'share' ? 'share' : kind} title={result.title} categories={chart.categories}
              series={kind === 'share' ? chart.series.slice(0, 1) : chart.series} format={fmt} shortFormat={short} />
            {kind === 'share' && chart.series.length > 1 && <p className="mt-2 text-xs text-slate-500">Share of total shows the first measure only ({chart.series[0].label}).</p>}
          </>
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="max-h-[32rem] overflow-auto">
          <table className="min-w-full text-sm">
            <thead className="sticky top-0 bg-white dark:bg-[#0f1b30]">
              <tr>{result.columns.map((c) => <th key={c.key} className={`th whitespace-nowrap ${['money', 'int', 'pct'].includes(c.type) ? 'text-right' : ''}`}>{c.label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {result.rows.map((r, i) => (
                <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  {result.columns.map((c) => <td key={c.key} className={`whitespace-nowrap px-4 py-2 ${['money', 'int', 'pct'].includes(c.type) ? 'text-right tabular-nums' : ''}`}>{fmtValue(r[c.key], c.type)}</td>)}
                </tr>
              ))}
              {!result.rows.length && <tr><td className="px-4 py-8 text-center text-slate-500" colSpan={result.columns.length}>No rows for these settings.</td></tr>}
            </tbody>
            {result.totals && Object.keys(result.totals).length > 0 && result.rows.length > 0 && (
              <tfoot className="sticky bottom-0 bg-slate-50 font-semibold dark:bg-slate-900">
                <tr>{result.columns.map((c, i) => <td key={c.key} className={`whitespace-nowrap px-4 py-2 ${['money', 'int', 'pct'].includes(c.type) ? 'text-right tabular-nums' : ''}`}>
                  {c.key in result.totals ? fmtValue(result.totals[c.key], c.type) : i === 0 ? 'Total' : ''}</td>)}</tr>
              </tfoot>
            )}
          </table>
        </div>
        {result.notes.length > 0 && <ul className="space-y-1 border-t border-slate-100 p-4 text-xs text-slate-500 dark:border-slate-800">{result.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      </div>
    </>
  )
}
