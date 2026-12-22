import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Contact, Search, UserCog, Mail, ArrowRight, UserPlus, IdCard } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { money } from '../format'
import { Empty, Field, Modal, PageHeader, StatusBadge, useDebounced, CardSkeleton } from '../components/ui'
import { SpocProfileModal, spocPath } from './SpocProfile'
import { ClientFilter, ClientLogoButton, useClients } from '../components/Clients'
import { PoDates, endsInDays, endingSoonRow } from '../components/PoTiming'
import { spocPositions } from '../components/SpocPositions'

const NONE = '__none__'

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

  const totalOf = (list) => {
    const byCur = {}
    list.forEach((p) => { byCur[p.currency] = (byCur[p.currency] || 0) + Number(p.totalValue) })
    return Object.entries(byCur).map(([c, v]) => money(v, c)).join(' + ')
  }
  const named = groups.filter((g) => g.key !== NONE).length

  return (
    <div>
      <PageHeader title="Client SPOC"
        subtitle="The client contact (single point of contact) responsible for each PO. Click a SPOC to open their profile and POs."
        actions={can.po.spoc && <>
          <button className="btn-secondary" onClick={() => setNewProfile({ name: '', email: '' })}><UserPlus className="h-4 w-4" />New SPOC profile</button>
          <button className="btn-primary" onClick={() => setAssign({ name: '', email: '', poIds: [] })}><UserCog className="h-4 w-4" />Assign SPOC</button>
        </>} />

      <div className="card mb-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search SPOC name, email, PO number or project…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search SPOCs" />
        </div>
        <ClientFilter value={client} onChange={setClient} clients={clientsInfo.list} className="sm:w-52" />
        {pos && <p className="text-xs text-slate-500">{named} SPOC{named === 1 ? '' : 's'} · {pos.filter((p) => p.spocName).length} of {pos.length} POs assigned</p>}
      </div>

      {!pos || !profiles ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <CardSkeleton key={i} lines={3} />)}</div> : groups.length === 0 ? (
        <div className="card"><Empty icon={Contact} title="No matches">Change the search.</Empty></div>
      ) : (
        <div className="grid gap-4 2xl:grid-cols-2">
          {groups.map((g) => (
            <section key={g.key} className={`card overflow-hidden ${g.key === NONE ? 'border-dashed' : ''}`}>
              <div className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${g.key === NONE ? 'bg-slate-100 text-slate-400 dark:bg-slate-800' : 'bg-indigo-600 text-white'}`}>
                  {g.key === NONE ? '?' : g.name.split(' ').map((s) => s[0]).slice(0, 2).join('').toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  {g.key === NONE
                    ? <p className="font-semibold">No SPOC yet</p>
                    : <Link to={spocPath(g.name)} className="break-words font-semibold hover:text-indigo-600 hover:underline dark:hover:text-indigo-400" title="Open profile">{g.name}</Link>}
                  {(g.profile?.jobTitle || g.profile?.organization) &&
                    <p className="text-xs text-slate-500">{[g.profile.jobTitle, g.profile.organization].filter(Boolean).join(' · ')}</p>}
                  {g.email && <a href={`mailto:${g.email}`} className="flex items-center gap-1 text-xs text-indigo-600 hover:underline dark:text-indigo-400"><Mail className="h-3 w-3" />{g.email}</a>}
                  {g.clientIds?.length > 0 && (
                    <div className="my-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">Client:
                      {g.clientIds.map((id) => clientsInfo.byId.get(id)).filter(Boolean).map((c) => (
                        <span key={c.id} className="inline-flex items-center gap-1.5">
                          <Link to={`/clients/${c.id}`} className="font-medium text-slate-700 hover:text-indigo-600 hover:underline dark:text-slate-200 dark:hover:text-indigo-300">{c.name}</Link>
                          <ClientLogoButton client={c} size="sm" />
                        </span>
                      ))}
                    </div>
                  )}
                  {g.projects?.length > 0 && <p className="text-xs text-slate-500">Projects: <span className="font-medium text-slate-700 dark:text-slate-200">{g.projects.map((p) => p.name).join(', ')}</span></p>}
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500"><span>{g.pos.length} PO{g.pos.length === 1 ? '' : 's'}{g.pos.length ? ` · ${totalOf(g.pos)}` : ''}</span>
                    {g.key !== NONE && (() => { const list = spocPositions(g.name, { vacancies, pos, projects }); const noPo = list.filter((v) => v.poMissing).length
                      return list.length > 0 && <span>· {list.length} position{list.length === 1 ? '' : 's'}{noPo ? <> (<span className="font-semibold text-amber-700 dark:text-amber-300">{noPo} without a PO</span>)</> : ''}</span> })()}
                    {(() => { const n = g.pos.filter((p) => endsInDays(p, today) !== null).length
                      return n > 0 && <span className="rounded-md bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">{n} ending soon</span> })()}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  {g.key !== NONE && (g.profile || !can.po.spoc
                    ? <Link to={spocPath(g.name)} className="btn-secondary px-2.5 py-1.5 text-xs"><IdCard className="h-3.5 w-3.5" />Profile</Link>
                    : <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setNewProfile({ name: g.name, email: g.email || '' })}
                        title="Add phone, job title and notes for this SPOC"><UserPlus className="h-3.5 w-3.5" />Create profile</button>)}
                  {g.pos.length > 0 && (
                    <Link to={`/purchase-orders?spoc=${encodeURIComponent(g.key === NONE ? 'none' : g.name)}`} className="btn-ghost px-2 py-1 text-xs">
                      Open POs<ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  )}
                  {can.po.spoc && (
                    <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setAssign(g.key === NONE
                      ? { name: '', email: '', poIds: g.pos.map((p) => p.id) }
                      : { name: g.name, email: g.email || '', poIds: g.pos.map((p) => p.id), rename: g.name })}>
                      {g.key === NONE ? 'Assign…' : 'Edit POs…'}
                    </button>
                  )}
                </div>
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {g.pos.map((p) => (
                  <li key={p.id}>
                    <Link to={`/purchase-orders?po=${encodeURIComponent(p.poNumber)}`} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/40 ${endsInDays(p, today) !== null ? endingSoonRow : ''}`}>
                      <span className="font-semibold">{p.poNumber}</span><StatusBadge status={p.status} />
                      <span className="min-w-0 flex-1 truncate text-slate-500">{p.projectName}</span>
                      <PoDates po={p} today={today} />
                      <span className="shrink-0 tabular-nums text-slate-600 dark:text-slate-300">{money(p.totalValue, p.currency)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {newProfile && <SpocProfileModal initial={newProfile} onClose={() => setNewProfile(null)}
        onSaved={(saved) => { setNewProfile(null); refresh(); navigate(spocPath(saved.name)) }} />}
      {assign && <AssignSpocModal initial={assign} pos={pos || []} onClose={() => setAssign(null)} onSaved={() => { setAssign(null); refresh() }} />}
    </div>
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
