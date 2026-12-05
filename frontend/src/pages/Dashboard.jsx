import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Search, Wallet, TrendingUp, PiggyBank, Users, UserMinus, Briefcase, FolderKanban, ChevronDown, ChevronRight,
  Plus, X, FilterX, CircleDollarSign, Trash2, Pencil, Lock, Unlock, Receipt, AlertTriangle,
} from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { money, fmtDate, defaultCurrency, compactNumber, plainAmount } from '../format'
import { ConfirmDialog, Empty, IconButton, KpiCard, MultiSelect, PageHeader, ProgressBar, Spinner, useDebounced } from '../components/ui'
import SavedFilters from '../components/SavedFilters'
import ActionCenter, { useActions } from '../components/ActionCenter'
import { NewPoModal, PoCard, ProjectModal } from '../components/po'

const EMPTY_FILTERS = { q: '', poNumbers: [], projects: [], lineItem: '', employeeId: '', statuses: [], spocs: [] }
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
    }))
      .then((d) => { if (!cancel) { setData(d); setError(null) } })
      .catch((e) => !cancel && setError(e.message))
      .finally(() => !cancel && setLoading(false))
    return () => { cancel = true }
  }, [debounced, version, month])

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
      }
    }
    return {
      poNumbers: keep(f.poNumbers.map((x) => ({ value: x.value, label: x.value, hint: poHint(x.value) })), filters.poNumbers),
      projects: keep(f.projects.map((x) => ({ value: x.value, label: x.value, hint: count(x.pos) })), filters.projects),
      spocs: keep([...f.spocs.filter((x) => x.value !== 'none'), ...f.spocs.filter((x) => x.value === 'none')]
        .map((x) => ({ value: x.value, label: x.value === 'none' ? 'No SPOC yet' : x.value, hint: count(x.pos) })), filters.spocs),
      statuses: keep(STATUS_OPTIONS.filter((s) => f.statuses.some((x) => x.value === s.value))
        .map((s) => ({ ...s, hint: count(f.statuses.find((x) => x.value === s.value).pos) })), filters.statuses),
    }
  }, [data, options, filters.poNumbers, filters.projects, filters.spocs, filters.statuses])

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }))
  const setList = (k) => (v) => setFilters((f) => ({ ...f, [k]: v }))
  const active = Object.values(filters).some((v) => (Array.isArray(v) ? v.length : v))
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
        actions={(can.projects || can.pos) && <>
          {can.projects && <button className="btn-secondary" onClick={() => setShowProject(true)}><FolderKanban className="h-4 w-4" />New project</button>}
          {can.pos && <button className="btn-primary" onClick={() => setShowPo(true)}><Plus className="h-4 w-4" />New PO</button>}
        </>}
      />

      {/* Search + filters */}
      <div className="card relative z-20 mb-6 p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search PO #, project, client, line item, employee ID or name…" value={filters.q} onChange={set('q')} />
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <MultiSelect label="PO numbers" allLabel="All PO numbers" value={filters.poNumbers} onChange={setList('poNumbers')} options={dropdowns.poNumbers} />
          <MultiSelect label="Projects" allLabel="All projects" value={filters.projects} onChange={setList('projects')} options={dropdowns.projects} />
          <MultiSelect label="Project SPOC" allLabel="All SPOCs" value={filters.spocs} onChange={setList('spocs')} options={dropdowns.spocs} />
          <MultiSelect label="Status" allLabel="Any status" value={filters.statuses} onChange={setList('statuses')} options={dropdowns.statuses} />
          <input className="input" placeholder="Line item (e.g. 10, Java)" value={filters.lineItem} onChange={set('lineItem')} />
          <input className="input" placeholder="Employee ID" value={filters.employeeId} onChange={set('employeeId')} />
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
      {actionsOpen && <ActionCenter open onClose={() => setActionsOpen(false)} />}

      {/* KPI cards */}
      <div className={`space-y-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
        {/* Month revenue: opens on the current month, recalculated for the filters above */}
        <div className="card flex flex-col gap-4 border-indigo-200 bg-gradient-to-r from-indigo-950 to-indigo-800 p-5 text-white sm:flex-row sm:items-center dark:border-indigo-500/30">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-indigo-200">
              <Receipt className="h-4 w-4" />Revenue · {revMonthLabel || '…'}{isCurrentMonth && <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px]">This month</span>}
            </p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2 font-bold tabular-nums" title={rev ? money(rev.amount, rev.currency || totalCur) : undefined}>
              <span className="text-sm text-indigo-200">{rev?.currency && rev.currency !== 'MIXED' ? rev.currency : unit}</span>
              <span className="break-all text-3xl">{rev ? plainAmount(rev.amount) : '—'}</span>
            </p>
            <p className="mt-1 text-xs text-indigo-200">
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
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard icon={Wallet} label="Total PO value" unit={unit} value={amount(m?.totalValue)} title={full(m?.totalValue)} hint={data ? `${data.totals.poCount} POs · ${data.totals.lineItemCount} lines` : ''} />
          <KpiCard icon={TrendingUp} tone="violet" label="Utilized" unit={unit} value={amount(m?.utilized)} title={full(m?.utilized)} hint={m ? `${m.utilizationPct}% of value · billed to date` : ''} />
          <KpiCard icon={CircleDollarSign} tone="sky" label="Committed" unit={unit} value={amount(m?.committed)} title={full(m?.committed)} hint="Utilized + forecast to PO end" />
          <KpiCard icon={PiggyBank} tone={m && Number(m.remaining) < 0 ? 'rose' : 'emerald'} label="Remaining" unit={unit} value={amount(m?.remaining)} title={full(m?.remaining)} hint={m ? (Number(m.remaining) < 0 ? `Over-billed! Value − utilized${closedNote}` : `Value − utilized · ${amount(m.remainingAfterPlan)} after planned billing${closedNote}`) : ''} />
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <KpiCard icon={Users} tone="emerald" label="Active employees" value={m?.activeEmployees ?? '—'} hint="Hired and working" />
          <KpiCard icon={UserMinus} tone="amber" label="Resigning" value={m?.resigningEmployees ?? '—'} hint="Last working day set" />
          <KpiCard icon={Briefcase} tone="sky" label="Open vacancies" value={m?.openVacancies ?? '—'} hint="Awaiting backfill" />
        </div>
      </div>

      {currencies.length > 1 && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          These POs use different currencies ({currencies.join(', ')}). Totals add the amounts as they are, without exchange-rate conversion. Filter by project or PO for exact figures.
        </p>
      )}

      {/* Projects */}
      <section className="mt-8">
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
          {!data && loading && <div className="flex justify-center p-10"><Spinner /></div>}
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
      </section>

      {/* POs */}
      <section className="mt-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Purchase orders & line items</h2>
        <div className="space-y-4">
          {data?.purchaseOrders.map((po) => (
            <PoCard key={po.poId} po={po} expandAll={active} fullPo={options.pos.find((x) => x.id === po.poId)} projects={options.projects} onChanged={refresh} />
          ))}
        </div>
      </section>

      <ProjectModal open={showProject} onClose={() => setShowProject(false)} onSaved={refresh} />
      <ProjectModal open={!!editProject} project={editProject} onClose={() => setEditProject(null)} onSaved={refresh} />
      <ConfirmDialog open={!!deleteProject} onClose={() => setDeleteProject(null)} onConfirm={removeProject} busy={busy} title="Delete project?" confirmLabel="Delete project">
        <p>Delete <b>{deleteProject?.name}</b>? This only works when the project has no purchase orders.</p>
      </ConfirmDialog>
      <NewPoModal open={showPo} onClose={() => setShowPo(false)} projects={options.projects} onCreated={refresh} />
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

function People({ m }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
      <span><b className="text-sm tabular-nums text-slate-900 dark:text-white">{m.activeEmployees}</b> active</span>
      {m.resigningEmployees > 0 && <span className="text-amber-700 dark:text-amber-400"><b className="text-sm tabular-nums">{m.resigningEmployees}</b> resigning</span>}
      {m.openVacancies > 0 && <span className="text-sky-700 dark:text-sky-400"><b className="text-sm tabular-nums">{m.openVacancies}</b> vacant</span>}
    </div>
  )
}
