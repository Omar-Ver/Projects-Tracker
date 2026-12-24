import { useEffect, useMemo, useState } from 'react'
import { lazy } from '../lib/lazy'
import Deferred from '../lib/Deferred'
import { useSearchParams } from 'react-router-dom'
import { FileStack, Plus, Search, FilterX, Briefcase, GitMerge, ChevronDown } from 'lucide-react'
import { api, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { money } from '../format'
import { Empty, PageHeader, Tabs, useDebounced, CardSkeleton } from '../components/ui'
import { PoCard } from '../components/po'
import { ClientFilter, clientMatches, useClients } from '../components/Clients'

// the new-PO and merge forms: downloaded the first time they are opened
const NewPoModal = lazy(() => import('../components/po-parts/PoForms'), 'NewPoModal')
const MergePoModal = lazy(() => import('../components/po-parts/PoForms'), 'MergePoModal')
import { AssignPoModal, OpenPositionsList, PoMissingBadge, PositionModal } from '../components/Positions'

/** All POs, or (client given) only that client's, shown inside its page. */
export default function PurchaseOrders({ client } = {}) {
  const { version, refresh } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const [params] = useSearchParams()
  const [q, setQ] = useState(params.get('po') || '')
  const [project, setProject] = useState('')
  const clientsInfo = useClients()
  const [clientPick, setClientPick] = useState(params.get('client') || '')   // '' all, 'none', or a client id
  const clientId = client ? String(client.id) : clientPick
  // the dashboard filters by client name ('none' = projects without one)
  const clientParam = client ? client.name : clientPick === 'none' ? 'none' : clientsInfo.byId.get(clientPick)?.name || ''
  const ofClient = (projectId) => clientMatches(clientId, clientsInfo.clientOf(projectId))
  const [spoc, setSpoc] = useState(params.get('spoc') || '')
  const [status, setStatus] = useState('ALL')
  const dq = useDebounced(q, 250)
  const [data, setData] = useState(null)
  const [projects, setProjects] = useState([])
  const [fullPos, setFullPos] = useState([])
  const [creating, setCreating] = useState(false)
  const [waitingOpen, setWaitingOpen] = useState(false)   // "Positions waiting for a PO": always starts minimized
  const [merging, setMerging] = useState(false)
  // the project and SPOC lists narrow each other (a picked value stays listed)
  const spocs = useMemo(() => [...new Set(fullPos.filter((p) => (!project || p.projectName === project) && ofClient(p.projectId)).map((p) => p.spocName).filter(Boolean)
    .concat(spoc && spoc !== 'none' ? [spoc] : []))].sort((a, b) => a.localeCompare(b)), [fullPos, project, spoc, clientId, clientsInfo]) // eslint-disable-line react-hooks/exhaustive-deps
  const clientProjects = useMemo(() => projects.filter((pr) => clientMatches(clientId, pr.clientId)), [projects, clientId])
  const projectsShown = useMemo(() => (spoc ? clientProjects.filter((pr) => pr.name === project
    || fullPos.some((p) => p.projectName === pr.name && (spoc === 'none' ? !p.spocName : p.spocName === spoc))) : clientProjects)
    .slice().sort((a, b) => a.name.localeCompare(b.name)), [clientProjects, fullPos, spoc, project])

  const clientLoading = !!clientId && clientId !== 'none' && !clientParam && !clientsInfo.clients
  useEffect(() => {
    if (clientLoading) return undefined   // the client's name is still loading
    const stop = new AbortController()    // typing on: the earlier search is stopped, so a late answer can't replace a newer one
    api.get('/api/dashboard' + qs({ q: dq, project, spoc, client: clientParam }), { signal: stop.signal }).then(setData).catch((e) => toast.error('Could not load POs', e.message))
    return () => stop.abort()
  }, [dq, project, spoc, clientParam, clientLoading, version]) // eslint-disable-line
  const [waiting, setWaiting] = useState([]) // open positions with no PO yet
  const [newPosition, setNewPosition] = useState(false)
  const [assigning, setAssigning] = useState(null)
  useEffect(() => {
    Promise.all([api.get('/api/projects'), api.get('/api/purchase-orders'), api.get('/api/vacancies?status=OPEN')])
      .then(([p, o, v]) => { setProjects(p); setFullPos(o); setWaiting(v.filter((x) => x.poMissing)) }).catch(() => {})
  }, [version])
  const waitingShown = waiting.filter((v) => (!project || v.projectName === project) && ofClient(v.projectId)
    && (!spoc || (projects.find((p) => p.id === v.projectId)?.spocName || 'none') === spoc))

  // POs with a line over its limit first (the rest keep their order)
  const list = useMemo(() => (data?.purchaseOrders || []).filter((p) => status === 'ALL' || p.status === status)
    .map((p, i) => [p, i]).sort((a, b) => (b[0].overLimitLines > 0) - (a[0].overLimitLines > 0) || a[1] - b[1]).map(([p]) => p), [data, status])
  const count = (s) => (data?.purchaseOrders || []).filter((p) => s === 'ALL' || p.status === s).length

  return (
    <div>
      {client ? can.po.edit && <div className="mb-4 flex flex-wrap justify-end gap-2 print:hidden">
        {can.del.pos && <button className="btn-secondary" onClick={() => setMerging(true)} title="Merge two POs into one"><GitMerge className="h-4 w-4" />Merge POs</button>}
        <button className="btn-secondary" onClick={() => setNewPosition(true)}><Briefcase className="h-4 w-4" />Open position</button>
        <button className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />New PO</button>
      </div> : <PageHeader title="Purchase Orders" subtitle="POs, their line items (billable slots), assigned staff and open vacancies"
        actions={can.po.edit && <>
          {can.del.pos && <button className="btn-secondary" onClick={() => setMerging(true)} title="Merge two POs into one"><GitMerge className="h-4 w-4" />Merge POs</button>}
          <button className="btn-secondary" onClick={() => setNewPosition(true)}><Briefcase className="h-4 w-4" />Open position</button>
          <button className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />New PO</button>
        </>} />}

      {waitingShown.length > 0 && (
        <div className="card mb-5 border-amber-300 p-4 dark:border-amber-500/40">
          {/* the header minimizes / expands the list; it starts minimized on every visit */}
          <h2 className="text-sm font-semibold">
            <button type="button" onClick={() => setWaitingOpen((o) => !o)} aria-expanded={waitingOpen} aria-controls="po-waiting-list"
              className="flex w-full flex-wrap items-center gap-2 rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
              <PoMissingBadge />Positions waiting for a PO ({waitingShown.length})
              <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                {waitingOpen ? 'Minimize' : 'Show'}
                <ChevronDown className={`h-4 w-4 transition-transform ${waitingOpen ? 'rotate-180' : ''}`} />
              </span>
            </button>
          </h2>
          {waitingOpen && <div id="po-waiting-list" className="mt-1">
            <p className="mb-3 text-xs text-slate-500">Opened before their PO arrived. When the PO comes in, create it here, then <b>Assign PO</b> to put the position on its line so you can hire and bill on it.</p>
            <OpenPositionsList rows={waitingShown} onAssign={setAssigning} />
          </div>}
        </div>
      )}

      <div className="card mb-5 flex flex-col gap-3 p-4 md:flex-row md:flex-wrap md:items-center">
        <div className="relative flex-1 md:min-w-[18rem]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search PO #, project, line item, employee…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {!client && <ClientFilter value={clientPick} onChange={(v) => { setClientPick(v); setProject('') }} clients={clientsInfo.list} withNone={clientsInfo.projects.some((p) => !p.clientId)} className="md:w-48" />}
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
        {(q || project || spoc || clientPick) && <button className="btn-secondary px-2.5" onClick={() => { setQ(''); setProject(''); setSpoc(''); setClientPick('') }} title="Clear filters"><FilterX className="h-4 w-4" /></button>}
      </div>

      {data && list.length > 0 && (
        <p className="mb-3 text-xs text-slate-500">
          {list.length} PO(s) · total value {money(list.reduce((s, p) => s + Number(p.metrics.totalValue), 0), [...new Set(list.map((p) => p.currency))].length === 1 ? list[0].currency : undefined)}
          {' '}· click a PO to see its line items, staff, actions and change history
        </p>
      )}
      <div className="space-y-4">
        {!data && [0, 1, 2].map((i) => <CardSkeleton key={i} lines={2} />)}
        {list.map((po) => (
          <PoCard key={po.poId} po={po} expandAll={!!dq && list.length <= 3} fullPo={fullPos.find((x) => x.id === po.poId)} projects={projects} onChanged={refresh} />
        ))}
        {data && list.length === 0 && <div className="card"><Empty icon={FileStack} title="No purchase orders found">{can.po.edit ? 'Create a PO, or change the filters.' : 'Change the filters.'}</Empty></div>}
      </div>

      <PositionModal open={newPosition} client={client} onClose={() => setNewPosition(false)} />
      <AssignPoModal vacancy={assigning} onClose={() => setAssigning(null)} />
      <Deferred open={creating}><NewPoModal open={creating} onClose={() => setCreating(false)} client={client} projects={client ? clientProjects : projects} onCreated={refresh} /></Deferred>
      <Deferred open={merging}><MergePoModal open={merging} onClose={() => setMerging(false)} pos={client ? fullPos.filter((p) => String(p.clientId) === String(client.id)) : fullPos} onDone={refresh} /></Deferred>
    </div>
  )
}
