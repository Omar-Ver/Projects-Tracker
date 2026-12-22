import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ChevronRight, Pencil, Trash2, History as HistoryIcon, Users, Lock } from 'lucide-react'
import { lazy } from '../lib/lazy'
import { api, qs, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { money } from '../format'
import { ConfirmDialog, Empty, Tabs, Skeleton, CardSkeleton, StatusBadge, employeeStatus, TableSkeleton } from '../components/ui'
import { ClientAccessModal, ClientLogoButton, ClientModal, RestrictedTag, useClients } from '../components/Clients'
import { PoStateTag } from '../components/PoTiming'
import { AssignPoModal, OpenPositionsList } from '../components/Positions'
import HistoryTimeline from '../components/History'

// the tabs reuse the existing pages, limited to this client
const Projects = lazy(() => import('./Projects'))
const PurchaseOrders = lazy(() => import('./PurchaseOrders'))

const TABS = ['projects', 'spocs', 'pos', 'people', 'history']

/** One client: its totals, then its projects, SPOCs, POs, staff and change history. */
export default function ClientPage() {
  const { id } = useParams()
  const { can } = useAuth()
  const { version, refresh } = useSystem()
  const toast = useToast()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'projects'
  const setTab = (t) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); return n }, { replace: true })
  const { clients, projects } = useClients()
  const client = clients?.find((c) => String(c.id) === String(id))
  const mine = useMemo(() => projects.filter((p) => String(p.clientId) === String(id)), [projects, id])
  const [dash, setDash] = useState(null)
  const [pos, setPos] = useState(null)
  const [people, setPeople] = useState(null)
  const [openPos, setOpenPos] = useState([])
  const [editing, setEditing] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [assigning, setAssigning] = useState(null)

  useEffect(() => {
    if (!client) return
    api.get('/api/dashboard' + qs({ client: client.name })).then(setDash).catch(() => setDash({}))
    api.get('/api/purchase-orders').then(setPos).catch(() => setPos([]))
    api.get('/api/employees').then((e) => setPeople(e.filter((x) => x.status !== 'RESIGNED' && x.projectName))).catch(() => setPeople([]))
    api.get('/api/vacancies?status=OPEN').then(setOpenPos).catch(() => setOpenPos([]))
  }, [client?.id, client?.name, version]) // eslint-disable-line react-hooks/exhaustive-deps

  if (clients && !client) return <Navigate to="/clients" replace />

  const ids = new Set(mine.map((p) => p.id))
  const names = new Set(mine.map((p) => p.name))
  const myPos = (pos || []).filter((o) => ids.has(o.projectId))
  const myPeople = (people || []).filter((e) => names.has(e.projectName))
  const myOpen = openPos.filter((v) => ids.has(v.projectId))
  const t = dash?.totals
  // amounts are added up per currency, never across currencies (several = "EGP … + USD …")
  const perCurrency = (amountOf) => {
    const by = {}
    ;(dash?.purchaseOrders || []).forEach((po) => { by[po.currency] = (by[po.currency] || 0) + amountOf(po) })
    const list = Object.entries(by)
    return list.length ? list.map(([c, v]) => money(v, c)).join(' + ') : money(0, client?.defaultCurrency || undefined)
  }
  const billingOf = (po) => po.lineItems.reduce((a, li) => a + (li.users || []).filter((u) => u.active).reduce((x, u) => x + Number(u.monthlyRate || 0), 0), 0)

  const remove = async () => {
    setBusy(true)
    try {
      await api.del(`/api/clients/${client.id}`)
      toast.success('Client deleted', client.name)
      refresh(); navigate('/clients')
    } catch (e) { toast.error('Could not delete client', errorText(e)) } finally { setBusy(false) }
  }

  if (!client) return (
    <div><Skeleton className="mb-3 h-4 w-40" /><div className="mb-5 flex items-center gap-3"><Skeleton className="h-14 w-14 rounded-2xl" /><Skeleton className="h-8 w-64" /></div>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">{[0, 1, 2, 3, 4].map((i) => <CardSkeleton key={i} />)}</div><TableSkeleton rows={6} cols={5} /></div>
  )

  const kpis = [
    ['Active POs', dash ? String((dash.purchaseOrders || []).filter((p) => p.status === 'ACTIVE').length) : null],
    ['Total PO value', dash ? (dash.purchaseOrders ? perCurrency((po) => Number(po.metrics?.totalValue || 0)) : '—') : null],
    ['Billing now / mo', dash ? (dash.purchaseOrders ? perCurrency(billingOf) : '—') : null],
    ['Active staff', dash ? (t?.metrics ? `${t.metrics.activeEmployees + t.waiting.active}${t.metrics.resigningEmployees + t.waiting.resigning ? ` · ${t.metrics.resigningEmployees + t.waiting.resigning} resigning` : ''}${t.waiting.active + t.waiting.resigning ? ` · ${t.waiting.active + t.waiting.resigning} no PO yet` : ''}` : String(myPeople.length)) : null],
    ['Open positions', dash ? String(t?.metrics?.openVacancies ?? myOpen.length) : null],
  ]

  return (
    <div>
      <nav className="mb-3 flex items-center gap-1 text-sm text-slate-500" aria-label="Breadcrumb">
        <Link to="/clients" className="text-indigo-600 hover:underline dark:text-indigo-400">Clients</Link><ChevronRight className="h-3.5 w-3.5" /><span className="truncate">{client.name}</span>
      </nav>
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center">
        <ClientLogoButton client={client} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[22px] font-semibold tracking-tight text-slate-900 dark:text-white sm:text-[25px]">{client.name}{client.restricted && <RestrictedTag className="ml-2" />}</h1>
          <p className="text-[13px] text-slate-500">{[client.defaultCurrency && `Default currency ${client.defaultCurrency}`, `${client.projectCount} project${client.projectCount === 1 ? '' : 's'}`,
            `${client.spocNames.length} SPOC${client.spocNames.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</p>
          {client.notes && <p className="mt-1 whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">{client.notes}</p>}
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          {can.del.projects && client.projectCount === 0 && <button className="btn-ghost text-rose-600" onClick={() => setDeleting(true)}><Trash2 className="h-4 w-4" />Delete</button>}
          {can.clientAccess && !can.projects && <button className="btn-secondary" onClick={() => setSharing(true)}><Lock className="h-4 w-4" />Who can see it</button>}
          {can.projects && <button className="btn-secondary" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" />Edit client</button>}
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {kpis.map(([l, v]) => (
          <div key={l} className="card p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{l}</p>
            {v == null ? <Skeleton className="mt-2 h-6 w-20" /> : <p className="mt-1 break-words text-lg font-semibold tabular-nums">{v}</p>}
          </div>
        ))}
      </div>

      <Tabs active={tab} onChange={setTab} tabs={[
        { key: 'projects', label: 'Projects', count: client.projectCount },
        { key: 'spocs', label: 'SPOCs', count: client.spocNames.length },
        ...(can.see.pos ? [{ key: 'pos', label: 'Purchase orders', count: client.poCount }] : []),
        ...(can.see.employees ? [{ key: 'people', label: 'Staff & positions' }] : []),
        { key: 'history', label: 'History' },
      ]} />
      <div className="mt-4">
        {tab === 'projects' && <Projects client={client} />}
        {tab === 'spocs' && <SpocsTab client={client} projects={mine} pos={myPos} canOpen={can.see.spoc} />}
        {tab === 'pos' && can.see.pos && <PurchaseOrders client={client} />}
        {tab === 'people' && can.see.employees && (
          <div className="space-y-5">
            <StaffList people={people && myPeople} />
            <section className="card p-4">
              <h3 className="mb-3 text-sm font-semibold">Open positions ({myOpen.length})</h3>
              <OpenPositionsList rows={myOpen} onAssign={setAssigning} />
            </section>
          </div>
        )}
        {tab === 'history' && (
          <div className="card p-4">
            <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><HistoryIcon className="h-4 w-4 text-indigo-500" />Client changes</h3>
            <HistoryTimeline type="Client" id={client.id} compact />
            <p className="mt-4 text-xs text-slate-500">Each project's own changes are under its row in the Projects tab.</p>
          </div>
        )}
      </div>

      <AssignPoModal vacancy={assigning} onClose={() => setAssigning(null)} />
      <ClientAccessModal open={sharing} client={client} onClose={() => setSharing(false)} onSaved={refresh} />
      <ClientModal open={editing} client={client} onClose={() => setEditing(false)} onSaved={refresh} />
      <ConfirmDialog open={deleting} onClose={() => setDeleting(false)} onConfirm={remove} busy={busy} title="Delete client?" confirmLabel="Delete client" requireText={client.name}>
        <p>Delete <b>{client.name}</b>? It has no projects, so nothing else is removed. The deletion is recorded in the audit log.</p>
      </ConfirmDialog>
    </div>
  )
}

/** The client's SPOCs: the projects each looks after and their POs. */
function SpocsTab({ client, projects, pos, canOpen }) {
  const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()
  if (!client.spocNames.length) return <div className="card"><Empty icon={Users} title="No SPOCs yet">Set a client SPOC on one of its projects or POs.</Empty></div>
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {client.spocNames.map((s) => {
        const their = projects.filter((p) => same(p.spocName, s))
        const theirPos = pos.filter((o) => same(o.spocName, s))
        const email = their.find((p) => p.spocEmail)?.spocEmail || theirPos.find((o) => o.spocEmail)?.spocEmail
        const initials = s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
        const body = (
          <>
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sky-100 text-sm font-bold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">{initials}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{s}</p>
                <p className="truncate text-xs text-slate-500">{email || `${their.length} project${their.length === 1 ? '' : 's'} · ${theirPos.length} PO${theirPos.length === 1 ? '' : 's'}`}</p>
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500">{their.length} project{their.length === 1 ? '' : 's'} · {theirPos.length} PO{theirPos.length === 1 ? '' : 's'}</p>
            <div className="mt-2 flex flex-wrap gap-1">{[...new Set([...their.map((p) => p.name), ...theirPos.map((o) => o.projectName)])].map((n) => <span key={n} className="chip">{n}</span>)}</div>
          </>
        )
        return canOpen
          ? <Link key={s} to={`/spocs/${encodeURIComponent(s)}`} className="card block p-4 transition hover:shadow-md">{body}</Link>
          : <div key={s} className="card p-4">{body}</div>
      })}
    </div>
  )
}

/** The client's current staff (everyone not resigned on one of its projects). */
function StaffList({ people }) {
  if (!people) return <TableSkeleton rows={5} cols={4} />
  if (!people.length) return <div className="card"><Empty icon={Users} title="No staff yet">People show here once they are put on one of this client's projects.</Empty></div>
  const rows = [...people].sort((a, b) => (a.projectName || '').localeCompare(b.projectName || '') || a.fullName.localeCompare(b.fullName))
  return (
    <section className="card overflow-hidden">
      <h3 className="border-b border-slate-200 p-4 text-sm font-semibold dark:border-slate-800">Staff ({rows.length})</h3>
      <div className="overflow-x-auto">
        <table className="table-stack min-w-full divide-y divide-slate-200 dark:divide-slate-800">
          <thead><tr><th className="th">Name</th><th className="th">Role</th><th className="th">Project</th><th className="th">PO</th><th className="th">Status</th></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((e) => (
              <tr key={e.id}>
                <td className="td"><Link className="font-medium text-indigo-600 hover:underline dark:text-indigo-400" to={`/employees/${e.id}`}>{e.fullName}</Link><p className="text-xs text-slate-500">{e.employeeId}</p></td>
                <td className="td">{e.role || '—'}</td>
                <td className="td">{e.projectName}</td>
                <td className="td text-sm">{e.currentPoNumber ? <>{e.currentPoNumber} · L{e.currentLineNumber} <PoStateTag state={e.poState} /></> : '—'}</td>
                <td className="td"><StatusBadge status={employeeStatus(e)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
