import { SeniorityBadge, SeniorityInput, levelInTitle } from '../components/Seniority'
import { useEffect, useMemo, useState } from 'react'
import { lazy } from '../lib/lazy'
import Deferred from '../lib/Deferred'
import { Link } from 'react-router-dom'
import { FolderKanban, Plus, Search, Pencil, Trash2, History as HistoryIcon, ArrowRight, Briefcase, GitMerge } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money, posId } from '../format'
import { ConfirmDialog, Empty, IconButton, Modal, PageHeader, ProgressBar, StatusBadge, Tabs, employeeStatus, TableSkeleton } from '../components/ui'
import { NO_TEAM, TeamFilter, TeamInput, teamMatches, useTeams } from '../components/Teams'
// the project form: downloaded the first time it is opened
const ProjectModal = lazy(() => import('../components/po-parts/PoForms'), 'ProjectModal')
import HistoryTimeline from '../components/History'
import { PoStateTag } from '../components/PoTiming'
import { AssignPoModal, OpenPositionsList, PoMissingBadge, PositionModal } from '../components/Positions'
import { DeleteVacancyDialog } from '../components/VacancyEdit'

/** All projects, or (client given) only that client's, shown inside its page. */
export default function Projects({ client } = {}) {
  const { version, refresh } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const [projects, setProjects] = useState(null)
  const [metrics, setMetrics] = useState({})
  const [pos, setPos] = useState([])
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [viewing, setViewing] = useState(null)
  const [busy, setBusy] = useState(false)
  const [openPos, setOpenPos] = useState([]) // open vacancies, incl. ones waiting for a PO
  const [newPosition, setNewPosition] = useState(null) // '' = any project, or a project id
  const [assigning, setAssigning] = useState(null)
  const [deletingPos, setDeletingPos] = useState(null)   // an open or on-hold position about to be deleted
  const [editingPos, setEditingPos] = useState(null)   // an open or on-hold position whose details are being changed
  const [merging, setMerging] = useState(false)
  // teams: current people and live positions (open or on hold) of each project
  const [people, setPeople] = useState([])
  const [livePos, setLivePos] = useState([])
  const [allVac, setAllVac] = useState([])   // every vacancy, for a project's Positions tab
  const [team, setTeam] = useState('')
  const allTeams = useTeams()
  // inside a client's page: only the teams its people and positions are in
  const teams = useMemo(() => {
    if (!client) return allTeams
    const names = new Set((projects || []).map((p) => p.name)), ids = new Set((projects || []).map((p) => p.id))
    const used = new Set([...people.filter((e) => names.has(e.projectName)), ...livePos.filter((v) => ids.has(v.projectId))]
      .map((x) => (x.team || '').trim().toLowerCase()).filter(Boolean))
    return allTeams.filter((t) => used.has(t.trim().toLowerCase()))
  }, [client, allTeams, projects, people, livePos])
  const [viewTab, setViewTab] = useState('overview')

  useEffect(() => {
    Promise.all([api.get('/api/projects'), api.get('/api/dashboard'), api.get('/api/purchase-orders'), api.get('/api/vacancies'),
      api.get('/api/employees').catch(() => [])])
      .then(([p, d, o, all, emps]) => {
        const v = all.filter((x) => x.status === 'OPEN')
        setLivePos(all.filter((x) => x.status === 'OPEN' || x.status === 'ON_HOLD'))
        setAllVac(all)
        setPeople(emps.filter((e) => e.status !== 'RESIGNED' && e.projectName))
        setOpenPos(v)
        setProjects(client ? p.filter((x) => String(x.clientId) === String(client.id)) : p)
        setMetrics(Object.fromEntries(d.projects.map((r) => [r.projectId, { ...r.metrics, noPo: r.waitingForPo }])))
        setPos(o)
      })
      .catch((e) => { setProjects([]); toast.error('Could not load projects', e.message) })
  }, [version, client?.id]) // eslint-disable-line

  // who is on a project now, and its live positions
  const peopleOf = (p) => people.filter((e) => e.projectName === p.name)
  const livePositionsOf = (p) => livePos.filter((v) => v.projectId === p.id)
  // a team filter keeps the projects that have someone (or a position) in that team
  const inTeam = (p) => !team || peopleOf(p).some((e) => teamMatches(e.team, team)) || livePositionsOf(p).some((v) => teamMatches(v.team, team))
  const rows = useMemo(() => (projects || []).filter((p) => inTeam(p) && (!q
    || [p.name, p.clientName, p.description, p.spocName].some((v) => v && v.toLowerCase().includes(q.toLowerCase())))), [projects, q, team, people, livePos]) // eslint-disable-line react-hooks/exhaustive-deps

  // a PO belongs to a project as its owner, or shared (people of that project work on it)
  const onProject = (po, id) => po.projectId === id || (po.sharedProjectIds || []).includes(id)
  const currencyOf = (projectId) => {
    const cs = [...new Set(pos.filter((p) => onProject(p, projectId)).map((p) => p.currency))]
    return cs.length === 1 ? cs[0] : undefined
  }

  const positionsOf = (id) => openPos.filter((v) => v.projectId === id)
  const missingPo = (id) => positionsOf(id).filter((v) => v.poMissing).length

  const remove = async () => {
    setBusy(true)
    try {
      await api.del(`/api/projects/${deleting.id}`)
      toast.success('Project deleted', deleting.name)
      setDeleting(null)
      setViewing(null)
      refresh()
    } catch (e) { toast.error('Could not delete project', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <div>
      {(() => {
        const actions = <>
          {can.del.projects && <button className="btn-secondary" onClick={() => setMerging(true)} title="Merge two projects into one"><GitMerge className="h-4 w-4" />Merge projects</button>}
          {can.po.positions && <button className="btn-secondary" onClick={() => setNewPosition('')}><Briefcase className="h-4 w-4" />Open position</button>}
          {can.projects && <button className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />New project</button>}
        </>
        // inside a client's page the page title is the client's; only the buttons show here
        return client ? <div className="mb-4 flex flex-wrap justify-end gap-2 print:hidden">{actions}</div>
          : <PageHeader title="Projects" subtitle="Client projects and the purchase orders that fund them" actions={actions} />
      })()}

      <div className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-slate-800 md:flex-row md:items-center">
          <div className="relative w-full md:max-w-md md:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search by project, client, SPOC or description…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <TeamFilter value={team} onChange={setTeam} teams={teams} className="w-full md:w-60" />
          {team && <span className="text-xs text-slate-500">{rows.length} project{rows.length === 1 ? '' : 's'} with {team === NO_TEAM ? 'people without a team' : <>the <b>{team}</b> team</>}</span>}
        </div>
        <div className="overflow-x-auto">
          <table className="table-stack min-w-full divide-y divide-slate-200 dark:divide-slate-800">
            <thead><tr>
              <th className="th">Project</th><th className="th text-center">POs</th><th className="th text-center">PO value</th>
              <th className="th w-52 text-center">Utilized</th><th className="th text-center">Active staff</th><th className="th text-center">Open vacancies</th><th className="th" />
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((p) => {
                const m = metrics[p.id]
                const cur = currencyOf(p.id)
                return (
                  <tr key={p.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40" onClick={() => { setViewTab(team ? 'teams' : 'overview'); setViewing(p) }}>
                    <td className="td"><p className="font-semibold">{p.name}</p>{!client && <p className="text-xs text-slate-500">{p.clientName || '—'}</p>}
                      {p.spocName && <p className="text-xs text-slate-500">SPOC: <span className="font-medium text-slate-700 dark:text-slate-200">{p.spocName}</span></p>}
                      {team && <p className="text-xs text-indigo-700 dark:text-indigo-300">{plural(peopleOf(p).filter((e) => teamMatches(e.team, team)).length, 'person', 'people')} · {plural(livePositionsOf(p).filter((v) => teamMatches(v.team, team)).length, 'position')} in this team</p>}</td>
                    <td className="td text-center">{p.poCount + (p.sharedPoCount || 0)}{p.sharedPoCount > 0 && <p className="text-[10px] text-slate-500">{p.sharedPoCount} shared</p>}</td>
                    <td className="td text-center tabular-nums">{m ? money(m.totalValue, cur) : '—'}</td>
                    <td className="td text-center">{m ? <div className="mx-auto max-w-[12rem]"><ProgressBar value={m.utilizationPct} /><span className="mt-1 block text-xs text-slate-500">{money(m.utilized, cur)} · {m.utilizationPct}%</span></div> : '—'}</td>
                    <td className="td text-center">{(m?.activeEmployees ?? 0) + (m?.noPo ?? 0)}{m?.noPo > 0 && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">{m.noPo} no PO yet</p>}</td>
                    <td className="td text-center">
                      {(m?.openVacancies ?? 0) + missingPo(p.id)}
                      {missingPo(p.id) > 0 && <p className="mt-1"><PoMissingBadge /> <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">×{missingPo(p.id)}</span></p>}
                    </td>
                    <td className="td">
                      <div className="flex justify-end gap-0.5">
                        <IconButton icon={HistoryIcon} label="Change history" onClick={() => { setViewTab('overview'); setViewing(p) }} />
                        {can.projects && <IconButton icon={Pencil} label="Edit project" onClick={() => setEditing(p)} />}
                        {can.del.projects && <IconButton icon={Trash2} label="Delete project" danger onClick={() => setDeleting(p)} />}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!projects && <TableSkeleton rows={6} cols={5} />}
          {projects && rows.length === 0 && <Empty icon={FolderKanban} title={q ? 'No matching projects' : 'No projects yet'}>{can.projects && !q ? (client ? `Add ${client.name}'s first project with New project.` : 'Create your first project to start adding purchase orders.') : ''}</Empty>}
        </div>
      </div>

      {/* Project detail: POs + change history */}
      <Modal open={!!viewing} onClose={() => setViewing(null)} title={viewing?.name} width={viewTab === 'positions' ? 'max-w-5xl' : 'max-w-3xl'}
        footer={viewing && <>
          {can.del.projects && <button className="btn-ghost mr-auto text-rose-600" onClick={() => setDeleting(viewing)}><Trash2 className="h-4 w-4" />Delete</button>}
          {can.projects && <button className="btn-secondary" onClick={() => setEditing(viewing)}><Pencil className="h-4 w-4" />Edit</button>}
          <button className="btn-primary" onClick={() => setViewing(null)}>Close</button>
        </>}>
        {viewing && (
          <Tabs active={viewTab} onChange={setViewTab}
            tabs={[{ key: 'overview', label: 'Overview' },
              { key: 'positions', label: `Positions (${projectPositions(viewing, peopleOf(viewing), allVac).filter((r) => r.kind !== 'CANCELLED').length})` },
              { key: 'teams', label:`Teams (${new Set([...peopleOf(viewing), ...livePositionsOf(viewing)].map((x) => (x.team || '').trim().toLowerCase())).size})` }]} />
        )}
        {viewing && viewTab === 'positions' && <ProjectPositions rows={projectPositions(viewing, peopleOf(viewing), allVac)} onAssign={setAssigning} canAssign={can.po.assign} onEdit={can.po.positions ? setEditingPos : null} onDelete={can.deletePositions ? setDeletingPos : null} />}
        {viewing && viewTab === 'teams' &&<ProjectTeams people={peopleOf(viewing)} positions={livePositionsOf(viewing)} team={team} onTeam={setTeam} teams={teams} />}
        {viewing && viewTab === 'overview' && (
          <div className="mt-4 space-y-7">
            <div className="grid gap-4 sm:grid-cols-2">
              <div><p className="label">Client</p><p className="text-sm">{viewing.clientId && !client
                ? <Link className="font-medium text-indigo-600 hover:underline dark:text-indigo-400" to={`/clients/${viewing.clientId}`}>{viewing.clientName}</Link> : viewing.clientName || '—'}</p></div>
              <div><p className="label">Client SPOC</p><p className="text-sm">{viewing.spocName
                ? <>{can.see.spoc ? <Link className="font-medium text-indigo-600 hover:underline dark:text-indigo-400" to={`/spocs/${encodeURIComponent(viewing.spocName)}`}>{viewing.spocName}</Link> : viewing.spocName}
                  {viewing.spocEmail && <span className="text-slate-500"> · {viewing.spocEmail}</span>}</>
                : <span className="text-slate-500">Not set{can.projects ? ' (Edit to add one)' : ''}</span>}</p></div>
              <div><p className="label">Purchase orders</p><p className="text-sm">{viewing.poCount} own{viewing.sharedPoCount > 0 ? ` · ${viewing.sharedPoCount} shared with another project` : ''}</p></div>
              {viewing.description && <div className="sm:col-span-2"><p className="label">Description</p><p className="whitespace-pre-line text-sm">{viewing.description}</p></div>}
            </div>
            <section>
              <h3 className="mb-2 text-sm font-semibold">Purchase orders</h3>
              {pos.filter((o) => onProject(o, viewing.id)).length === 0 ? <p className="text-sm text-slate-500">No purchase orders yet.</p> : (
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {pos.filter((o) => onProject(o, viewing.id)).map((o) => (
                    <li key={o.id}>
                      <Link to={`/purchase-orders?po=${encodeURIComponent(o.poNumber)}`} className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <span className="font-semibold">{o.poNumber}</span><StatusBadge status={o.status} />
                        {o.projectId !== viewing.id && <span className="rounded bg-sky-50 px-1.5 text-xs font-medium text-sky-700 dark:bg-sky-500/10 dark:text-sky-300">shared · owned by {o.projectName}</span>}
                        <span className="text-slate-500">{fmtDate(o.startDate)} → {fmtDate(o.endDate)}</span>
                        <span className="ml-auto tabular-nums">{money(o.totalValue, o.currency)}</span>
                        <ArrowRight className="h-4 w-4 text-slate-400" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <div className="mb-2 flex items-center gap-2">
                <h3 className="text-sm font-semibold">Open positions ({positionsOf(viewing.id).length})</h3>
                {can.po.positions && <button className="btn-secondary ml-auto px-2.5 py-1.5 text-xs" onClick={() => setNewPosition(viewing.id)}><Plus className="h-3.5 w-3.5" />Open position</button>}
              </div>
              <OpenPositionsList rows={positionsOf(viewing.id)} onAssign={setAssigning} compact />
            </section>
            <section>
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><HistoryIcon className="h-4 w-4 text-indigo-500" />Change history</h3>
              <HistoryTimeline type="Project" id={viewing.id} compact />
            </section>
          </div>
        )}
      </Modal>

      <PositionModal open={newPosition !== null} projectId={newPosition || undefined} client={client} onClose={() => setNewPosition(null)} />
      <AssignPoModal vacancy={assigning} onClose={() => setAssigning(null)} />
      <DeleteVacancyDialog vacancy={deletingPos} onClose={() => setDeletingPos(null)} />
      {editingPos && <EditPositionModal vacancy={editingPos} projects={projects || []} onClose={() => setEditingPos(null)} onSaved={() => { setEditingPos(null); refresh() }} />}
      <Deferred open={creating}><ProjectModal open={creating} client={client} onClose={() => setCreating(false)} onSaved={refresh} /></Deferred>
      {merging && <MergeProjectsModal projects={projects || []} positionsOf={positionsOf} onClose={() => setMerging(false)} onDone={() => { setMerging(false); setViewing(null); refresh() }} />}
      <Deferred open={!!editing}><ProjectModal open={!!editing} project={editing} onClose={() => setEditing(null)} onSaved={() => { refresh(); setViewing(null) }} /></Deferred>
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} busy={busy} title="Delete project?" confirmLabel="Delete project" requireText={deleting?.name}>
        <p>Delete <b>{deleting?.name}</b> permanently? This only works when the project has no purchase orders. The deletion is recorded in the audit log.</p>
      </ConfirmDialog>
    </div>
  )
}

/**
 * Every position on a project, one row each: people working on it now (filled, on its PO line or without a PO yet)
 * and its vacancies - open, on hold, filled by someone not on the project's lines, or cancelled.
 */
function projectPositions(project, people, vacancies) {
  const mine = vacancies.filter((v) => v.projectId === project.id)
  const filledBy = new Map(mine.filter((v) => v.status === 'FILLED' && v.filledByEmployeeId).map((v) => [v.filledByEmployeeId, v]))
  const rows = people.map((e) => {
    const v = filledBy.get(e.employeeId)
    filledBy.delete(e.employeeId)
    return { key: `e${e.id}`, kind: 'FILLED', title: e.role, seniority: e.seniority, team: e.team, personId: e.id, personName: e.fullName, personCode: e.employeeId,
      status: employeeStatus(e), hasPo: !!e.currentPoNumber, po: e.currentPoNumber ? `${e.currentPoNumber} · line ${e.currentLineNumber}` : null,
      since: e.hireDate, lastDay: e.lastWorkingDay, replacing: v?.vacatedByName, replacingId: v?.vacatedById, vacancyId: v?.id }
  })
  // filled before the PO arrived: the person works on the project but isn't on a PO line yet
  // (other filled vacancies whose person isn't on the project any more are history, not a position now)
  for (const v of [...filledBy.values()].filter((x) => x.poMissing)) {
    rows.push({ key: `v${v.id}`, kind: 'FILLED', title: v.role, seniority: v.seniority, team: v.team, personName: v.filledByName, personCode: v.filledByEmployeeId,
      status: 'FILLED', hasPo: !v.poMissing, po: v.poMissing ? null : `${v.poNumber} · line ${v.lineNumber}`, since: v.filledAt,
      replacing: v.vacatedByName, replacingId: v.vacatedById, vacancyId: v.id, vacancy: v })
  }
  for (const v of mine.filter((x) => x.status !== 'FILLED')) {
    rows.push({ key: `v${v.id}`, kind: v.status, title: v.role, seniority: v.seniority, team: v.team, status: v.status, hasPo: !v.poMissing,
      po: v.poMissing ? null : `${v.poNumber} · line ${v.lineNumber}`, since: v.availableFrom, replacing: v.vacatedByName, replacingId: v.vacatedById,
      vacancyId: v.id, vacancy: v, requestedFor: v.requestedForName, daysOpen: v.daysOpen, cancelReason: v.cancelReason })
  }
  const order = { FILLED: 0, OPEN: 1, ON_HOLD: 2, CANCELLED: 3 }
  return rows.sort((a, b) => order[a.kind] - order[b.kind] || (a.title || '').localeCompare(b.title || ''))
}

const POSITION_FILTERS = [
  { key: 'all', label: 'All', test: (r) => r.kind !== 'CANCELLED' },
  { key: 'filled', label: 'Filled', test: (r) => r.kind === 'FILLED' },
  { key: 'open', label: 'Open', test: (r) => r.kind === 'OPEN' },
  { key: 'hold', label: 'On hold', test: (r) => r.kind === 'ON_HOLD' },
  { key: 'nopo', label: 'No PO', test: (r) => r.kind !== 'CANCELLED' && !r.hasPo },
  { key: 'cancelled', label: 'Cancelled', test: (r) => r.kind === 'CANCELLED' },
]

/** The Positions tab: the project's whole staffing picture, titles first. */
function ProjectPositions({ rows, onAssign, canAssign, onEdit, onDelete }) {
  const acts = onEdit || onDelete   // the last column: edit and / or delete a live position
  const [filter, setFilter] = useState('all')
  const live = rows.filter((r) => r.kind !== 'CANCELLED')
  const count = (k) => rows.filter(POSITION_FILTERS.find((f) => f.key === k).test).length
  const shown = rows.filter(POSITION_FILTERS.find((f) => f.key === filter).test)
  // titles at a glance: "Backend Developer: 3 filled, 1 open"
  const titles = useMemo(() => {
    const m = new Map()
    for (const r of live) {
      const t = m.get(r.title) || { title: r.title, filled: 0, open: 0, hold: 0 }
      if (r.kind === 'FILLED') t.filled++; else if (r.kind === 'OPEN') t.open++; else t.hold++
      m.set(r.title, t)
    }
    return [...m.values()].sort((a, b) => (b.filled + b.open + b.hold) - (a.filled + a.open + a.hold) || a.title.localeCompare(b.title))
  }, [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mt-4 space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {[['Positions', live.length, ''], ['Filled', count('filled'), 'text-emerald-600 dark:text-emerald-400'], ['Open', count('open'), 'text-sky-600 dark:text-sky-400'],
          ['On hold', count('hold'), 'text-amber-600 dark:text-amber-400'], ['Without a PO', count('nopo'), 'text-rose-600 dark:text-rose-400']].map(([label, n, tone]) => (
          <div key={label} className="rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-800">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
            <p className={`text-xl font-semibold tabular-nums ${tone}`}>{n}</p>
          </div>
        ))}
      </div>
      {titles.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {titles.map((t) => (
            <span key={t.title} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs dark:bg-slate-800">
              <b>{t.title}</b>
              <span className="text-slate-500"> · {[t.filled && `${t.filled} filled`, t.open && `${t.open} open`, t.hold && `${t.hold} on hold`].filter(Boolean).join(', ')}</span>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {POSITION_FILTERS.map((f) => (
          <button key={f.key} onClick={() => setFilter(f.key)}
            className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition ${filter === f.key ? 'bg-indigo-600 text-white ring-indigo-600' : 'text-slate-600 ring-slate-200 hover:bg-slate-50 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800'}`}>
            {f.label} ({count(f.key)})
          </button>
        ))}
      </div>
      {shown.length === 0 ? <p className="text-sm text-slate-500">No positions here.</p> : (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
          {/* fixed columns that wrap: no sideways scrolling */}
          <table className="table-stack w-full table-fixed text-sm">
            <colgroup><col className="w-[26%]" /><col className="w-[24%]" /><col className="w-[13%]" /><col className={acts ? 'w-[17%]' : 'w-[20%]'} /><col className={acts ? 'w-[14%]' : 'w-[17%]'} />{acts && <col className={onEdit && onDelete ? 'w-[10%]' : 'w-[6%]'} />}</colgroup>
            <thead><tr className="text-left">
              <th className="th whitespace-normal">Title</th><th className="th whitespace-normal">Person</th><th className="th whitespace-normal">Status</th><th className="th whitespace-normal">PO</th><th className="th whitespace-normal">Dates</th>{acts && <th className="th" />}
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {shown.map((r) => (
                <tr key={r.key} className="align-top">
                  <td className="td whitespace-normal break-words"><p className="font-medium">{r.title}{r.seniority && <SeniorityBadge value={r.seniority} className="ml-1.5 align-middle" />}</p>
                    {r.team && <p className="text-xs text-slate-500">{r.team}</p>}
                    {r.vacancyId && <p className="font-mono text-[11px] text-slate-400">vacancy {posId(r.vacancyId)}</p>}</td>
                  <td className="td whitespace-normal break-words">
                    {r.personName
                      ? <>{r.personId ? <Link to={`/employees/${r.personId}`} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">{r.personName}</Link> : <span className="font-medium">{r.personName}</span>}
                        <span className="ml-1.5 font-mono text-xs text-slate-400">{r.personCode}</span></>
                      : <span className="text-slate-500">{r.requestedFor ? <>Reserved for <b className="text-slate-700 dark:text-slate-200">{r.requestedFor}</b></> : 'Not filled yet'}</span>}
                    {r.replacing && <p className="text-xs text-slate-500">replacing {r.replacingId ? <Link to={`/employees/${r.replacingId}`} className="text-indigo-600 hover:underline dark:text-indigo-400">{r.replacing}</Link> : r.replacing}</p>}
                  </td>
                  <td className="td whitespace-normal"><StatusBadge status={r.status} />
                    {r.kind === 'CANCELLED' && r.cancelReason && <p className="mt-1 max-w-[14rem] text-xs text-slate-500">{r.cancelReason}</p>}</td>
                  <td className="td whitespace-normal break-words">
                    {r.hasPo ? <span>{r.po}</span> : <><PoMissingBadge />
                      {canAssign && r.vacancy && r.kind !== 'CANCELLED' && <button className="ml-2 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => onAssign(r.vacancy)}>Assign PO</button>}</>}
                  </td>
                  <td className="td whitespace-normal text-xs text-slate-500">
                    {r.kind === 'FILLED' ? <>since {r.since ? fmtDate(r.since) : '—'}{r.lastDay && <p>last day {fmtDate(r.lastDay)}</p>}</>
                      : r.kind === 'CANCELLED' ? '—' : <>from {r.since ? fmtDate(r.since) : '—'}{r.daysOpen != null && <p>{r.daysOpen} days open</p>}</>}
                  </td>
                  {acts && <td className="td whitespace-normal px-1 text-right">{r.vacancy && (r.kind === 'OPEN' || r.kind === 'ON_HOLD') && <>
                    {onEdit && <IconButton icon={Pencil} label="Edit position details" onClick={() => onEdit(r.vacancy)} />}
                    {onDelete && <IconButton icon={Trash2} label={`Delete position ${posId(r.vacancyId)}`} danger onClick={() => onDelete(r.vacancy)} />}</>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/** "1 position", "3 positions", "1 person", "2 people". */
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** A project's people and live positions grouped by team ("No team" last); the team filter narrows it to one team. */
function ProjectTeams({ people, positions, team, onTeam, teams }) {
  const groups = useMemo(() => {
    const m = new Map()
    const add = (name, kind, x) => {
      const label = (name || '').trim()
      const key = label.toLowerCase()
      if (!m.has(key)) m.set(key, { label, people: [], positions: [] })
      m.get(key)[kind].push(x)
    }
    people.forEach((e) => add(e.team, 'people', e))
    positions.forEach((v) => add(v.team, 'positions', v))
    return [...m.values()].filter((g) => teamMatches(g.label, team))
      .sort((a, b) => (!a.label) - (!b.label) || a.label.localeCompare(b.label))
  }, [people, positions, team])
  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <TeamFilter value={team} onChange={onTeam} teams={teams} className="w-full sm:w-60" />
        <span className="text-xs text-slate-500">{plural(people.length, 'person', 'people')} · {plural(positions.length, 'open or on-hold position')} on this project</span>
      </div>
      {groups.length === 0 && <p className="text-sm text-slate-500">Nobody on this project {team ? 'in this team' : 'yet'}.</p>}
      {groups.map((g) => (
        <section key={g.label || NO_TEAM} className="rounded-xl border border-slate-200 dark:border-slate-800">
          <header className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2 dark:border-slate-800">
            <h4 className={`text-sm font-semibold ${g.label ? '' : 'text-slate-500'}`}>{g.label || 'No team'}</h4>
            <span className="text-xs text-slate-500">{g.people.length} {g.people.length === 1 ? 'person' : 'people'}{g.positions.length > 0 && ` · ${g.positions.length} position${g.positions.length === 1 ? '' : 's'}`}</span>
          </header>
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {g.people.map((e) => (
              <li key={`e${e.id}`}>
                <Link to={`/employees/${e.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <span className="font-medium">{e.fullName}</span>
                  <span className="font-mono text-xs text-slate-400">{e.employeeId}</span>
                  <span className="text-slate-500">{e.role}</span><SeniorityBadge value={e.seniority} />
                  <span className="ml-auto flex items-center gap-2 text-xs text-slate-500">{e.currentPoNumber && <>{e.currentPoNumber} · L{e.currentLineNumber}<PoStateTag state={e.poState} /></>}<StatusBadge status={employeeStatus(e)} /></span>
                </Link>
              </li>
            ))}
            {g.positions.map((v) => (
              <li key={`v${v.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2">
                <span className="font-medium text-sky-700 dark:text-sky-300">{v.role}</span>
                <span className="font-mono text-xs text-slate-400">{posId(v.id)}</span>
                <span className="text-xs text-slate-500">{v.poMissing ? 'PO missing' : `${v.poNumber} · L${v.lineNumber}`}</span>
                <span className="ml-auto"><StatusBadge status={v.status} /></span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** Merge two projects: the second one's POs, shared-PO allocations and open positions move into the first, which is kept. */
function MergeProjectsModal({ projects, positionsOf, onClose, onDone }) {
  const toast = useToast()
  const [keepId, setKeepId] = useState('')
  const [goneId, setGoneId] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const sorted = [...projects].sort((a, b) => a.name.localeCompare(b.name))
  const keep = projects.find((p) => String(p.id) === keepId), gone = projects.find((p) => String(p.id) === goneId)
  const run = async () => {
    setBusy(true)
    try {
      const r = await api.post('/api/projects/merge', { keepId: keep.id, removeId: gone.id })
      toast.success('Projects merged', `${r.removed} → ${r.kept}${r.details.length ? `: ${r.details.join('; ')}` : ''}`)
      onDone()
    } catch (e) { toast.error('Could not merge', errorText(e)); setConfirm(false) } finally { setBusy(false) }
  }
  const option = (p) => <option key={p.id} value={p.id}>{p.name}{p.clientName ? ` · ${p.clientName}` : ''} · {p.poCount} PO{p.poCount === 1 ? '' : 's'}</option>
  return (
    <>
      <Modal open={!confirm} onClose={onClose} title="Merge two projects" width="max-w-2xl"
        footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!keep || !gone} onClick={() => setConfirm(true)}>Merge…</button></>}>
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">For the same project entered twice, or two projects that became one. Everything of the second project moves into the first, which is kept; the second is then deleted.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className="label">Project to keep *</span>
              <select className="input" value={keepId} onChange={(e) => { setKeepId(e.target.value); if (e.target.value === goneId) setGoneId('') }}><option value="">Choose…</option>{sorted.map(option)}</select></label>
            <label className="block"><span className="label">Project to merge in (then deleted) *</span>
              <select className="input" value={goneId} onChange={(e) => setGoneId(e.target.value)}><option value="">Choose…</option>{sorted.filter((p) => String(p.id) !== keepId && (!keep || !keep.clientId || !p.clientId || p.clientId === keep.clientId)).map(option)}</select></label>
          </div>
          {keep && gone && (
            <ul className="list-disc space-y-1 rounded-lg bg-slate-50 p-3 pl-8 text-sm dark:bg-slate-800/60">
              <li>{gone.poCount} purchase order{gone.poCount === 1 ? '' : 's'} move to <b>{keep.name}</b>, with everyone on them.</li>
              {gone.sharedPoCount > 0 && <li>People of {gone.name} working on other projects' POs move to {keep.name} too.</li>}
              <li>{positionsOf(gone.id).length} open position{positionsOf(gone.id).length === 1 ? '' : 's'} (including any waiting for a PO) move to {keep.name}.</li>
              {!keep.clientName && gone.clientName && <li>It goes under {gone.clientName}, like {gone.name}.</li>}
              <li>Refused if {gone.name} is on an issued invoice (merge the other way round instead).</li>
            </ul>
          )}
        </div>
      </Modal>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={run} busy={busy} title="Merge and delete?" confirmLabel="Merge projects" requireText={gone?.name}>
        <p><b>{gone?.name}</b> is merged into <b>{keep?.name}</b> and then deleted. This can't be undone from the app.</p>
      </ConfirmDialog>
    </>
  )
}

/** Change an open or on-hold position's details: title, seniority, team, project, available from, position budget and notes. */
function EditPositionModal({ vacancy: v, projects, onClose, onSaved }) {
  const { can } = useAuth()
  const toast = useToast()
  const [f, setF] = useState({ role: v.role || '', team: v.team || '', projectId: v.projectId ?? '', availableFrom: v.availableFrom || '',
    positionBudget: v.positionBudget ?? '', notes: v.notes || '', seniority: v.seniority || '' })
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState({})
  const [levelPicked, setLevelPicked] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  // a level in the new title is followed until one is picked here; taking the word out of the title keeps the level shown
  const setRole = (e) => { const role = e.target.value; setF((x) => ({ ...x, role, seniority: (!levelPicked && levelInTitle(role)) || x.seniority })) }
  const save = async () => {
    setBusy(true); setErrors({})
    try {
      await api.put(`/api/vacancies/${v.id}`, { role: f.role, team: f.team, projectId: f.projectId === '' ? null : Number(f.projectId),
        availableFrom: f.availableFrom || null, positionBudget: f.positionBudget === '' ? null : Number(f.positionBudget), notes: f.notes,
        seniority: f.role === v.role && f.seniority === (v.seniority || '') ? null : f.seniority })
      toast.success('Position updated', `${f.role} · vacancy ${posId(v.id)}`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not update the position', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Edit position · vacancy ${posId(v.id)}`} width="max-w-lg"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy || !f.role.trim()} onClick={save}>Save changes</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><label className="label">Job title</label>
          <input className="input" value={f.role} onChange={setRole} maxLength={150} />
          {errors.role && <p className="mt-1 text-xs text-rose-600">{errors.role}</p>}</div>
        <div><label className="label">Seniority</label>
          <SeniorityInput value={f.seniority} onChange={(s) => { setLevelPicked(true); setF((x) => ({ ...x, seniority: s })) }} /></div>
        <div><label className="label">Team</label>
          {can.teams ? <TeamInput value={f.team} onChange={(t) => setF((x) => ({ ...x, team: t }))} id="edit-position-teams" />
            : <input className="input" value={f.team || 'Not set'} disabled title="Ask an administrator for “Teams” to change it" />}</div>
        <div><label className="label">Project</label>
          <select className="input" value={f.projectId} onChange={set('projectId')}>
            {projects.slice().sort((a, b) => a.name.localeCompare(b.name)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></div>
        <div><label className="label">Available from</label>
          <input type="date" className="input" value={f.availableFrom} onChange={set('availableFrom')} /></div>
        {can.see.budget && <div><label className="label">Position budget / month</label>
          <input type="number" min="0" className="input" value={f.positionBudget} onChange={set('positionBudget')} /></div>}
        <div className="sm:col-span-2"><label className="label">Notes</label>
          <textarea className="input" rows={3} maxLength={500} value={f.notes} onChange={set('notes')} /></div>
      </div>
      <p className="mt-3 text-xs text-slate-500">{v.poMissing ? 'No PO line yet: use “Assign PO” to put it on one.' : `On ${v.poNumber} · line ${v.lineNumber}. The PO line and rate are changed from the PO.`} Every change goes into the position's history.</p>
    </Modal>
  )
}
