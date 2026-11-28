import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Search, Wallet, TrendingUp, PiggyBank, Users, UserMinus, Briefcase, FolderKanban, ChevronDown, ChevronRight,
  Plus, X, FilterX, CircleDollarSign, Trash2, Pencil, Lock, Unlock,
} from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { money, fmtDate, defaultCurrency, compactNumber } from '../format'
import { ConfirmDialog, Empty, IconButton, KpiCard, PageHeader, ProgressBar, Spinner, useDebounced } from '../components/ui'
import { NewPoModal, PoCard, ProjectModal } from '../components/po'

const EMPTY_FILTERS = { q: '', poNumber: '', project: '', lineItem: '', employeeId: '', status: '' }

export default function Dashboard() {
  const { version, refresh } = useSystem()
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

  useEffect(() => {
    let cancel = false
    setLoading(true)
    api.get('/api/dashboard' + qs(debounced))
      .then((d) => { if (!cancel) { setData(d); setError(null) } })
      .catch((e) => !cancel && setError(e.message))
      .finally(() => !cancel && setLoading(false))
    return () => { cancel = true }
  }, [debounced, version])

  useEffect(() => {
    Promise.all([api.get('/api/purchase-orders'), api.get('/api/projects')])
      .then(([pos, projects]) => setOptions({ pos, projects }))
      .catch(() => {})
  }, [version])

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }))
  const active = Object.values(filters).some((v) => v)
  const m = data?.totals?.metrics

  // Totals are shown in the POs' own currency; amounts are never converted between currencies.
  const pos = data?.purchaseOrders || []
  const currencies = [...new Set(pos.map((p) => p.currency).filter(Boolean))]
  const totalCur = currencies.length === 1 ? currencies[0] : undefined
  const unit = totalCur || defaultCurrency()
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
        subtitle={data ? `Budget position as of ${fmtDate(data.systemDate)} · utilized = consumed to date, committed = utilized + forecast to PO end` : 'Loading…'}
        actions={(can.projects || can.pos) && <>
          {can.projects && <button className="btn-secondary" onClick={() => setShowProject(true)}><FolderKanban className="h-4 w-4" />New project</button>}
          {can.pos && <button className="btn-primary" onClick={() => setShowPo(true)}><Plus className="h-4 w-4" />New PO</button>}
        </>}
      />

      {/* Search + filters */}
      <div className="card mb-6 p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search PO #, project, client, line item, employee ID or name…" value={filters.q} onChange={set('q')} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
          <select className="input" value={filters.poNumber} onChange={set('poNumber')} aria-label="PO number">
            <option value="">All PO numbers</option>
            {options.pos.map((p) => <option key={p.id} value={p.poNumber}>{p.poNumber}</option>)}
          </select>
          <select className="input" value={filters.project} onChange={set('project')} aria-label="Project">
            <option value="">All projects</option>
            {options.projects.map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
          </select>
          <input className="input" placeholder="Line item (e.g. 10, Java)" value={filters.lineItem} onChange={set('lineItem')} />
          <input className="input" placeholder="Employee ID" value={filters.employeeId} onChange={set('employeeId')} />
          <div className="col-span-2 flex gap-2 md:col-span-1">
            <select className="input" value={filters.status} onChange={set('status')} aria-label="Status">
              <option value="">Any status</option>
              <option value="HIRED">Hired</option>
              <option value="RESIGNING">Resigning</option>
              <option value="RESIGNED">Resigned</option>
              <option value="VACANT">Open vacancy</option>
            </select>
            {active && (
              <button className="btn-secondary shrink-0 px-2.5" onClick={() => setFilters(EMPTY_FILTERS)} title="Clear filters">
                <FilterX className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        {data?.filtered && (
          <p className="mt-3 text-xs font-medium text-indigo-600 dark:text-indigo-400">
            Showing {data.totals.lineItemCount} matching line item(s) across {data.totals.poCount} PO(s) — all figures below are recalculated for this selection.
          </p>
        )}
      </div>

      {error && <div className="card mb-6 border-rose-300 p-4 text-sm text-rose-600 dark:border-rose-500/40">{error}</div>}

      {/* KPI cards */}
      <div className={`space-y-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard icon={Wallet} label="Total PO value" unit={unit} value={amount(m?.totalValue)} title={full(m?.totalValue)} hint={data ? `${data.totals.poCount} POs · ${data.totals.lineItemCount} lines` : ''} />
          <KpiCard icon={TrendingUp} tone="violet" label="Utilized" unit={unit} value={amount(m?.utilized)} title={full(m?.utilized)} hint={m ? `${m.utilizationPct}% of value · billed to date` : ''} />
          <KpiCard icon={CircleDollarSign} tone="sky" label="Committed" unit={unit} value={amount(m?.committed)} title={full(m?.committed)} hint="Utilized + forecast to PO end" />
          <KpiCard icon={PiggyBank} tone={m && Number(m.remaining) < 0 ? 'rose' : 'emerald'} label="Remaining" unit={unit} value={amount(m?.remaining)} title={full(m?.remaining)} hint={m && Number(m.remaining) < 0 ? 'Over-committed!' : 'Value − committed'} />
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
        <div className="card overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
            <thead><tr>
              <th className="th">Project</th><th className="th">POs</th><th className="th text-right">PO value</th>
              <th className="th text-right">Utilized</th><th className="th text-right">Committed</th><th className="th text-right">Remaining</th>
              <th className="th w-40">Utilization</th><th className="th text-center">Active</th><th className="th text-center">Resigning</th><th className="th text-center">Vacant</th>
              {can.projects && <th className="th" />}
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data?.projects.map((p) => {
                const full = options.projects.find((x) => x.id === p.projectId)
                return (
                  <tr key={p.projectId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="td"><p className="font-semibold">{p.projectName}</p><p className="text-xs text-slate-500">{p.clientName}</p></td>
                    <td className="td">{p.poCount}</td>
                    <td className="td text-right tabular-nums">{money(p.metrics.totalValue, projectCur(p.projectId))}</td>
                    <td className="td text-right tabular-nums">{money(p.metrics.utilized, projectCur(p.projectId))}</td>
                    <td className="td text-right tabular-nums">{money(p.metrics.committed, projectCur(p.projectId))}</td>
                    <td className={`td text-right tabular-nums font-semibold ${Number(p.metrics.remaining) < 0 ? 'text-rose-600' : ''}`}>{money(p.metrics.remaining, projectCur(p.projectId))}</td>
                    <td className="td"><ProgressBar value={p.metrics.utilizationPct} /><span className="text-xs text-slate-500">{p.metrics.utilizationPct}%</span></td>
                    <td className="td text-center">{p.metrics.activeEmployees}</td>
                    <td className="td text-center">{p.metrics.resigningEmployees}</td>
                    <td className="td text-center">{p.metrics.openVacancies}</td>
                    {can.projects && (
                      <td className="td">
                        <div className="flex justify-end gap-0.5">
                          <IconButton icon={Pencil} label="Edit project" onClick={() => full && setEditProject(full)} />
                          {can.del.projects && <IconButton icon={Trash2} label="Delete project" danger onClick={() => full && setDeleteProject(full)} />}
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })}
              {data && data.projects.length > 0 && (
                <tr className="bg-slate-50 font-semibold dark:bg-slate-800/40">
                  <td className="td">Overall total</td><td className="td">{data.totals.poCount}</td>
                  <td className="td text-right tabular-nums">{money(m.totalValue, totalCur)}</td><td className="td text-right tabular-nums">{money(m.utilized, totalCur)}</td>
                  <td className="td text-right tabular-nums">{money(m.committed, totalCur)}</td><td className="td text-right tabular-nums">{money(m.remaining, totalCur)}</td>
                  <td className="td"><ProgressBar value={m.utilizationPct} /><span className="text-xs text-slate-500">{m.utilizationPct}%</span></td>
                  <td className="td text-center">{m.activeEmployees}</td><td className="td text-center">{m.resigningEmployees}</td><td className="td text-center">{m.openVacancies}</td>
                  {can.projects && <td className="td" />}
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

