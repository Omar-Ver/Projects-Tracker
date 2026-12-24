import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarRange, FileDown, FolderKanban, Plus, Search, SlidersHorizontal } from 'lucide-react'
import { lazy } from '../lib/lazy'
import Deferred from '../lib/Deferred'
import { api, errorText, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, defaultCurrency } from '../format'
import { ConfirmDialog, MultiSelect, useDebounced } from '../components/ui'
import { NOTIFICATIONS_CHANGED } from '../components/useActions'
import SavedFilters from '../components/SavedFilters'
import PeriodReview, { PeriodPicker, periodLabel, periodRange } from '../components/PeriodReview'
import { FilterField, FilterTags, FiltersButton, someOf } from './employees/FilterBar'
import Attention from './dashboard/Attention'
import RevenueCard, { useMoney } from './dashboard/RevenueCard'
import { BudgetCard, MarginCard, TeamCard, UpcomingCard } from './dashboard/SideCards'
import PoTables from './dashboard/PoTables'
import { DEFAULT_LAYOUT, SPAN, loadLayout, spans } from './dashboard/layout'
import { muted, plural } from './dashboard/parts'

// the project and PO forms: downloaded the first time they are opened
const ProjectModal = lazy(() => import('../components/po-parts/PoForms'), 'ProjectModal')
const NewPoModal = lazy(() => import('../components/po-parts/PoForms'), 'NewPoModal')
const Customise = lazy(() => import('./dashboard/Customise'))

// period: '' | Q1..Q4 (of periodYear) | custom (periodFrom–periodTo): kept with the filters, so a saved filter keeps it too
const EMPTY_FILTERS = { q: '', clients: [], poNumbers: [], projects: [], lineItem: '', employeeId: '', statuses: [], spocs: [], period: '', periodYear: '', periodFrom: '', periodTo: '' }
const STATUS_OPTIONS = [
  { value: 'HIRED', label: 'Hired' }, { value: 'RESIGNING', label: 'Resigning' },
  { value: 'RESIGNED', label: 'Resigned' }, { value: 'VACANT', label: 'Open vacancy' },
]
/** Accept filters saved by older versions (single values) as well as the current arrays. */
const normalize = (f) => ({
  ...EMPTY_FILTERS, ...f,
  poNumbers: f.poNumbers || (f.poNumber ? [f.poNumber] : []),
  projects: f.projects || (f.project ? [f.project] : []),
  statuses: f.statuses || (f.status ? [f.status] : []),
  spocs: f.spocs || [],
  clients: f.clients || [],
})
/** The filters as the server takes them. */
const asParams = (f) => ({
  q: f.q.trim(), lineItem: f.lineItem.trim(), employeeId: f.employeeId.trim(), poNumber: f.poNumbers.join(','), project: f.projects.join(','),
  status: f.statuses.join(','), spoc: f.spocs.join(','), client: f.clients.join(','),
})

/** The top bar's height: taller while acting for someone else, or with the festive lights under it. */
function useTopBar() {
  const [h, setH] = useState(68)
  useEffect(() => {
    const bar = document.getElementById('top-bar')
    if (!bar) return undefined
    const watch = new ResizeObserver(() => setH(bar.offsetHeight))
    watch.observe(bar)
    return () => watch.disconnect()
  }, [])
  return h
}

export default function Dashboard() {
  const { version, refresh, date } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const [editProject, setEditProject] = useState(null)
  const [deleteProject, setDeleteProject] = useState(null)
  const [busy, setBusy] = useState(false)
  const [showPo, setShowPo] = useState(false)
  const [showProject, setShowProject] = useState(false)
  const [customise, setCustomise] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [review, setReview] = useState(false)
  const [open, setOpen] = useState({})   // unfolded rows of the tables
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const debounced = useDebounced(filters, 250)
  const params = useMemo(() => asParams(debounced), [debounced])
  const query = JSON.stringify(params)

  // the user's own arrangement, and the saved view it opens on: read before anything else is loaded
  const [layout, setLayout] = useState(null)
  useEffect(() => {
    let off = false
    loadLayout().then(async (l) => {
      if (l.view) {
        const v = (await api.get('/api/saved-filters?scope=dashboard').catch(() => [])).find((x) => x.id === l.view)
        try { if (v && !off) setFilters(normalize(JSON.parse(v.filters))) } catch { /* damaged: open on everything */ }
      }
      if (!off) setLayout(l)
    })
    return () => { off = true }
  }, [])
  // wait for the opening view to reach the (delayed) filters, so everything isn't loaded twice
  const [ready, setReady] = useState(false)
  useEffect(() => { if (layout && debounced === filters) setReady(true) }, [layout, debounced, filters])

  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  useEffect(() => {
    if (!ready) return undefined
    const stop = new AbortController()   // the filters changed again: the earlier answer isn't wanted any more
    setLoading(true)
    api.get('/api/dashboard' + qs(params), { signal: stop.signal })
      .then((d) => { setData(d); setError(null) })
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoading(false))
    return () => stop.abort()
  }, [query, version, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // what needs attention, dates ahead, run-out dates and empty seats: part of the summary permission
  const summary = can.see.dashSummary
  const [overview, setOverview] = useState(null)
  // an alert was put away, given to someone or marked as done (here or in the bell)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const f = () => setTick((t) => t + 1)
    window.addEventListener(NOTIFICATIONS_CHANGED, f)
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, f)
  }, [])
  useEffect(() => {
    if (!summary || !ready) return undefined
    let cancel = false
    api.get('/api/dashboard/overview' + qs(params)).then((o) => { if (!cancel) setOverview(o) }).catch((e) => !cancel && setError(errorText(e)))
    return () => { cancel = true }
  }, [query, version, tick, summary, ready, date?.systemDate]) // eslint-disable-line react-hooks/exhaustive-deps

  // the revenue card opens on the current (system) month
  const thisMonth = date?.systemDate.slice(0, 7)
  const [view, setView] = useState('m')
  const [at, setAt] = useState('')
  useEffect(() => { if (thisMonth) setAt((a) => a || thisMonth) }, [thisMonth])
  const [moneyTick, setMoneyTick] = useState(0)
  const money = useMoney(params, at ? Number(at.slice(0, 4)) : 0, `${version}/${date?.systemDate}/${moneyTick}`, summary && ready)
  // each person of the month and the margin over the PO period: only with "Net revenue & margin"
  const [net, setNet] = useState(null)
  const seesNet = summary && !!can.see.netRevenue
  useEffect(() => {
    if (!seesNet || !at || !ready) return undefined
    let cancel = false
    api.get('/api/dashboard/net-revenue' + qs({ ...params, month: at })).then((n) => { if (!cancel) setNet(n) }).catch(() => !cancel && setNet(null))
    return () => { cancel = true }
  }, [query, version, seesNet, at, ready, date?.systemDate]) // eslint-disable-line react-hooks/exhaustive-deps

  const barHeight = useTopBar()
  const [options, setOptions] = useState({ pos: [], projects: [] })
  useEffect(() => {
    Promise.all([api.get('/api/purchase-orders'), api.get('/api/projects')])
      .then(([pos, projects]) => setOptions({ pos, projects }))
      .catch(() => {})
  }, [version])

  // Drop-down choices narrow each other: each lists what the lines matching the *other* filters have (worked out by the
  // server, with the same rules as the figures), e.g. picking a SPOC leaves only that SPOC's POs, projects and statuses.
  // Anything already picked stays in its list so it can be unticked.
  const dropdowns = useMemo(() => {
    const f = data?.facets || { poNumbers: [], projects: [], spocs: [], clients: [], statuses: [] }
    const poHint = (n) => { const p = options.pos.find((x) => x.poNumber === n); return p ? p.spocName || p.projectName : '' }
    const none = { spocs: 'No SPOC yet', clients: 'No client set' }
    const list = (k, hint = (x) => plural(x.pos, 'PO')) => {
      const label = (v) => (v === 'none' && none[k]) || v
      const all = [...f[k].filter((x) => x.value !== 'none'), ...f[k].filter((x) => x.value === 'none')]
      return [...all.map((x) => ({ value: x.value, label: label(x.value), hint: hint(x) })),
        ...filters[k].filter((v) => !all.some((x) => x.value === v)).map((v) => ({ value: v, label: label(v), hint: 'no match' }))]
    }
    return {
      poNumbers: list('poNumbers', (x) => poHint(x.value)), projects: list('projects'), spocs: list('spocs'), clients: list('clients'),
      statuses: STATUS_OPTIONS.filter((s) => filters.statuses.includes(s.value) || f.statuses.some((x) => x.value === s.value))
        .map((s) => ({ ...s, hint: plural(f.statuses.find((x) => x.value === s.value)?.pos || 0, 'PO') })),
    }
  }, [data, options, filters])

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }))
  const setList = (k) => (v) => setFilters((f) => ({ ...f, [k]: v }))
  const LISTS = [['clients', 'Client', 'All clients'], ['projects', 'Project', 'All projects'], ['poNumbers', 'PO number', 'All PO numbers'], ['spocs', 'Client SPOC', 'All SPOCs'], ['statuses', 'Status', 'Any status']]
  const active = [
    ...LISTS.filter(([k]) => filters[k].length).map(([k, label]) => ({ key: k, label, value: someOf(filters[k].map((v) => dropdowns[k].find((o) => o.value === v)?.label || v)), clear: () => setList(k)([]) })),
    ...[['lineItem', 'Line item'], ['employeeId', 'Employee ID']].filter(([k]) => filters[k].trim()).map(([k, label]) => ({ key: k, label, value: filters[k], clear: () => setList(k)('') })),
  ]
  // the period only opens the review; it filters nothing
  const clear = () => setFilters((f) => ({ ...EMPTY_FILTERS, period: f.period, periodYear: f.periodYear, periodFrom: f.periodFrom, periodTo: f.periodTo }))
  const range = periodRange(debounced, date?.systemDate)
  const reviewing = review || !!filters.period

  const currencies = [...new Set((data?.purchaseOrders || []).map((p) => p.currency).filter(Boolean))]
  const unit = currencies.length === 1 ? currencies[0] : defaultCurrency()

  const removeProject = async () => {
    setBusy(true)
    try {
      await api.del(`/api/projects/${deleteProject.id}`)
      toast.success('Project deleted', deleteProject.name)
      setDeleteProject(null)
      refresh()
    } catch (e) { toast.error('Could not delete project', errorText(e)) } finally { setBusy(false) }
  }
  const exportPdf = async () => {
    setExporting(true)
    try { await api.download('/api/dashboard/report.pdf' + qs({ ...asParams(filters), view, month: at })) }
    catch (e) { toast.error('Could not make the PDF', errorText(e)) } finally { setExporting(false) }
  }
  const toggleRow = useCallback((k, to) => setOpen((o) => ({ ...o, [k]: to ?? !o[k] })), [])

  // the cards this user may see, in their own order
  const cards = {
    attention: summary && (() => <Attention alerts={overview?.alerts} today={overview?.today} />),
    revenue: summary && at && ((c) => <RevenueCard className={c} money={money} net={net} view={view} at={at} onView={setView} onAt={setAt} thisMonth={thisMonth} seesPeople={seesNet && !!can.see.netPeople} onChanged={() => setMoneyTick((t) => t + 1)} />),
    budget: summary && ((c) => <BudgetCard className={c} data={data} runOuts={overview?.runOuts} cur={unit} />),
    team: summary && ((c) => <TeamCard className={c} data={data} seats={overview?.seats} />),
    margin: seesNet && ((c) => <MarginCard className={c} period={net?.period} />),
    upcoming: summary && ((c) => <UpcomingCard className={c} list={overview?.upcoming} today={overview?.today} />),
    table: (can.see.dashProjects || can.see.dashPos) && ((c) => <PoTables className={c} data={data} loading={loading} runOuts={overview?.runOuts} today={date?.systemDate || ''} unit={unit}
      filtered={!!data?.filtered} fullPos={options.pos} projects={options.projects} open={open} onToggle={toggleRow} onEditProject={setEditProject} onDeleteProject={setDeleteProject} onChanged={refresh} />),
  }
  const mine = layout || DEFAULT_LAYOUT
  const available = mine.order.filter((k) => cards[k])
  const shown = available.filter((k) => !mine.hidden.includes(k))
  const span = spans(shown)

  return (
    <div className="mx-auto max-w-[1440px]">
      <header className="mb-5 flex flex-wrap items-end gap-2.5">
        <div className="min-w-[14rem] flex-1">
          <h1 className="text-2xl font-bold tracking-tight">Dashboard</h1>
          <p className={`mt-0.5 text-[13px] ${muted}`}>{data ? `As of ${fmtDate(data.systemDate)} · ${plural(data.totals.poCount, 'PO')}${currencies.length ? ` in ${currencies.join(', ')}` : ''}${data.filtered ? ` · ${plural(data.totals.lineItemCount, 'matching line')}` : ''}` : 'Loading…'}</p>
        </div>
        {summary && <button className="btn-secondary" onClick={exportPdf} disabled={exporting || !data} title="This page on one sheet, with the filters you set"><FileDown className="h-4 w-4" />{exporting ? 'Preparing…' : <span>PDF<span className="hidden sm:inline"> report</span></span>}</button>}
        {can.projects && <button className="btn-secondary" onClick={() => setShowProject(true)}><FolderKanban className="h-4 w-4" />New project</button>}
        {can.po.edit && <button className="btn-primary" onClick={() => setShowPo(true)}><Plus className="h-4 w-4" />New PO</button>}
      </header>

      {/* stays under the top bar while scrolling; the strip above it hides what passes behind */}
      <div style={{ '--under': `${barHeight + 8}px` }} className="card z-20 mb-3.5 p-2.5 before:absolute before:inset-x-0 before:-top-[11px] before:h-2.5 before:bg-[#F4F7FA] md:sticky md:top-[var(--under)] dark:before:bg-surface-page">
        <div className="relative grid grid-cols-2 gap-2 md:flex md:flex-wrap">
          <div className="relative col-span-2 min-w-0 md:min-w-[15rem] md:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input h-[38px] !pl-9" aria-label="Search" placeholder="Search PO, project, client, line item or person…" value={filters.q} onChange={set('q')} />
          </div>
          <FiltersButton active={active} onClear={clear} place="inset-x-0 mt-2">
            <div className="grid gap-3 sm:grid-cols-2">
              {LISTS.map(([k, label, all]) => <FilterField key={k} label={label}><MultiSelect label={label} allLabel={all} value={filters[k]} onChange={setList(k)} options={dropdowns[k]} /></FilterField>)}
              <FilterField label="Line item"><input className="input" aria-label="Line item" placeholder="e.g. 10" value={filters.lineItem} onChange={set('lineItem')} /></FilterField>
              <FilterField label="Employee ID"><input className="input" aria-label="Employee ID" placeholder="e.g. EMP-1001" value={filters.employeeId} onChange={set('employeeId')} /></FilterField>
            </div>
          </FiltersButton>
          <button type="button" aria-expanded={reviewing} onClick={() => { if (reviewing) { setReview(false); setFilters((f) => ({ ...f, period: '' })) } else setReview(true) }}
            className={`btn-secondary flex-1 md:flex-none ${reviewing ? '!border-indigo-400 !bg-indigo-50 !text-indigo-700 dark:!border-cyan-400/50 dark:!bg-cyan-400/10 dark:!text-cyan-300' : ''}`}><CalendarRange className="h-4 w-4" />Period review</button>
          <SavedFilters scope="dashboard" current={filters} active={active.length > 0 || !!filters.q.trim() || !!filters.period} onApply={(f) => setFilters(normalize(f))} />
          <button type="button" className="btn-secondary flex-1 md:flex-none" onClick={() => setCustomise(true)} title="Show, hide and order the cards"><SlidersHorizontal className="h-4 w-4 rotate-90" />Customise</button>
        </div>
        <FilterTags active={active} onClear={clear} className="px-1 pt-2.5" />
      </div>

      {error && <div className="card mb-3.5 border-rose-300 p-4 text-sm text-rose-600 dark:border-rose-500/40" role="alert">{error}</div>}

      {reviewing && (
        <div className="card mb-3.5 space-y-5 p-5">
          <PeriodPicker filters={filters} onChange={setFilters} today={date?.systemDate} />
          {range ? <PeriodReview from={range[0]} to={range[1]} label={periodLabel(debounced, date?.systemDate)} projects={debounced.projects} version={version} />
            : <p className={`text-sm ${muted}`}>Pick a quarter or your own dates to see who joined and left, and which POs and positions changed.</p>}
        </div>
      )}

      {summary && currencies.length > 1 && (
        <p className="mb-3.5 rounded-xl bg-amber-50 px-4 py-2.5 text-[13px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          These POs use different currencies ({currencies.join(', ')}). The PO budget and the table totals add the amounts as they are, without conversion. Filter by project or PO for exact figures.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-12">
        {layout && shown.map((k) => <div key={k} className={`min-w-0 ${SPAN[span[k]]}`}>{cards[k]('h-full')}</div>)}
      </div>
      {layout && available.length > 0 && shown.length === 0 && <p className={`card p-6 text-sm ${muted}`}>Every card is hidden. Choose Customise to show some again.</p>}
      {data && available.length === 0 && (
        <p className={`card p-6 text-sm ${muted}`}>Your role doesn&apos;t include any part of the Dashboard yet (Summary, By project, Purchase orders). Ask an administrator to tick the ones you need.</p>
      )}

      {customise && <Deferred open><Customise layout={mine} available={available} onClose={() => setCustomise(false)} onSaved={(l) => { setLayout(l); setCustomise(false) }} /></Deferred>}
      <Deferred open={showProject}><ProjectModal open={showProject} onClose={() => setShowProject(false)} onSaved={refresh} /></Deferred>
      <Deferred open={!!editProject}><ProjectModal open={!!editProject} project={editProject} onClose={() => setEditProject(null)} onSaved={refresh} /></Deferred>
      <ConfirmDialog open={!!deleteProject} onClose={() => setDeleteProject(null)} onConfirm={removeProject} busy={busy} title="Delete project?" confirmLabel="Delete project">
        <p>Delete <b>{deleteProject?.name}</b>? This only works when the project has no purchase orders.</p>
      </ConfirmDialog>
      <Deferred open={showPo}><NewPoModal open={showPo} onClose={() => setShowPo(false)} projects={options.projects} onCreated={refresh} /></Deferred>
    </div>
  )
}
