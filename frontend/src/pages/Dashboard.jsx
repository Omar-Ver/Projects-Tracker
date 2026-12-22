import { useEffect, useMemo, useState } from 'react'
import { lazy } from '../lib/lazy'
import Deferred from '../lib/Deferred'
import { Link } from 'react-router-dom'
import {
  Search, Wallet, TrendingUp, PiggyBank, Users, UserMinus, Briefcase, FolderKanban, ChevronDown, ChevronRight,
  Plus, X, FilterX, CircleDollarSign, Trash2, Pencil, Lock, Unlock, Receipt, AlertTriangle, Building2, CalendarRange,
  Scale,
} from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { money, fmtDate, defaultCurrency, compactNumber, plainAmount } from '../format'
import { ConfirmDialog, Empty, IconButton, KpiCard, MultiSelect, PageHeader, ProgressBar, useDebounced, TableSkeleton } from '../components/ui'
import SavedFilters from '../components/SavedFilters'
import { useActions } from '../components/useActions'
import { People } from '../components/po-parts/bits'
import { PoCard } from '../components/po'

// the project and PO forms: downloaded the first time they are opened
const ActionCenter = lazy(() => import('../components/ActionCenter'))
const ProjectModal = lazy(() => import('../components/po-parts/PoForms'), 'ProjectModal')
const NewPoModal = lazy(() => import('../components/po-parts/PoForms'), 'NewPoModal')
import PeriodReview, { PeriodPicker, periodLabel, periodRange } from '../components/PeriodReview'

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

export default function Dashboard() {
  const { version, refresh, date } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const [editProject, setEditProject] = useState(null)
  const [deleteProject, setDeleteProject] = useState(null)
  const [busy, setBusy] = useState(false)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const debounced = useDebounced(filters, 250)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [options, setOptions] = useState({ pos: [], projects: [] })
  const [showPo, setShowPo] = useState(false)
  const [showProject, setShowProject] = useState(false)
  const actions = useActions(null)          // line-budget and closed-PO alerts
  const [actionsOpen, setActionsOpen] = useState(false)

  // Revenue month: always opens on the current (system) month.
  const [month, setMonth] = useState('')
  useEffect(() => { if (date && !month) setMonth(date.systemDate.slice(0, 7)) }, [date]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancel = false
    setLoading(true)
    api.get('/api/dashboard' + qs({
      q: debounced.q, lineItem: debounced.lineItem, employeeId: debounced.employeeId,
      poNumber: debounced.poNumbers.join(','), project: debounced.projects.join(','), status: debounced.statuses.join(','), spoc: debounced.spocs.join(','), month,
      client: debounced.clients.join(','),
    }))
      .then((d) => { if (!cancel) { setData(d); setError(null) } })
      .catch((e) => !cancel && setError(e.message))
      .finally(() => !cancel && setLoading(false))
    return () => { cancel = true }
  }, [debounced, version, month])

  // Revenue for the year so far (January to this month), same filters; only for those who see the revenue card
  const [yearRev, setYearRev] = useState(null)
  const seesRevenue = data ? data.revenue != null : false
  useEffect(() => {
    if (!seesRevenue) return undefined
    let cancel = false
    api.get('/api/dashboard/revenue-year' + qs({
      q: debounced.q, lineItem: debounced.lineItem, employeeId: debounced.employeeId,
      poNumber: debounced.poNumbers.join(','), project: debounced.projects.join(','), status: debounced.statuses.join(','),
      spoc: debounced.spocs.join(','), client: debounced.clients.join(','),
    })).then((y) => { if (!cancel) setYearRev(y) }).catch(() => !cancel && setYearRev(null))
    return () => { cancel = true }
  }, [debounced, version, seesRevenue, date?.systemDate]) // eslint-disable-line react-hooks/exhaustive-deps

  // Revenue after salaries for the revenue card's month: only for people with "Net revenue & margin" ticked
  const [netRev, setNetRev] = useState(null)
  const seesNet = seesRevenue && !!can.see?.netRevenue
  useEffect(() => {
    if (!seesNet) { setNetRev(null); return undefined }
    let cancel = false
    api.get('/api/dashboard/net-revenue' + qs({
      q: debounced.q, lineItem: debounced.lineItem, employeeId: debounced.employeeId,
      poNumber: debounced.poNumbers.join(','), project: debounced.projects.join(','), status: debounced.statuses.join(','),
      spoc: debounced.spocs.join(','), client: debounced.clients.join(','), month,
    })).then((n) => { if (!cancel) setNetRev(n) }).catch(() => !cancel && setNetRev(null))
    return () => { cancel = true }
  }, [debounced, version, seesNet, month, date?.systemDate]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    Promise.all([api.get('/api/purchase-orders'), api.get('/api/projects')])
      .then(([pos, projects]) => setOptions({ pos, projects }))
      .catch(() => {})
  }, [version])

  // Drop-down choices narrow each other: each lists what the lines matching the *other* filters have (worked out by the
  // server, with the same rules as the figures), e.g. picking a SPOC leaves only that SPOC's POs, projects and statuses.
  // Anything already picked stays in its list so it can be unticked.
  const dropdowns = useMemo(() => {
    const f = data?.facets
    const poHint = (n) => { const p = options.pos.find((x) => x.poNumber === n); return p ? p.spocName || p.projectName : '' }
    const count = (n) => `${n} PO${n === 1 ? '' : 's'}`
    const keep = (list, picked) => [...list, ...picked.filter((v) => !list.some((o) => o.value === v)).map((v) => ({ value: v, label: v === 'none' ? 'No SPOC yet' : STATUS_OPTIONS.find((s) => s.value === v)?.label || v, hint: 'no match' }))]
    if (!f) {
      return {
        poNumbers: options.pos.map((p) => ({ value: p.poNumber, label: p.poNumber, hint: p.spocName || p.projectName })),
        projects: options.projects.map((p) => ({ value: p.name, label: p.name })),
        spocs: [...[...new Set(options.pos.map((p) => p.spocName).filter(Boolean))].sort().map((n) => ({ value: n, label: n, hint: count(options.pos.filter((p) => p.spocName === n).length) })),
          { value: 'none', label: 'No SPOC yet', hint: count(options.pos.filter((p) => !p.spocName).length) }],
        statuses: STATUS_OPTIONS,
        clients: [...[...new Set(options.projects.map((p) => (p.clientName || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)).map((n) => ({ value: n, label: n })),
          ...(options.projects.some((p) => !(p.clientName || '').trim()) ? [{ value: 'none', label: 'No client set' }] : [])],
      }
    }
    return {
      poNumbers: keep(f.poNumbers.map((x) => ({ value: x.value, label: x.value, hint: poHint(x.value) })), filters.poNumbers),
      projects: keep(f.projects.map((x) => ({ value: x.value, label: x.value, hint: count(x.pos) })), filters.projects),
      spocs: keep([...f.spocs.filter((x) => x.value !== 'none'), ...f.spocs.filter((x) => x.value === 'none')]
        .map((x) => ({ value: x.value, label: x.value === 'none' ? 'No SPOC yet' : x.value, hint: count(x.pos) })), filters.spocs),
      clients: keep((f.clients || []).map((x) => ({ value: x.value, label: x.value === 'none' ? 'No client set' : x.value, hint: count(x.pos) })), filters.clients)
        .map((o) => (o.value === 'none' ? { ...o, label: 'No client set' } : o)),
      statuses: keep(STATUS_OPTIONS.filter((s) => f.statuses.some((x) => x.value === s.value))
        .map((s) => ({ ...s, hint: count(f.statuses.find((x) => x.value === s.value).pos) })), filters.statuses),
    }
  }, [data, options, filters.poNumbers, filters.projects, filters.spocs, filters.statuses, filters.clients])

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }))
  const setList = (k) => (v) => setFilters((f) => ({ ...f, [k]: v }))
  const active = Object.values(filters).some((v) => (Array.isArray(v) ? v.length : v))
  const range = periodRange(debounced, date?.systemDate)
  const rev = data?.revenue
  const revMonthLabel = rev ? new Date(rev.year, rev.month - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : ''
  const isCurrentMonth = date && month === date.systemDate.slice(0, 7)
  const m = data?.totals?.metrics

  // Totals are shown in the POs' own currency; amounts are never converted between currencies.
  const pos = data?.purchaseOrders || []
  const currencies = [...new Set(pos.map((p) => p.currency).filter(Boolean))]
  const totalCur = currencies.length === 1 ? currencies[0] : undefined
  const unit = totalCur || defaultCurrency()
  // a closed PO's unused value is not "remaining" (the server counts it as 0 until the PO is reopened)
  const closedPos = pos.filter((p) => p.status === 'CLOSED').length
  const closedNote = closedPos ? ` · ${closedPos} closed PO${closedPos === 1 ? '' : 's'} not counted` : ''
  // compact number (e.g. 349.5M) in the card, exact amount on hover
  const amount = (v) => (v == null ? '—' : compactNumber(v))
  const full = (v) => (v == null ? undefined : money(v, totalCur))
  const projectCur = (projectId) => {
    const cs = [...new Set(pos.filter((p) => p.projectId === projectId).map((p) => p.currency))]
    return cs.length === 1 ? cs[0] : undefined
  }

  const removeProject = async () => {
    setBusy(true)
    try {
      await api.del(`/api/projects/${deleteProject.id}`)
      toast.success('Project deleted', deleteProject.name)
      setDeleteProject(null)
      refresh()
    } catch (e) { toast.error('Could not delete project', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <div>
      <PageHeader
        title="PO & Project Dashboard"
        subtitle={data ? `Budget position as of ${fmtDate(data.systemDate)} · utilized = consumed to date, remaining = value − utilized` : 'Loading…'}
        actions={(can.projects || can.po.edit) && <>
          {can.projects && <button className="btn-secondary" onClick={() => setShowProject(true)}><FolderKanban className="h-4 w-4" />New project</button>}
          {can.po.edit && <button className="btn-primary" onClick={() => setShowPo(true)}><Plus className="h-4 w-4" />New PO</button>}
        </>}
      />

      {/* Search + filters */}
      <div className="card relative z-20 mb-6 p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search PO #, project, client, line item, employee ID or name…" value={filters.q} onChange={set('q')} />
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MultiSelect label="Clients" allLabel="All clients" value={filters.clients} onChange={setList('clients')} options={dropdowns.clients} />
          <MultiSelect label="PO numbers" allLabel="All PO numbers" value={filters.poNumbers} onChange={setList('poNumbers')} options={dropdowns.poNumbers} />
          <MultiSelect label="Projects" allLabel="All projects" value={filters.projects} onChange={setList('projects')} options={dropdowns.projects} />
          <MultiSelect label="Client SPOC" allLabel="All SPOCs" value={filters.spocs} onChange={setList('spocs')} options={dropdowns.spocs} />
          <MultiSelect label="Status" allLabel="Any status" value={filters.statuses} onChange={setList('statuses')} options={dropdowns.statuses} />
          <input className="input" placeholder="Line item (e.g. 10)" value={filters.lineItem} onChange={set('lineItem')} />
          <input className="input" placeholder="Employee ID" value={filters.employeeId} onChange={set('employeeId')} />
        </div>
        <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <PeriodPicker filters={filters} onChange={setFilters} today={date?.systemDate} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <SavedFilters scope="dashboard" current={filters} active={active} onApply={(f) => setFilters(normalize(f))} />
          {active && (
            <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setFilters(EMPTY_FILTERS)} title="Clear filters">
              <FilterX className="h-4 w-4" />Clear filters
            </button>
          )}
        </div>
        {data?.filtered && (
          <p className="mt-3 text-xs font-medium text-indigo-600 dark:text-indigo-400">
            Showing {data.totals.lineItemCount} matching line item(s) across {data.totals.poCount} PO(s) — all figures below are recalculated for this selection.
          </p>
        )}
      </div>

      {error && <div className="card mb-6 border-rose-300 p-4 text-sm text-rose-600 dark:border-rose-500/40">{error}</div>}

      {/* the period: what happened in the quarter / days picked above */}
      {range && <PeriodReview from={range[0]} to={range[1]} label={periodLabel(debounced, date?.systemDate)} projects={debounced.projects} version={version} />}

      {/* PO lines that can't carry the coming months at current rates */}
      {actions && (actions.linesShort > 0 || actions.linesLow > 0) && (
        <div className={`mb-6 flex flex-wrap items-center gap-3 rounded-xl border p-4 text-sm ${actions.linesShort > 0
          ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200'
          : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'}`}>
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <p className="min-w-0 flex-1">
            {actions.linesShort > 0 && <><b>{actions.linesShort} PO line{actions.linesShort === 1 ? '' : 's'}</b> can't cover next month's billing. </>}
            {actions.linesLow > 0 && <><b>{actions.linesLow}</b> more {actions.linesLow === 1 ? 'is' : 'are'} running out the month after. </>}
            Action required: raise the line or amend the PO, or re-allocate people.
          </p>
          <button className="btn-secondary shrink-0 px-3 py-1.5 text-xs" onClick={() => setActionsOpen(true)}>Review lines</button>
        </div>
      )}
      {actionsOpen && <Deferred open><ActionCenter open onClose={() => setActionsOpen(false)} /></Deferred>}

      {/* KPI cards (the Dashboard's summary: a permission of its own) */}
      {can.see.dashSummary && <div className={`space-y-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
        {/* Month revenue: opens on the current month, recalculated for the filters above */}
        <div className="card flex flex-col gap-4 border-indigo-200 bg-gradient-to-r from-indigo-950 to-indigo-800 p-5 text-white sm:flex-row sm:items-center dark:border-transparent dark:from-[#4752c4] dark:to-[#5865f2]">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-indigo-200 dark:text-white/80">
              <Receipt className="h-4 w-4" />Revenue · {revMonthLabel || '…'}{isCurrentMonth && <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px]">This month</span>}
            </p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2 font-bold tabular-nums" title={rev ? money(rev.amount, rev.currency || totalCur) : undefined}>
              <span className="text-sm text-indigo-200 dark:text-white/80">{rev?.currency && rev.currency !== 'MIXED' ? rev.currency : unit}</span>
              <span className="break-all text-3xl">{rev ? plainAmount(rev.amount) : '—'}</span>
            </p>
            <p className="mt-1 text-xs text-indigo-200 dark:text-white/80">
              {rev ? `${rev.lines} billable line${rev.lines === 1 ? '' : 's'} · ${rev.employees} employee${rev.employees === 1 ? '' : 's'}${rev.proRated ? ` · ${rev.proRated} pro-rated` : ''}` : ''}
              {rev?.rewards > 0 && ` · incl. ${rev.rewards} one-time reward${rev.rewards === 1 ? '' : 's'} (${plainAmount(rev.rewardAmount)})`}
              {data?.filtered ? ' · for the current filter' : ' · all POs'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <input type="month" className="input h-9 w-auto border-white/20 bg-white/10 text-white [color-scheme:dark]" value={month}
              onChange={(e) => setMonth(e.target.value)} aria-label="Revenue month" />
            {!isCurrentMonth && date && (
              <button className="btn-secondary h-9 px-2.5 text-xs" onClick={() => setMonth(date.systemDate.slice(0, 7))}>This month</button>
            )}
            <Link to="/invoices" className="btn-secondary h-9 px-2.5 text-xs">Invoice</Link>
          </div>
        </div>
        {netRev && <NetRevenueCard n={netRev} filtered={!!data?.filtered} canSeePeople={!!can.see?.netPeople} />}
        {yearRev && <YearRevenueCard y={yearRev} filtered={!!data?.filtered} />}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard icon={Wallet} label="Total PO value" unit={unit} value={amount(m?.totalValue)} title={full(m?.totalValue)} hint={data ? `${data.totals.poCount} POs · ${data.totals.lineItemCount} lines` : ''} />
          <KpiCard icon={TrendingUp} tone="violet" label="Utilized" unit={unit} value={amount(m?.utilized)} title={full(m?.utilized)} hint={m ? `${m.utilizationPct}% of value · billed to date` : ''} />
          <KpiCard icon={CircleDollarSign} tone="sky" label="Committed" unit={unit} value={amount(m?.committed)} title={full(m?.committed)} hint="Utilized + forecast to PO end" />
          <KpiCard icon={PiggyBank} tone={m && Number(m.remaining) < 0 ? 'rose' : 'emerald'} label="Remaining" unit={unit} value={amount(m?.remaining)} title={full(m?.remaining)} hint={m ? (Number(m.remaining) < 0 ? `Over-billed! Value − utilized${closedNote}` : `Value − utilized · ${amount(m.remainingAfterPlan)} after planned billing${closedNote}`) : ''} />
        </div>
        <div className={`grid grid-cols-1 gap-4 ${netRev?.period?.length ? 'sm:grid-cols-2 xl:grid-cols-4' : 'sm:grid-cols-3'}`}>
          {netRev?.period?.length > 0 && <PeriodMarginCard p={netRev.period} amount={amount} />}
          <KpiCard icon={Users} tone="emerald" label="Active employees" value={m?.activeEmployees ?? '—'} hint="Hired and working" />
          <KpiCard icon={UserMinus} tone="amber" label="Resigning" value={m?.resigningEmployees ?? '—'} hint="Last working day set" />
          <KpiCard icon={Briefcase} tone="sky" label="Open vacancies" value={m?.openVacancies ?? '—'} hint={data?.totals?.openWithoutPo ? `Awaiting backfill · ${data.totals.openWithoutPo} without a PO yet` : 'Awaiting backfill'} />
        </div>
      </div>}

      {can.see.dashSummary && currencies.length > 1 && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          These POs use different currencies ({currencies.join(', ')}). Totals add the amounts as they are, without exchange-rate conversion. Filter by project or PO for exact figures.
        </p>
      )}

      {/* Projects (a permission of its own) */}
      {can.see.dashProjects && <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">By project</h2>
        <div className="card overflow-hidden">
          {/* Phones: one card per project instead of a five-column table */}
          <ul className="divide-y divide-slate-100 sm:hidden dark:divide-slate-800">
            {data?.projects.map((p) => {
              const full = options.projects.find((x) => x.id === p.projectId)
              const cur = projectCur(p.projectId)
              return (
                <ProjectMobileRow key={p.projectId} title={p.projectName} m={p.metrics} amt={(v) => money(v, cur)}
                  subtitle={`${p.clientName ? `${p.clientName} · ` : ''}${p.poCount} PO${p.poCount === 1 ? '' : 's'}`}
                  actions={can.projects && <>
                    <IconButton icon={Pencil} label="Edit project" onClick={() => full && setEditProject(full)} />
                    {can.del.projects && <IconButton icon={Trash2} label="Delete project" danger onClick={() => full && setDeleteProject(full)} />}
                  </>} />
              )
            })}
            {data && data.projects.length > 0 && (
              <ProjectMobileRow total title="Overall total" subtitle={`${data.totals.poCount} POs`} m={m} amt={(v) => money(v, totalCur)} />
            )}
          </ul>
          {/* Fixed-width columns that wrap: no sideways scrolling. Amounts in one currency show it once, in the header. */}
          <table className="hidden w-full table-fixed divide-y divide-slate-200 sm:table dark:divide-slate-800">
            <colgroup>
              <col className="w-[26%]" /><col className="w-[17%]" /><col className="w-[21%]" /><col className="w-[19%]" /><col className="w-[17%]" />
            </colgroup>
            <thead><tr>
              <th className="th whitespace-normal">Project</th>
              <th className="th whitespace-normal text-right">PO value{totalCur && <span className="font-normal normal-case"> ({totalCur})</span>}</th>
              <th className="th whitespace-normal">Utilized</th>
              <th className="th whitespace-normal text-right">Remaining</th>
              <th className="th whitespace-normal">People</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data?.projects.map((p) => {
                const full = options.projects.find((x) => x.id === p.projectId)
                const cur = projectCur(p.projectId)
                const amt = (v) => (cur && cur === totalCur ? plainAmount(v) : money(v, cur))
                return (
                  <tr key={p.projectId} className="group align-top hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 text-sm">
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="break-words font-semibold">{p.projectName}</p>
                          <p className="break-words text-xs text-slate-500">{p.clientName}{p.clientName ? ' · ' : ''}{p.poCount} PO{p.poCount === 1 ? '' : 's'}</p>
                        </div>
                        {can.projects && (
                          <div className="flex shrink-0 gap-0.5 opacity-60 group-hover:opacity-100">
                            <IconButton icon={Pencil} label="Edit project" onClick={() => full && setEditProject(full)} />
                            {can.del.projects && <IconButton icon={Trash2} label="Delete project" danger onClick={() => full && setDeleteProject(full)} />}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-sm tabular-nums">{amt(p.metrics.totalValue)}</td>
                    <td className="px-4 py-3 text-sm">
                      <ProgressBar value={p.metrics.utilizationPct} />
                      <p className="mt-1 text-xs tabular-nums text-slate-500">{amt(p.metrics.utilized)} · {p.metrics.utilizationPct}%</p>
                    </td>
                    <td className="px-4 py-3 text-right text-sm tabular-nums">
                      <p className={`font-semibold ${Number(p.metrics.remaining) < 0 ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400'}`} title="PO value − utilized">{amt(p.metrics.remaining)} left</p>
                      <p className={`text-xs ${Number(p.metrics.remainingAfterPlan) < 0 ? 'text-rose-600' : 'text-slate-500'}`} title="Left at the PO end if current staff and open vacancies are billed until then (committed ${amt(p.metrics.committed)})">{amt(p.metrics.remainingAfterPlan)} after planned billing</p>
                    </td>
                    <td className="px-4 py-3 text-sm"><People m={p.metrics} /></td>
                  </tr>
                )
              })}
              {data && data.projects.length > 0 && (
                <tr className="bg-slate-50 align-top font-semibold dark:bg-slate-800/40">
                  <td className="px-4 py-3 text-sm">Overall total<p className="text-xs font-normal text-slate-500">{data.totals.poCount} POs</p></td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums">{totalCur ? plainAmount(m.totalValue) : money(m.totalValue)}</td>
                  <td className="px-4 py-3 text-sm"><ProgressBar value={m.utilizationPct} /><p className="mt-1 text-xs font-normal tabular-nums text-slate-500">{totalCur ? plainAmount(m.utilized) : money(m.utilized)} · {m.utilizationPct}%</p></td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums">
                    <p className={Number(m.remaining) < 0 ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400'}>{totalCur ? plainAmount(m.remaining) : money(m.remaining)} left</p>
                    <p className={`text-xs font-normal ${Number(m.remainingAfterPlan) < 0 ? 'text-rose-600' : 'text-slate-500'}`}>{totalCur ? plainAmount(m.remainingAfterPlan) : money(m.remainingAfterPlan)} after planned billing</p>
                  </td>
                  <td className="px-4 py-3 text-sm font-normal"><People m={m} /></td>
                </tr>
              )}
            </tbody>
          </table>
          {data && data.projects.length === 0 && <Empty icon={Search} title="No matching POs">Try a different search or clear the filters.</Empty>}
          {!data && loading && <TableSkeleton rows={6} cols={6} />}
        </div>
        {can.projects && options.projects.some((p) => p.poCount === 0) && (
          <p className="mt-2 text-xs text-slate-500">
            Projects without POs: {options.projects.filter((p) => p.poCount === 0).map((p, i) => (
              <span key={p.id}>{i > 0 && ', '}
                <button className="font-medium text-indigo-600 hover:underline" onClick={() => setEditProject(p)}>{p.name}</button>
                {can.del.projects && <button className="ml-1 text-rose-500 hover:underline" onClick={() => setDeleteProject(p)}>(delete)</button>}
              </span>
            ))}
          </p>
        )}
      </section>}

      {/* POs (a permission of its own) */}
      {can.see.dashPos && <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Purchase orders & line items</h2>
        <div className="space-y-4">
          {data?.purchaseOrders.map((po) => (
            <PoCard key={po.poId} po={po} expandAll={active} fullPo={options.pos.find((x) => x.id === po.poId)} projects={options.projects} onChanged={refresh} />
          ))}
        </div>
      </section>}
      {data && !can.see.dashSummary && !can.see.dashProjects && !can.see.dashPos && (
        <p className="card p-6 text-sm text-slate-500">Your role doesn't include any part of the Dashboard yet (Summary, By project, Purchase orders). Ask an administrator to tick the ones you need.</p>
      )}

      <Deferred open={showProject}><ProjectModal open={showProject} onClose={() => setShowProject(false)} onSaved={refresh} /></Deferred>
      <Deferred open={!!editProject}><ProjectModal open={!!editProject} project={editProject} onClose={() => setEditProject(null)} onSaved={refresh} /></Deferred>
      <ConfirmDialog open={!!deleteProject} onClose={() => setDeleteProject(null)} onConfirm={removeProject} busy={busy} title="Delete project?" confirmLabel="Delete project">
        <p>Delete <b>{deleteProject?.name}</b>? This only works when the project has no purchase orders.</p>
      </ConfirmDialog>
      <Deferred open={showPo}><NewPoModal open={showPo} onClose={() => setShowPo(false)} projects={options.projects} onCreated={refresh} /></Deferred>
    </div>
  )
}


/** Compact headcount: active · resigning · vacant, with colour only where it matters. */
/** A project (or the overall total) as a card on phones. */
function ProjectMobileRow({ title, subtitle, m, amt, actions, total }) {
  return (
    <li className={`p-4 ${total ? 'bg-slate-50 dark:bg-slate-800/40' : ''}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-words font-semibold">{title}</p>
          <p className="break-words text-xs text-slate-500">{subtitle}</p>
        </div>
        {actions && <div className="flex shrink-0 gap-0.5">{actions}</div>}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">PO value</p>
          <p className="break-words font-semibold tabular-nums">{amt(m.totalValue)}</p>
        </div>
        <div className="min-w-0 text-right">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Remaining</p>
          <p className={`break-words font-semibold tabular-nums ${Number(m.remaining) < 0 ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400'}`}>{amt(m.remaining)}</p>
          <p className={`text-[11px] tabular-nums ${Number(m.remainingAfterPlan) < 0 ? 'text-rose-600' : 'text-slate-500'}`}>{amt(m.remainingAfterPlan)} after plan</p>
        </div>
      </div>
      <div className="mt-3">
        <ProgressBar value={m.utilizationPct} />
        <p className="mt-1 text-xs tabular-nums text-slate-500">Utilized {amt(m.utilized)} · {m.utilizationPct}%</p>
      </div>
      <div className="mt-2"><People m={m} /></div>
    </li>
  )
}

/**
 * Revenue for the year so far: the total per currency (never added across currencies), the POs on the shown lines that
 * run during the year and whose clients they are, and one bar per month (hover for the amount).
 */
function YearRevenueCard({ y, filtered }) {
  const curs = Object.keys(y.totals || {})
  const main = curs.length === 1 ? curs[0] : null
  const monthLabel = (m) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).toLocaleDateString(undefined, { month: 'short' })
  const through = new Date(Number(y.throughMonth.slice(0, 4)), Number(y.throughMonth.slice(5, 7)) - 1, 1).toLocaleDateString(undefined, { month: 'long' })
  // bars only when one currency (amounts in different currencies can't share an axis)
  const values = main ? y.months.map((m) => Number(m.amounts[main] || 0)) : []
  const max = Math.max(1, ...values)
  return (
    <div className="card flex flex-col gap-4 p-5 lg:flex-row lg:items-center">
      <div className="min-w-0 lg:w-1/3">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <CalendarRange className="h-4 w-4" />Revenue · {y.year} so far
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium normal-case dark:bg-slate-800">Jan – {through}</span>
        </p>
        {curs.length === 0 && <p className="mt-1 text-3xl font-bold tabular-nums">0</p>}
        {curs.map((c) => (
          <p key={c} className="mt-1 flex flex-wrap items-baseline gap-x-2 font-bold tabular-nums" title={money(y.totals[c], c || undefined)}>
            <span className="text-sm text-slate-500 dark:text-slate-400">{c || defaultCurrency()}</span>
            <span className={curs.length === 1 ? 'break-all text-3xl' : 'break-all text-xl'}>{plainAmount(y.totals[c])}</span>
          </p>
        ))}
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {y.pos} PO{y.pos === 1 ? '' : 's'} running in {y.year}{filtered ? ' · for the current filter' : ' · all POs'}
        </p>
        {y.clients.length > 0 && (
          <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <Building2 className="h-3.5 w-3.5 text-slate-400" />
            {y.clients.map((c) => <span key={c} className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">{c}</span>)}
          </p>
        )}
      </div>
      {main ? (
        <div className="min-w-0 flex-1">
          <div className="flex h-28 items-end gap-1.5 border-b border-slate-200 dark:border-slate-700" role="img" aria-label={`Revenue per month in ${y.year}`}>
            {y.months.map((m, i) => (
              <div key={m.month} className="group relative flex h-full flex-1 items-end" title={`${monthLabel(m.month)} ${y.year}: ${money(values[i], main)}`}>
                <div className="w-full rounded-t bg-indigo-500 transition-colors group-hover:bg-indigo-700 dark:bg-indigo-400 dark:group-hover:bg-indigo-300"
                  style={{ height: `${values[i] > 0 ? Math.max(2, (values[i] / max) * 100) : 0}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
            {y.months.map((m) => <span key={m.month} className="flex-1 text-center">{monthLabel(m.month)}</span>)}
          </div>
        </div>
      ) : curs.length > 1 && (
        <div className="min-w-0 flex-1 overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead><tr><th className="th">Month</th>{curs.map((c) => <th key={c} className="th text-right">{c}</th>)}</tr></thead>
            <tbody>{y.months.map((m) => (
              <tr key={m.month}><td className="td">{monthLabel(m.month)}</td>{curs.map((c) => <td key={c} className="td text-right">{plainAmount(m.amounts[c] || 0)}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/**
 * The month's revenue after salaries: what is billed (the PO unit price, pro-rated like the invoice) minus each person's
 * current salary over the same days. Per currency, with each person on demand.
 */
function NetRevenueCard({ n, filtered, canSeePeople }) {
  const [open, setOpen] = useState(false)
  const monthLabel = new Date(n.year, n.month - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const tone = (v) => (Number(v) < 0 ? 'text-rose-600 dark:text-rose-400' : '')
  const pct = (v) => (v == null ? '—' : `${v}%`)
  const rewards = n.totals.reduce((s, t) => s + Number(t.rewards), 0)
  return (
    <div className="card p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="min-w-0 lg:w-1/3">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <Scale className="h-4 w-4" />Net revenue · {monthLabel}
          </p>
          {n.totals.length === 0 && <p className="mt-1 text-3xl font-bold tabular-nums">0</p>}
          {n.totals.map((t) => (
            <p key={t.currency} className="mt-1 flex flex-wrap items-baseline gap-x-2 font-bold tabular-nums" title={money(t.net, t.currency || undefined)}>
              <span className="text-sm text-slate-500 dark:text-slate-400">{t.currency || defaultCurrency()}</span>
              <span className={`break-all ${n.totals.length === 1 ? 'text-3xl' : 'text-xl'} ${tone(t.net)}`}>{plainAmount(t.net)}</span>
              <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">{pct(t.marginPct)} margin</span>
            </p>
          ))}
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            PO unit price billed minus current salaries, both for the days worked{filtered ? ' · for the current filter' : ' · all POs'}
          </p>
        </div>
        <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-3">
          {n.totals.map((t) => (
            <div key={t.currency} className="contents">
              <NetFigure label="Billed (unit price)" cur={t.currency} value={t.billed} sub={`${t.people} ${t.people === 1 ? 'person' : 'people'}`} />
              <NetFigure label="Salaries" cur={t.currency} value={t.salaries} minus sub="pro-rated to the same days" />
              <NetFigure label="Net revenue" cur={t.currency} value={t.net} strong sub={`${pct(t.marginPct)} of billed`} />
            </div>
          ))}
        </div>
      </div>
      {(n.withoutSalary > 0 || rewards > 0) && (
        <div className="mt-3 space-y-1 text-xs">
          {n.withoutSalary > 0 && (
            <p className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300"><AlertTriangle className="h-3.5 w-3.5" />
              {n.withoutSalary} {n.withoutSalary === 1 ? 'person has' : 'people have'} no salary recorded, so their whole billed amount counts as net.</p>
          )}
          {rewards > 0 && <p className="text-slate-500">One-time rewards this month ({plainAmount(rewards)}) are billed to the PO and count as its utilization, but they are passed on in full, so they add nothing to the net and are left out of it.</p>}
        </div>
      )}
      {n.people.length > 0 && canSeePeople && (
        <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button type="button" className="flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} />
            {open ? 'Hide' : 'Show'} each person ({n.people.length})
          </button>
          {open && (
            <div className="mt-2 overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead><tr>
                  {['Person', 'PO', 'Days', 'Unit price', 'Salary', 'Billed', 'Salary cost', 'Net', 'Margin'].map((h, i) => (
                    <th key={h} className={`th whitespace-nowrap ${i > 1 ? 'text-right' : ''}`}>{h}</th>
                  ))}
                </tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {n.people.map((p) => (
                    <tr key={p.employeeId || p.name}>
                      <td className="px-4 py-1.5">
                        <p className="whitespace-nowrap font-semibold">{p.name}</p>
                        <p className="whitespace-nowrap font-mono text-xs text-slate-500">{p.employeeId}{p.project ? ` · ${p.project}` : ''}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-1.5 text-xs">{p.poNumbers}</td>
                      <td className="whitespace-nowrap px-4 py-1.5 text-right tabular-nums">{p.unitPrice == null ? '—' : p.days === p.totalDays ? 'full' : `${p.days} of ${p.totalDays}`}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{p.unitPrice == null ? '—' : plainAmount(p.unitPrice)}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{p.salary == null ? <span className="text-amber-600">not set</span> : plainAmount(p.salary)}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{plainAmount(p.billed)}</td>
                      <td className="px-4 py-1.5 text-right tabular-nums">{Number(p.salaryCost) ? `− ${plainAmount(p.salaryCost)}` : '—'}</td>
                      <td className={`px-4 py-1.5 text-right font-semibold tabular-nums ${tone(p.net)}`}>{plainAmount(p.net)}</td>
                      <td className={`px-4 py-1.5 text-right tabular-nums ${tone(p.net)}`}>{pct(p.marginPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {n.totals.length > 1 && <p className="mt-2 text-xs text-slate-500">Amounts are in each PO's own currency.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function NetFigure({ label, cur, value, sub, minus, strong }) {
  return (
    <div className={`rounded-xl border p-3 ${strong ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/30 dark:bg-emerald-500/10' : 'border-slate-200 dark:border-slate-800'}`}>
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`mt-0.5 font-bold tabular-nums ${strong ? 'text-xl' : 'text-lg'} ${Number(value) < 0 ? 'text-rose-600' : ''}`} title={money(value, cur || undefined)}>
        <span className="mr-1 text-xs font-semibold text-slate-500">{cur || defaultCurrency()}</span>{minus && Number(value) ? '− ' : ''}{plainAmount(value)}
      </p>
      {sub && <p className="text-[11px] text-slate-500">{sub}</p>}
    </div>
  )
}

/**
 * Margin over the whole period of the POs shown: unit price billed minus salaries for the same days, to date, and
 * where it lands at the PO end with the people still on it. Rewards are passed on in full: not in it.
 */
function PeriodMarginCard({ p, amount }) {
  const one = p.length === 1 ? p[0] : null
  const span = (x) => (x.from ? `${fmtDate(x.from)} → ${x.to ? fmtDate(x.to) : 'open'}` : '')
  const title = p.map((x) => `${x.currency}: billed ${plainAmount(x.billedToDate)} − salaries ${plainAmount(x.salariesToDate)} = ${plainAmount(x.marginToDate)} to date; `
    + `${plainAmount(x.projectedMargin)} by the PO end (${span(x)})`).join('\n')
  const tone = p.some((x) => Number(x.marginToDate) < 0) ? 'text-rose-600 bg-rose-50 dark:bg-rose-500/10 dark:text-rose-400' : 'text-emerald-600 bg-emerald-50 dark:bg-emerald-500/10 dark:text-emerald-400'
  const noSalary = p.reduce((s, x) => s + x.withoutSalary, 0)
  return (
    <div className="card flex min-w-0 flex-col p-4" title={title}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-xs font-semibold uppercase leading-5 tracking-wide text-slate-500 dark:text-slate-400">Margin · whole period</p>
        <span className={`shrink-0 rounded-lg p-1.5 ${tone}`}><Scale className="h-4 w-4" /></span>
      </div>
      {p.map((x) => (
        <p key={x.currency} className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-1.5 font-bold tabular-nums leading-tight tracking-tight">
          <span className="text-xs font-semibold text-slate-400">{x.currency || defaultCurrency()}</span>
          <span className={`min-w-0 break-words ${one ? 'text-xl sm:text-2xl' : 'text-lg'} ${Number(x.marginToDate) < 0 ? 'text-rose-600' : ''}`}>{amount(x.marginToDate)}</span>
          {x.marginPctToDate != null && <span className="text-xs font-semibold text-slate-500">{x.marginPctToDate}%</span>}
        </p>
      ))}
      <p className="mt-auto pt-1 text-xs text-slate-500 dark:text-slate-400">
        Billed − salaries to date (rewards add nothing) · {p.map((x) => `${amount(x.projectedMargin)}${x.projectedPct != null ? ` (${x.projectedPct}%)` : ''}`).join(' · ')} by the PO end
        {one && one.from ? ` · ${span(one)}` : ''}
        {noSalary > 0 && <span className="text-amber-600"> · {noSalary} without salary</span>}
      </p>
    </div>
  )
}
