import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FileStack, Plus, Search, FilterX, Briefcase, GitMerge } from 'lucide-react'
import { api, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { money } from '../format'
import { Empty, PageHeader, Spinner, Tabs, useDebounced } from '../components/ui'
import { MergePoModal, NewPoModal, PoCard } from '../components/po'
import { AssignPoModal, OpenPositionsList, PoMissingBadge, PositionModal } from '../components/Positions'

export default function PurchaseOrders() {
  const { version, refresh } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const [params] = useSearchParams()
  const [q, setQ] = useState(params.get('po') || '')
  const [project, setProject] = useState('')
  const [spoc, setSpoc] = useState(params.get('spoc') || '')
  const [status, setStatus] = useState('ALL')
  const dq = useDebounced(q, 250)
  const [data, setData] = useState(null)
  const [projects, setProjects] = useState([])
  const [fullPos, setFullPos] = useState([])
  const [creating, setCreating] = useState(false)
  const [merging, setMerging] = useState(false)
  // the project and SPOC lists narrow each other (a picked value stays listed)
  const spocs = useMemo(() => [...new Set(fullPos.filter((p) => !project || p.projectName === project).map((p) => p.spocName).filter(Boolean)
    .concat(spoc && spoc !== 'none' ? [spoc] : []))].sort((a, b) => a.localeCompare(b)), [fullPos, project, spoc])
  const projectsShown = useMemo(() => (spoc ? projects.filter((pr) => pr.name === project
    || fullPos.some((p) => p.projectName === pr.name && (spoc === 'none' ? !p.spocName : p.spocName === spoc))) : projects)
    .slice().sort((a, b) => a.name.localeCompare(b.name)), [projects, fullPos, spoc, project])

  useEffect(() => {
    api.get('/api/dashboard' + qs({ q: dq, project, spoc })).then(setData).catch((e) => toast.error('Could not load POs', e.message))
  }, [dq, project, spoc, version]) // eslint-disable-line
  const [waiting, setWaiting] = useState([]) // open positions with no PO yet
  const [newPosition, setNewPosition] = useState(false)
  const [assigning, setAssigning] = useState(null)
  useEffect(() => {
    Promise.all([api.get('/api/projects'), api.get('/api/purchase-orders'), api.get('/api/vacancies?status=OPEN')])
      .then(([p, o, v]) => { setProjects(p); setFullPos(o); setWaiting(v.filter((x) => x.poMissing)) }).catch(() => {})
  }, [version])
  const waitingShown = project ? waiting.filter((v) => v.projectName === project) : waiting

  // POs with a line over its limit first (the rest keep their order)
  const list = useMemo(() => (data?.purchaseOrders || []).filter((p) => status === 'ALL' || p.status === status)
    .map((p, i) => [p, i]).sort((a, b) => (b[0].overLimitLines > 0) - (a[0].overLimitLines > 0) || a[1] - b[1]).map(([p]) => p), [data, status])
  const count = (s) => (data?.purchaseOrders || []).filter((p) => s === 'ALL' || p.status === s).length

  return (
    <div>
      <PageHeader title="Purchase Orders" subtitle="POs, their line items (billable slots), assigned staff and open vacancies"
        actions={can.po.edit && <>
          {can.del.pos && <button className="btn-secondary" onClick={() => setMerging(true)} title="Merge two POs into one"><GitMerge className="h-4 w-4" />Merge POs</button>}
          <button className="btn-secondary" onClick={() => setNewPosition(true)}><Briefcase className="h-4 w-4" />Open position</button>
          <button className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />New PO</button>
        </>} />

      {waitingShown.length > 0 && (
        <div className="card mb-5 border-amber-300 p-4 dark:border-amber-500/40">
          <h2 className="mb-1 flex flex-wrap items-center gap-2 text-sm font-semibold">
            <PoMissingBadge />Positions waiting for a PO ({waitingShown.length})
          </h2>
          <p className="mb-3 text-xs text-slate-500">Opened before their PO arrived. When the PO comes in, create it here, then <b>Assign PO</b> to put the position on its line so you can hire and bill on it.</p>
          <OpenPositionsList rows={waitingShown} onAssign={setAssigning} />
        </div>
      )}

      <div className="card mb-5 flex flex-col gap-3 p-4 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search PO #, project, line item, employee…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input md:w-56" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
          <option value="">All projects</option>
          {projectsShown.map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
        </select>
        <select className="input md:w-52" value={spoc} onChange={(e) => setSpoc(e.target.value)} aria-label="Client SPOC">
          <option value="">All SPOCs</option>
          {spocs.map((s) => <option key={s} value={s}>{s}</option>)}
          <option value="none">No SPOC yet</option>
        </select>
        <Tabs active={status} onChange={setStatus} tabs={[
          { key: 'ALL', label: 'All', count: count('ALL') }, { key: 'ACTIVE', label: 'Active', count: count('ACTIVE') },
          { key: 'ENDED', label: 'Ended', count: count('ENDED') }, { key: 'CLOSED', label: 'Closed', count: count('CLOSED') },
        ]} />
        {(q || project || spoc) && <button className="btn-secondary px-2.5" onClick={() => { setQ(''); setProject(''); setSpoc('') }} title="Clear filters"><FilterX className="h-4 w-4" /></button>}
      </div>

      {data && list.length > 0 && (
        <p className="mb-3 text-xs text-slate-500">
          {list.length} PO(s) · total value {money(list.reduce((s, p) => s + Number(p.metrics.totalValue), 0), [...new Set(list.map((p) => p.currency))].length === 1 ? list[0].currency : undefined)}
          {' '}· click a PO to see its line items, staff, actions and change history
        </p>
      )}
      <div className="space-y-4">
        {!data && <div className="flex justify-center p-16"><Spinner /></div>}
        {list.map((po) => (
          <PoCard key={po.poId} po={po} expandAll={!!dq && list.length <= 3} fullPo={fullPos.find((x) => x.id === po.poId)} projects={projects} onChanged={refresh} />
        ))}
        {data && list.length === 0 && <div className="card"><Empty icon={FileStack} title="No purchase orders found">{can.po.edit ? 'Create a PO, or change the filters.' : 'Change the filters.'}</Empty></div>}
      </div>

      <PositionModal open={newPosition} onClose={() => setNewPosition(false)} />
      <AssignPoModal vacancy={assigning} onClose={() => setAssigning(null)} />
      <NewPoModal open={creating} onClose={() => setCreating(false)} projects={projects} onCreated={refresh} />
      <MergePoModal open={merging} onClose={() => setMerging(false)} pos={fullPos} onDone={refresh} />
    </div>
  )
}
