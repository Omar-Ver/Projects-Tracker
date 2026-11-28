import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Search, Wallet, TrendingUp, PiggyBank, Users, UserMinus, Briefcase, FolderKanban, ChevronDown, ChevronRight,
  Plus, X, FilterX, CircleDollarSign, Trash2, Pencil, Lock, Unlock,
} from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { money, fmtDate, defaultCurrency } from '../format'
import { ConfirmDialog, Empty, Field, IconButton, KpiCard, Modal, PageHeader, ProgressBar, Spinner, StatusBadge, Toggle, useDebounced } from '../components/ui'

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
        actions={can.manage && <>
          <button className="btn-secondary" onClick={() => setShowProject(true)}><FolderKanban className="h-4 w-4" />New project</button>
          <button className="btn-primary" onClick={() => setShowPo(true)}><Plus className="h-4 w-4" />New PO</button>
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
      <div className={`grid grid-cols-2 gap-4 lg:grid-cols-4 xl:grid-cols-7 transition-opacity ${loading ? 'opacity-60' : ''}`}>
        <KpiCard icon={Wallet} label="Total PO value" value={m ? money(m.totalValue, totalCur, true) : '—'} hint={data ? `${data.totals.poCount} POs · ${data.totals.lineItemCount} lines` : ''} />
        <KpiCard icon={TrendingUp} tone="violet" label="Utilized" value={m ? money(m.utilized, totalCur, true) : '—'} hint={m ? `${m.utilizationPct}% of value` : ''} />
        <KpiCard icon={CircleDollarSign} tone="sky" label="Committed" value={m ? money(m.committed, totalCur, true) : '—'} hint="Utilized + forecast" />
        <KpiCard icon={PiggyBank} tone={m && Number(m.remaining) < 0 ? 'rose' : 'emerald'} label="Remaining" value={m ? money(m.remaining, totalCur, true) : '—'} hint={m && Number(m.remaining) < 0 ? 'Over-committed!' : 'Value − committed'} />
        <KpiCard icon={Users} tone="emerald" label="Active" value={m?.activeEmployees ?? '—'} hint="Hired employees" />
        <KpiCard icon={UserMinus} tone="amber" label="Resigning" value={m?.resigningEmployees ?? '—'} hint="LWD set" />
        <KpiCard icon={Briefcase} tone="sky" label="Open vacancies" value={m?.openVacancies ?? '—'} hint="Awaiting backfill" />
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
              {can.manage && <th className="th" />}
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
                    {can.manage && (
                      <td className="td">
                        <div className="flex justify-end gap-0.5">
                          <IconButton icon={Pencil} label="Edit project" onClick={() => full && setEditProject(full)} />
                          {can.delete && <IconButton icon={Trash2} label="Delete project" danger onClick={() => full && setDeleteProject(full)} />}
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
                  {can.manage && <td className="td" />}
                </tr>
              )}
            </tbody>
          </table>
          {data && data.projects.length === 0 && <Empty icon={Search} title="No matching POs">Try a different search or clear the filters.</Empty>}
          {!data && loading && <div className="flex justify-center p-10"><Spinner /></div>}
        </div>
        {can.manage && options.projects.some((p) => p.poCount === 0) && (
          <p className="mt-2 text-xs text-slate-500">
            Projects without POs: {options.projects.filter((p) => p.poCount === 0).map((p, i) => (
              <span key={p.id}>{i > 0 && ', '}
                <button className="font-medium text-indigo-600 hover:underline" onClick={() => setEditProject(p)}>{p.name}</button>
                {can.delete && <button className="ml-1 text-rose-500 hover:underline" onClick={() => setDeleteProject(p)}>(delete)</button>}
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

function PoCard({ po, expandAll, fullPo, projects, onChanged }) {
  const { can } = useAuth()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [lineModal, setLineModal] = useState(null) // {} = new line, {line} = edit
  const [confirm, setConfirm] = useState(null) // {kind:'po'} | {kind:'line', line} | {kind:'status'}
  const [busy, setBusy] = useState(false)
  const expanded = open || expandAll
  const m = po.metrics
  const closed = po.status === 'CLOSED'

  const run = async (fn, okTitle, okMsg) => {
    setBusy(true)
    try {
      await fn()
      toast.success(okTitle, okMsg)
      setConfirm(null)
      onChanged()
    } catch (e) { toast.error('Action failed', errorText(e)) } finally { setBusy(false) }
  }
  const onConfirm = () => {
    if (confirm.kind === 'po') return run(() => api.del(`/api/purchase-orders/${po.poId}`), 'PO deleted', po.poNumber)
    if (confirm.kind === 'line') return run(() => api.del(`/api/purchase-orders/${po.poId}/line-items/${confirm.line.id}`), 'Line item deleted', `${po.poNumber} line ${confirm.line.lineNumber}`)
    return run(() => api.patch(`/api/purchase-orders/${po.poId}/status`, { status: closed ? 'ACTIVE' : 'CLOSED' }),
      closed ? 'PO reopened' : 'PO closed', po.poNumber)
  }

  return (
    <div className="card overflow-hidden">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full flex-wrap items-center gap-x-6 gap-y-2 p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <div className="flex items-center gap-2">
          {expanded ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
          <div>
            <p className="font-semibold">{po.poNumber} <StatusBadge status={po.status} className="ml-1" /></p>
            <p className="text-xs text-slate-500">{po.projectName} · {fmtDate(po.startDate)} → {fmtDate(po.endDate)}</p>
          </div>
        </div>
        <div className="ml-auto grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
          <Stat label="Value" value={money(m.totalValue, po.currency)} />
          <Stat label="Utilized" value={`${money(m.utilized, po.currency)} (${m.utilizationPct}%)`} />
          <Stat label="Remaining" value={money(m.remaining, po.currency)} danger={Number(m.remaining) < 0} />
          <Stat label="Staff" value={`${m.activeEmployees} active · ${m.resigningEmployees} resigning · ${m.openVacancies} vacant`} />
        </div>
      </button>
      {expanded && can.manage && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50/60 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/20">
          <button className="btn-secondary px-2.5 py-1.5 text-xs" disabled={!fullPo} onClick={() => setEditing(true)}><Pencil className="h-3.5 w-3.5" />Edit PO</button>
          <button className="btn-secondary px-2.5 py-1.5 text-xs" disabled={!fullPo} onClick={() => setLineModal({})}><Plus className="h-3.5 w-3.5" />Add line</button>
          <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setConfirm({ kind: 'status' })}>
            {closed ? <><Unlock className="h-3.5 w-3.5" />Reopen PO</> : <><Lock className="h-3.5 w-3.5" />Close PO</>}
          </button>
          {can.delete && <button className="btn-ghost ml-auto px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-400" onClick={() => setConfirm({ kind: 'po' })}><Trash2 className="h-3.5 w-3.5" />Delete PO</button>}
        </div>
      )}
      {expanded && (
        <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800">
          <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-800">
            <thead className="bg-slate-50 dark:bg-slate-800/40"><tr>
              <th className="th">Line</th><th className="th">Description</th><th className="th text-right">Rate / mo</th>
              <th className="th text-center">Slots</th><th className="th text-right">Allocated</th><th className="th text-right">Utilized</th>
              <th className="th text-right">Remaining</th><th className="th">Assigned / vacancies</th>
              {can.manage && <th className="th" />}
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {po.lineItems.map((li) => (
                <tr key={li.lineItemId} className="align-top">
                  <td className="td font-semibold">{li.lineNumber}</td>
                  <td className="td">{li.description}</td>
                  <td className="td text-right tabular-nums">{money(li.monthlyRate, po.currency)}</td>
                  <td className="td text-center">
                    <span className="tabular-nums">{li.headcount - li.availableSlots}/{li.headcount}</span>
                    {li.availableSlots > 0 && <p className="text-xs text-emerald-600 dark:text-emerald-400">{li.availableSlots} free</p>}
                  </td>
                  <td className="td text-right tabular-nums">{money(li.metrics.totalValue, po.currency)}</td>
                  <td className="td text-right tabular-nums">{money(li.metrics.utilized, po.currency)}</td>
                  <td className={`td text-right tabular-nums ${Number(li.metrics.remaining) < 0 ? 'text-rose-600' : ''}`}>{money(li.metrics.remaining, po.currency)}</td>
                  <td className="td whitespace-normal">
                    <div className="flex max-w-md flex-wrap gap-1.5">
                      {li.employees.map((e) => (
                        <Link key={e.id} to={`/employees/${e.id}`}
                          className={`rounded-lg px-2 py-0.5 text-xs font-medium ring-1 ring-inset hover:opacity-80 ${
                            e.status === 'RESIGNING'
                              ? 'bg-amber-50 text-amber-800 ring-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300'
                              : 'bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700'
                          }`}
                          title={e.status === 'RESIGNING' ? `Last working day ${fmtDate(e.lastWorkingDay)}` : e.fullName}>
                          {e.employeeId} · {e.fullName}{e.status === 'RESIGNING' && ` (LWD ${fmtDate(e.lastWorkingDay)})`}
                        </Link>
                      ))}
                      {li.vacancies.map((v) => (
                        <Link key={v.id} to={`/add?vacancy=${v.id}`} className="rounded-lg border border-dashed border-sky-400 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700 hover:bg-sky-100 dark:bg-sky-500/10 dark:text-sky-300"
                          title="Open vacancy — click to onboard a replacement">
                          Vacant #{v.id}{v.vacatedByEmployeeId && ` (ex ${v.vacatedByEmployeeId})`} · from {fmtDate(v.availableFrom)}
                        </Link>
                      ))}
                      {li.employees.length === 0 && li.vacancies.length === 0 && <span className="text-xs text-slate-400">Unassigned</span>}
                    </div>
                  </td>
                  {can.manage && (
                    <td className="td">
                      {(() => {
                        const full = fullPo?.lineItems.find((x) => x.id === li.lineItemId)
                        return (
                          <div className="flex justify-end gap-0.5">
                            <IconButton icon={Pencil} label="Edit line item" disabled={!full} onClick={() => setLineModal({ line: full })} />
                            {can.delete && <IconButton icon={Trash2} label="Delete line item" danger disabled={!full} onClick={() => setConfirm({ kind: 'line', line: full })} />}
                          </div>
                        )
                      })()}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {fullPo && <EditPoModal open={editing} onClose={() => setEditing(false)} po={fullPo} projects={projects} onSaved={onChanged} />}
      {fullPo && <LineModal open={!!lineModal} onClose={() => setLineModal(null)} po={fullPo} line={lineModal?.line} onSaved={onChanged} />}
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} onConfirm={onConfirm} busy={busy}
        danger={confirm?.kind !== 'status'}
        title={confirm?.kind === 'po' ? 'Delete purchase order?' : confirm?.kind === 'line' ? 'Delete line item?' : closed ? 'Reopen PO?' : 'Close PO?'}
        confirmLabel={confirm?.kind === 'po' ? 'Delete PO' : confirm?.kind === 'line' ? 'Delete line' : closed ? 'Reopen' : 'Close PO'}
        requireText={confirm?.kind === 'po' ? po.poNumber : undefined}>
        {confirm?.kind === 'po' && <>
          <p>Permanently delete <b>{po.poNumber}</b> and all its line items?</p>
          <p className="text-xs">Only possible if nobody was ever assigned to it and it was never invoiced. Otherwise, close it instead: closed POs keep their history but accept no new hires.</p>
        </>}
        {confirm?.kind === 'line' && <p>Delete line <b>{confirm.line?.lineNumber}</b> ({confirm.line?.description}) from {po.poNumber}? Only possible if nobody was ever assigned to it.</p>}
        {confirm?.kind === 'status' && (closed
          ? <p>Reopen <b>{po.poNumber}</b> so new hires and transfers can be allocated to it again?</p>
          : <p>Close <b>{po.poNumber}</b>? Current employees stay and are still invoiced, but no new hires or transfers can be allocated to it.</p>)}
      </ConfirmDialog>
    </div>
  )
}

function Stat({ label, value, danger }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`font-semibold tabular-nums ${danger ? 'text-rose-600' : ''}`}>{value}</p>
    </div>
  )
}

function ProjectModal({ open, onClose, onSaved, project }) {
  const toast = useToast()
  const editing = !!project
  const [form, setForm] = useState({ name: '', clientName: '', description: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) {
      setForm(editing ? { name: project.name, clientName: project.clientName || '', description: project.description || '' } : { name: '', clientName: '', description: '' })
      setErrors({})
    }
  }, [open]) // eslint-disable-line
  const submit = async () => {
    setSaving(true)
    try {
      if (editing) await api.put(`/api/projects/${project.id}`, form)
      else await api.post('/api/projects', form)
      toast.success(editing ? 'Project updated' : 'Project created', form.name)
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save project', errorText(e)) } finally { setSaving(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title={editing ? `Edit ${project.name}` : 'New project'}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={saving || !form.name} onClick={submit}>{editing ? 'Save' : 'Create project'}</button></>}>
      <div className="space-y-4">
        <Field label="Project name" required error={errors.name}><input className={`input ${errors.name ? 'input-error' : ''}`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Client"><input className="input" value={form.clientName} onChange={(e) => setForm({ ...form, clientName: e.target.value })} /></Field>
        <Field label="Description"><textarea className="input" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
      </div>
    </Modal>
  )
}

const blankLine = () => ({ lineNumber: '', description: '', monthlyRate: '', headcount: 1, allocatedAmount: '' })

function EditPoModal({ open, onClose, po, projects, onSaved }) {
  const toast = useToast()
  const [form, setForm] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) {
      setForm({ poNumber: po.poNumber, projectId: String(po.projectId), startDate: po.startDate, endDate: po.endDate, currency: po.currency })
      setErrors({})
    }
  }, [open]) // eslint-disable-line
  if (!open || !form) return null
  const set = (k) => (e) => setForm({ ...form, [k]: k === 'currency' ? e.target.value.toUpperCase() : e.target.value })
  const save = async () => {
    setSaving(true)
    try {
      await api.put(`/api/purchase-orders/${po.id}`, { ...form, projectId: Number(form.projectId) })
      toast.success('PO updated', form.poNumber.toUpperCase())
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not update PO', errorText(e)) } finally { setSaving(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title={`Edit ${po.poNumber}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={saving} onClick={save}>Save changes</button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="PO number" required error={errors.poNumber}><input className={`input ${errors.poNumber ? 'input-error' : ''}`} value={form.poNumber} onChange={set('poNumber')} /></Field>
        <Field label="Project" required error={errors.projectId}>
          <select className="input" value={form.projectId} onChange={set('projectId')}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Start date" required error={errors.startDate}><input type="date" className="input" value={form.startDate} onChange={set('startDate')} /></Field>
        <Field label="End date" required error={errors.endDate}><input type="date" className={`input ${errors.endDate ? 'input-error' : ''}`} value={form.endDate} onChange={set('endDate')} /></Field>
        <Field label="Currency" error={errors.currency}><input className="input" maxLength={3} value={form.currency} onChange={set('currency')} /></Field>
      </div>
      <p className="mt-4 text-xs text-slate-500">Invoices only bill days inside the PO period, so shortening it reduces future (and re-generated) invoices. Issued invoices never change.</p>
    </Modal>
  )
}

/** Add a line item to a PO, or edit an existing one (`line`). */
function LineModal({ open, onClose, po, line, onSaved }) {
  const toast = useToast()
  const editing = !!line
  const [f, setF] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!open) return
    const next = String((Math.max(0, ...po.lineItems.map((l) => Number(l.lineNumber) || 0)) + 10))
    setF(editing
      ? { lineNumber: line.lineNumber, description: line.description, monthlyRate: line.monthlyRate, headcount: line.headcount, allocatedAmount: line.allocatedAmount, applyRateToCurrent: false }
      : { lineNumber: next, description: '', monthlyRate: '', headcount: 1, allocatedAmount: '' })
    setErrors({})
  }, [open]) // eslint-disable-line
  if (!open || !f) return null
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const taken = editing ? line.activeCount + line.openVacancies : 0
  const rateChanged = editing && Number(f.monthlyRate) !== Number(line.monthlyRate)
  const save = async () => {
    setSaving(true)
    const body = {
      lineNumber: f.lineNumber, description: f.description, monthlyRate: Number(f.monthlyRate), headcount: Number(f.headcount),
      allocatedAmount: f.allocatedAmount === '' ? null : Number(f.allocatedAmount),
    }
    try {
      if (editing) await api.put(`/api/purchase-orders/${po.id}/line-items/${line.id}`, { ...body, applyRateToCurrent: !!f.applyRateToCurrent })
      else await api.post(`/api/purchase-orders/${po.id}/line-items`, body)
      toast.success(editing ? 'Line item updated' : 'Line item added', `${po.poNumber} line ${f.lineNumber}`)
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save line item', errorText(e)) } finally { setSaving(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title={editing ? `Edit line ${line.lineNumber} · ${po.poNumber}` : `Add line item · ${po.poNumber}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={saving || !f.description || f.monthlyRate === ''} onClick={save}>{editing ? 'Save' : 'Add line'}</button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Line number" required error={errors.lineNumber}><input className={`input ${errors.lineNumber ? 'input-error' : ''}`} value={f.lineNumber} onChange={set('lineNumber')} /></Field>
        <Field label="Role / description" required error={errors.description}><input className="input" value={f.description} onChange={set('description')} /></Field>
        <Field label={`Monthly rate (${po.currency})`} required error={errors.monthlyRate}><input type="number" min="0" className="input" value={f.monthlyRate} onChange={set('monthlyRate')} /></Field>
        <Field label="Headcount (slots)" required error={errors.headcount} hint={editing ? `${taken} slot(s) currently taken` : ''}>
          <input type="number" min={Math.max(1, taken)} className={`input ${errors.headcount ? 'input-error' : ''}`} value={f.headcount} onChange={set('headcount')} />
        </Field>
        <Field label={`Budget (${po.currency})`} required={editing} error={errors.allocatedAmount} className="sm:col-span-2"
          hint={editing ? 'Total amount allocated to this line.' : 'Leave empty to use rate × headcount × PO months.'}>
          <input type="number" min="0" className="input" value={f.allocatedAmount ?? ''} onChange={set('allocatedAmount')} />
        </Field>
      </div>
      {rateChanged && (
        <div className="mt-4 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
          <Toggle checked={!!f.applyRateToCurrent} onChange={(v) => setF({ ...f, applyRateToCurrent: v })}
            label="Also apply the new rate to current employees on this line"
            description="Otherwise only new hires get it. Applies to their whole current assignment when invoices are generated; issued invoices never change." />
        </div>
      )}
    </Modal>
  )
}

function NewPoModal({ open, onClose, projects, onCreated }) {
  const toast = useToast()
  const [form, setForm] = useState({ poNumber: '', projectId: '', startDate: '', endDate: '', currency: defaultCurrency() })
  const [lines, setLines] = useState([{ ...blankLine(), lineNumber: '10' }])
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) setForm((f) => (f.poNumber ? f : { ...f, currency: defaultCurrency() })) }, [open])

  const months = useMemo(() => {
    if (!form.startDate || !form.endDate) return 0
    const [ys, ms] = form.startDate.split('-').map(Number)
    const [ye, me] = form.endDate.split('-').map(Number)
    return Math.max(0, (ye - ys) * 12 + (me - ms) + 1)
  }, [form.startDate, form.endDate])

  const setLine = (i, k, v) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const total = lines.reduce((s, l) => s + (Number(l.allocatedAmount) || Number(l.monthlyRate || 0) * Number(l.headcount || 0) * months), 0)

  const submit = async () => {
    setSaving(true)
    try {
      await api.post('/api/purchase-orders', {
        ...form,
        projectId: form.projectId ? Number(form.projectId) : null,
        lineItems: lines.map((l) => ({
          lineNumber: l.lineNumber, description: l.description, monthlyRate: Number(l.monthlyRate),
          headcount: Number(l.headcount), allocatedAmount: l.allocatedAmount === '' ? null : Number(l.allocatedAmount),
        })),
      })
      toast.success('Purchase order created', `${form.poNumber.toUpperCase()} with ${lines.length} line item(s)`)
      setForm({ poNumber: '', projectId: '', startDate: '', endDate: '', currency: defaultCurrency() })
      setLines([{ ...blankLine(), lineNumber: '10' }]); setErrors({})
      onCreated(); onClose()
    } catch (e) {
      setErrors(e.fieldErrors || {})
      toast.error('Could not create PO', Object.values(e.fieldErrors || {})[0] || e.message)
    } finally { setSaving(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="New purchase order" width="max-w-3xl"
      footer={<>
        <span className="mr-auto self-center text-sm text-slate-500">Total PO value: <b className="text-slate-900 dark:text-slate-100">{money(total, form.currency)}</b></span>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={saving} onClick={submit}>Create PO</button>
      </>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="PO number" required error={errors.poNumber}><input className={`input ${errors.poNumber ? 'input-error' : ''}`} placeholder="PO-2027-001" value={form.poNumber} onChange={(e) => setForm({ ...form, poNumber: e.target.value })} /></Field>
        <Field label="Project" required error={errors.projectId}>
          <select className={`input ${errors.projectId ? 'input-error' : ''}`} value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
            <option value="">Select a project…</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Start date" required error={errors.startDate}><input type="date" className="input" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
        <Field label="End date" required error={errors.endDate} hint={months ? `${months} month(s)` : ''}><input type="date" className={`input ${errors.endDate ? 'input-error' : ''}`} value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
        <Field label="Currency"><input className="input" maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} /></Field>
      </div>
      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <p className="label mb-0">Line items</p>
          {errors.lineItems && <p className="text-xs text-rose-600">{errors.lineItems}</p>}
          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setLines((l) => [...l, { ...blankLine(), lineNumber: String((l.length + 1) * 10) }])}><Plus className="h-3 w-3" />Add line</button>
        </div>
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-12 gap-2">
              <input className="input col-span-2" placeholder="Line #" value={l.lineNumber} onChange={(e) => setLine(i, 'lineNumber', e.target.value)} />
              <input className="input col-span-4" placeholder="Role / description" value={l.description} onChange={(e) => setLine(i, 'description', e.target.value)} />
              <input className="input col-span-2" type="number" min="0" placeholder="Rate/mo" value={l.monthlyRate} onChange={(e) => setLine(i, 'monthlyRate', e.target.value)} />
              <input className="input col-span-1" type="number" min="1" title="Headcount" value={l.headcount} onChange={(e) => setLine(i, 'headcount', e.target.value)} />
              <input className="input col-span-2" type="number" min="0" placeholder={`Budget (auto ${money(Number(l.monthlyRate || 0) * Number(l.headcount || 0) * months, form.currency, true)})`} value={l.allocatedAmount} onChange={(e) => setLine(i, 'allocatedAmount', e.target.value)} />
              <button className="btn-ghost col-span-1 px-0" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">Leave budget empty to default to rate × headcount × PO months.</p>
      </div>
    </Modal>
  )
}
