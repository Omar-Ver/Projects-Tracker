import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, CalendarClock, Contact, IdCard, Mail, Pencil, Phone, Search, UserCog, UserPlus } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money, plainAmount } from '../format'
import { Empty, Field, Modal, PageHeader, StatusBadge, useDebounced, CardSkeleton } from '../components/ui'
import { SpocProfileModal, spocPath } from './SpocProfile'
import { ClientFilter, useClients } from '../components/Clients'
import { endsInDays } from '../components/PoTiming'
import { Facts, GroupHead, ledger, sumBy, sumText } from '../components/Ledger'
import { spocPositions } from '../components/SpocPositions'

const NONE = '__none__'

const initials = (name) => name.split(' ').filter(Boolean).map((s) => s[0]).slice(0, 2).join('').toUpperCase()
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Client SPOCs: who is the client contact for which POs, their profiles, and bulk assignment. */
export default function Spocs() {
  const { can } = useAuth()
  const { version, refresh, date } = useSystem()
  const today = date?.systemDate
  const navigate = useNavigate()
  const [pos, setPos] = useState(null)
  const [profiles, setProfiles] = useState(null)
  const [projects, setProjects] = useState([])
  const clientsInfo = useClients()
  const [client, setClient] = useState('')   // only SPOCs of this client (by their projects and POs)
  const [q, setQ] = useState('')
  const [params, setParams] = useSearchParams()   // ?who= the SPOC that is open, kept when coming back to the page
  const detail = useRef(null)
  const [assign, setAssign] = useState(null) // { name, email, poIds }
  const [newProfile, setNewProfile] = useState(null) // { name, email } to create a profile
  const dq = useDebounced(q, 200)

  useEffect(() => {
    api.get('/api/purchase-orders').then(setPos).catch(() => setPos([]))
    api.get('/api/spocs').then(setProfiles).catch(() => setProfiles([]))
    api.get('/api/projects').then(setProjects).catch(() => setProjects([]))
    api.get('/api/vacancies').then(setVacancies).catch(() => setVacancies([]))
  }, [version])
  const [vacancies, setVacancies] = useState(null)

  const groups = useMemo(() => {
    const m = new Map()
    // SPOCs with a profile show even before they have POs; names match case-insensitively
    ;(profiles || []).forEach((s) => m.set(s.name.toLowerCase(), { name: s.name, email: s.email, profile: s, pos: [], projects: [] }))
    ;(pos || []).forEach((p) => {
      const key = p.spocName ? p.spocName.toLowerCase() : NONE
      const g = m.get(key) || { name: p.spocName, email: null, profile: null, pos: [], projects: [] }
      if (!g.email && p.spocEmail) g.email = p.spocEmail
      g.pos.push(p)
      m.set(key, g)
    })
    // a project can have its SPOC before any PO arrives
    projects.filter((p) => p.spocName).forEach((p) => {
      const key = p.spocName.toLowerCase()
      const g = m.get(key) || { name: p.spocName, email: null, profile: null, pos: [], projects: [] }
      if (!g.email && p.spocEmail) g.email = p.spocEmail
      g.projects.push(p)
      m.set(key, g)
    })
    const needle = dq.trim().toLowerCase()
    return [...m.entries()]
      .map(([key, g]) => ({ key, ...g, pos: g.pos.sort((a, b) => a.poNumber.localeCompare(b.poNumber)),
        // the clients of the projects and POs they look after
        clientIds: [...new Set([...g.projects.map((p) => p.clientId), ...g.pos.map((p) => clientsInfo.clientOf(p.projectId))].filter((x) => x != null).map(String))] }))
      .filter((g) => !client || g.clientIds.includes(client))
      .filter((g) => !needle || [g.name, g.email, g.profile?.jobTitle, g.profile?.organization, ...g.pos.flatMap((p) => [p.poNumber, p.projectName]), ...g.projects.map((p) => p.name)]
        .some((x) => x && x.toLowerCase().includes(needle)))
      .sort((a, b) => (a.key === NONE) - (b.key === NONE) || (a.name || '').localeCompare(b.name || ''))
  }, [pos, profiles, projects, dq, client, clientsInfo])

  const named = groups.filter((g) => g.key !== NONE).length
  // the SPOC that is open: the one picked, else the first that matches the search
  const open = groups.find((g) => g.key === params.get('who')) || groups[0]
  const pick = (key) => {
    setParams({ who: key }, { replace: true })
    // narrower screens: the details are under the list
    if (window.matchMedia('(max-width: 1279px)').matches) requestAnimationFrame(() => detail.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  return (
    <div>
      <PageHeader title="Client SPOC"
        subtitle="The client contact responsible for each PO. Pick one to see their POs."
        actions={can.po.spoc && <>
          <button className="btn-secondary" onClick={() => setNewProfile({ name: '', email: '' })}><UserPlus className="h-4 w-4" />New SPOC profile</button>
          <button className="btn-primary" onClick={() => setAssign({ name: '', email: '', poIds: [] })}><UserCog className="h-4 w-4" />Assign SPOC</button>
        </>} />

      <div className="mb-4 flex flex-wrap items-center justify-center gap-2.5">
        <div className="relative w-full sm:w-96">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search SPOC name, email, PO number or project…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search SPOCs" />
        </div>
        <ClientFilter value={client} onChange={setClient} clients={clientsInfo.list} className="sm:w-52" />
        {pos && <p className="text-xs text-slate-500 dark:text-slate-400" role="status">{named} SPOC{named === 1 ? '' : 's'} · {pos.filter((p) => p.spocName).length} of {pos.length} POs have one</p>}
      </div>

      {!pos || !profiles ? <div className="grid items-start gap-4 xl:grid-cols-[17.5rem_minmax(0,1fr)]"><CardSkeleton lines={6} /><CardSkeleton lines={8} /></div> : groups.length === 0 ? (
        <div className="card"><Empty icon={Contact} title="No matches">Change the search.</Empty></div>
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[17.5rem_minmax(0,1fr)]">
          <nav aria-label="SPOCs" className="card grid gap-0.5 p-2 sm:grid-cols-2 xl:sticky xl:top-20 xl:max-h-[calc(100vh-6.5rem)] xl:grid-cols-1 xl:overflow-y-auto">
            {groups.map((g) => {
              const ending = g.pos.filter((p) => endsInDays(p, today) !== null).length
              const on = g === open
              return (
                <button key={g.key} type="button" onClick={() => pick(g.key)} aria-current={on ? 'true' : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition-colors ${on ? 'bg-indigo-50 dark:bg-indigo-500/15' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}>
                  <Avatar g={g} />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold">{g.key === NONE ? 'No SPOC yet' : g.name}</span>
                    <span className="block text-xs text-slate-500 dark:text-slate-400">{[plural(g.pos.length, 'PO'), ...g.clientIds.map((id) => clientsInfo.byId.get(id)?.name).filter(Boolean)].join(', ')}</span>
                  </span>
                  {ending > 0 && <span className={`${ledger.tag} ${ledger.amber} shrink-0`}>{ending} ending</span>}
                </button>
              )
            })}
          </nav>
          <div ref={detail} className="min-w-0 scroll-mt-20">
            <SpocDetail key={open.key} g={open} today={today} clients={clientsInfo.byId} canAssign={can.po.spoc}
              positions={open.key === NONE ? [] : spocPositions(open.name, { vacancies, pos, projects })}
              onCreate={() => setNewProfile({ name: open.name, email: open.email || '' })}
              onAssign={() => setAssign(open.key === NONE
                ? { name: '', email: '', poIds: open.pos.map((p) => p.id) }
                : { name: open.name, email: open.email || '', poIds: open.pos.map((p) => p.id), rename: open.name })} />
          </div>
        </div>
      )}
      {newProfile && <SpocProfileModal initial={newProfile} onClose={() => setNewProfile(null)}
        onSaved={(saved) => { setNewProfile(null); refresh(); navigate(spocPath(saved.name)) }} />}
      {assign && <AssignSpocModal initial={assign} pos={pos || []} onClose={() => setAssign(null)} onSaved={() => { setAssign(null); refresh() }} />}
    </div>
  )
}

function Avatar({ g, large }) {
  const none = g.key === NONE
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full font-bold ${large ? 'mx-auto h-16 w-16 text-xl' : 'h-9 w-9 text-xs'} ${none ? 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300' : 'bg-indigo-950 text-white'}`}>
      {none ? '?' : initials(g.name)}
    </span>
  )
}

/** How much of the PO's time has passed, 0 to 100. */
function timeUsed(po, today) {
  const from = Date.parse(po.startDate), to = Date.parse(po.endDate), now = Date.parse(today)
  if (!(to > from) || !now) return null
  return Math.max(0, Math.min(100, ((now - from) / (to - from)) * 100))
}

/** The SPOC that is open: contacts, totals and their POs, the ones ending soon first. */
function SpocDetail({ g, today, clients, positions, canAssign, onCreate, onAssign }) {
  const none = g.key === NONE
  const work = [g.profile?.jobTitle, g.profile?.organization].filter(Boolean).join(', ')
  const link = 'inline-flex items-center gap-1.5 text-indigo-600 hover:underline dark:text-indigo-300'
  const myClients = g.clientIds.map((id) => clients.get(id)).filter(Boolean)
  const projects = [...new Set([...g.pos.map((p) => p.projectName), ...g.projects.map((p) => p.name)].filter(Boolean))].sort()
  const noPo = positions.filter((v) => v.poMissing).length
  const sums = sumBy(g.pos, (p) => p.totalValue)
  const oneCur = sums.length === 1 ? sums[0][0] : null
  const active = g.pos.filter((p) => p.status === 'ACTIVE').length
  const soon = (p) => endsInDays(p, today)
  const list = [...g.pos].sort((a, b) => (soon(a) ?? 999) - (soon(b) ?? 999)
    || (a.status === 'ACTIVE' ? 0 : 1) - (b.status === 'ACTIVE' ? 0 : 1) || (b.endDate || '').localeCompare(a.endDate || ''))
  return (
    <section className="card p-4 text-center sm:p-6" aria-label={none ? 'POs with no SPOC' : g.name}>
      <Avatar g={g} large />
      <h2 className="mt-2.5 break-words text-xl font-bold">{none ? 'No SPOC yet' : <Link to={spocPath(g.name)} className="hover:text-indigo-600 hover:underline dark:hover:text-indigo-300" title="Open profile">{g.name}</Link>}</h2>
      <p className="text-sm text-slate-500 dark:text-slate-400">{none ? 'These POs have no client contact.' : work || 'Client SPOC'}</p>
      {!none && (
        <div className="mt-1.5 flex flex-wrap justify-center gap-x-5 gap-y-1 text-sm">
          {g.email ? <a href={`mailto:${g.email}`} className={`${link} break-all`}><Mail className="h-3.5 w-3.5 shrink-0" />{g.email}</a> : <span className="text-slate-500 dark:text-slate-400">No e-mail yet</span>}
          {g.profile?.phone && <a href={`tel:${g.profile.phone}`} className={link}><Phone className="h-3.5 w-3.5 shrink-0" />{g.profile.phone}</a>}
        </div>
      )}
      {(myClients.length > 0 || projects.length > 0) && (
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
          {myClients.map((c, i) => <span key={c.id}>{i > 0 && ', '}<Link to={`/clients/${c.id}`} className="font-semibold text-slate-700 hover:text-indigo-600 hover:underline dark:text-slate-200 dark:hover:text-indigo-300">{c.name}</Link></span>)}
          {myClients.length > 0 && projects.length > 0 && ': '}{projects.join(', ')}
        </p>
      )}
      <Facts className="mt-4" facts={[
        [g.pos.length, g.pos.length === 1 ? 'PO' : 'POs'],
        !none && [projects.length, projects.length === 1 ? 'Project' : 'Projects'],
        !none && [positions.length, positions.length === 1 ? 'Position' : 'Positions'],
        noPo > 0 && [noPo, 'Without a PO'],
        g.pos.length > 0 && [sumText(sums), 'PO value'],
      ]} />
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {!none && (g.profile || !canAssign
          ? <Link to={spocPath(g.name)} className="btn-secondary"><IdCard className="h-4 w-4" />Open profile</Link>
          : <button className="btn-secondary" onClick={onCreate} title="Add phone, job title and notes for this SPOC"><UserPlus className="h-4 w-4" />Create profile</button>)}
        {canAssign && (none
          ? <button className="btn-primary" onClick={onAssign}><UserCog className="h-4 w-4" />Assign SPOC</button>
          : <button className="btn-secondary" onClick={onAssign}><Pencil className="h-4 w-4" />Edit POs</button>)}
        {g.pos.length > 0 && <Link to={`/purchase-orders?spoc=${encodeURIComponent(none ? 'none' : g.name)}`} className="btn-ghost">Open in Purchase Orders<ArrowRight className="h-4 w-4" /></Link>}
      </div>

      {list.length === 0 ? <Empty icon={Contact} title="No POs yet">Use “Edit POs” to assign some.</Empty> : (
        <div className="mt-6">
          <GroupHead left={`${active} active`} title="POs" right={sumText(sums, oneCur)} />
          <table className={ledger.table}>
            <colgroup className={ledger.cols}><col className="w-[26%]" /><col className="w-[21%]" /><col className="w-[29%]" /><col className="w-[24%]" /></colgroup>
            <thead className={ledger.head}><tr>
              <th className={ledger.th}>PO</th><th className={ledger.th}>Status</th><th className={ledger.th}>Dates</th><th className={ledger.th}>Value{oneCur && ` (${oneCur})`}</th>
            </tr></thead>
            <tbody className={ledger.body}>
              {list.map((p) => {
                const days = soon(p), used = p.status === 'ACTIVE' ? timeUsed(p, today) : null
                return (
                  <tr key={p.id} className={`${ledger.row} hover:bg-slate-50 dark:hover:bg-slate-800/40`}>
                    <td className={ledger.td}>
                      <Link to={`/purchase-orders?po=${encodeURIComponent(p.poNumber)}`} className="font-semibold hover:text-indigo-600 hover:underline dark:hover:text-indigo-300" title={`Open ${p.poNumber}`}>{p.poNumber}</Link>
                      <p className={ledger.sub}>{p.projectName}</p>
                    </td>
                    <td className={ledger.td}>
                      {days !== null
                        ? <span className={`${ledger.tag} ${ledger.amber} whitespace-nowrap`}><CalendarClock className="-mt-0.5 mr-1 inline h-3 w-3" />{days === 0 ? 'Ends today' : `${days} day${days === 1 ? '' : 's'} left`}</span>
                        : <StatusBadge status={p.status} />}
                    </td>
                    <td className={ledger.td}>
                      <p className={ledger.sub}>{fmtDate(p.startDate)} to {fmtDate(p.endDate)}</p>
                      {used !== null && (
                        <span className="mx-auto mt-1.5 block h-1.5 w-32 max-w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-600" role="img" aria-label={`${Math.round(used)}% of its time has passed`} title={`${Math.round(used)}% of its time has passed`}>
                          <span className={`block h-full rounded-full ${days !== null ? 'bg-amber-600' : 'bg-indigo-500'}`} style={{ width: `${used}%` }} />
                        </span>
                      )}
                    </td>
                    <td className={`${ledger.td} whitespace-nowrap font-bold tabular-nums`}>{oneCur ? plainAmount(p.totalValue) : money(p.totalValue, p.currency)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/** Set (or clear) the SPOC on several POs at once; projects can be ticked as a whole (e.g. all CBU POs). */
function AssignSpocModal({ initial, pos, onClose, onSaved }) {
  const toast = useToast()
  const [name, setName] = useState(initial.name)
  const [email, setEmail] = useState(initial.email)
  const [picked, setPicked] = useState(new Set(initial.poIds))
  const [filter, setFilter] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const names = [...new Set(pos.map((p) => p.spocName).filter(Boolean))].sort()

  const byProject = useMemo(() => {
    const m = new Map()
    pos.filter((p) => !filter || `${p.poNumber} ${p.projectName} ${p.spocName || ''}`.toLowerCase().includes(filter.toLowerCase()))
      .forEach((p) => m.set(p.projectName, [...(m.get(p.projectName) || []), p]))
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [pos, filter])

  const toggle = (id) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const toggleProject = (list) => setPicked((s) => {
    const n = new Set(s); const all = list.every((p) => n.has(p.id))
    list.forEach((p) => (all ? n.delete(p.id) : n.add(p.id))); return n
  })

  const save = async () => {
    setSaving(true); setErrors({})
    try {
      // when editing a SPOC, POs that were unticked lose that SPOC
      const removed = initial.rename ? initial.poIds.filter((id) => !picked.has(id)) : []
      if (picked.size) await api.put('/api/purchase-orders/spoc', { poIds: [...picked], spocName: name || null, spocEmail: email || null })
      if (removed.length) await api.put('/api/purchase-orders/spoc', { poIds: removed, spocName: null, spocEmail: null })
      toast.success(name ? 'SPOC assigned' : 'SPOC cleared', name ? `${name} → ${picked.size} PO${picked.size === 1 ? '' : 's'}` : `${picked.size} PO(s) have no SPOC now`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save', errorText(e)) } finally { setSaving(false) }
  }

  return (
    <Modal open onClose={onClose} width="max-w-2xl" title={initial.rename ? `Edit SPOC · ${initial.rename}` : 'Assign Client SPOC'}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={saving || (!picked.size && !initial.rename)} onClick={save}>{name ? `Save for ${picked.size} PO${picked.size === 1 ? '' : 's'}` : 'Clear SPOC'}</button></>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="SPOC name" hint="Leave empty to clear the SPOC on the ticked POs" error={errors.spocName}>
            <input autoFocus className="input" list="spoc-names-assign" maxLength={150} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mostafa Abotalb" />
            <datalist id="spoc-names-assign">{names.map((n) => <option key={n} value={n} />)}</datalist>
          </Field>
          <Field label="SPOC email" hint="Optional" error={errors.spocEmail}>
            <input type="email" className="input" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
        </div>
        <div>
          <div className="mb-2 flex items-center gap-2">
            <p className="flex-1 text-sm font-semibold">POs <span className="font-normal text-slate-500">({picked.size} ticked)</span></p>
            <input className="input h-8 w-48 text-xs" placeholder="Filter POs or projects…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          <div className="max-h-80 space-y-3 overflow-y-auto rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            {byProject.map(([project, list]) => {
              const all = list.every((p) => picked.has(p.id)), some = list.some((p) => picked.has(p.id))
              return (
                <div key={project}>
                  <label className="mb-1 flex cursor-pointer items-center gap-2 text-sm font-semibold">
                    <input type="checkbox" checked={all} ref={(el) => { if (el) el.indeterminate = some && !all }} onChange={() => toggleProject(list)} />
                    {project} <span className="font-normal text-slate-400">· all {list.length}</span>
                  </label>
                  <div className="ml-6 grid gap-1 sm:grid-cols-2">
                    {list.map((p) => (
                      <label key={p.id} className="flex cursor-pointer items-center gap-2 text-sm">
                        <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
                        <span className="font-medium">{p.poNumber}</span>
                        <span className="truncate text-xs text-slate-400">{p.spocName ? `now: ${p.spocName}` : 'no SPOC'}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </Modal>
  )
}
