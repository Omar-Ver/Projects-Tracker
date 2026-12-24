import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft, ArrowRight, Briefcase, Building2, Contact, FileText, Mail, Pencil, Phone, Plus, Search, StickyNote, Trash2, UserPlus,
} from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money } from '../format'
import { ConfirmDialog, Empty, Field, Modal, StatusBadge, useDebounced, CardSkeleton, TableSkeleton } from '../components/ui'
import { PoDates, endsInDays, endingSoonRow } from '../components/PoTiming'
import { SpocPositionsList, spocPositions } from '../components/SpocPositions'
import PhoneInput, { usePhoneProblem } from '../components/PhoneInput'
import { phoneProblem } from '../lib/phone'

/** Link to a SPOC's profile page (works whether or not a profile has been created yet). */
export const spocPath = (name) => `/spocs/${encodeURIComponent(name)}`
const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()
const initials = (name) => name.split(' ').filter(Boolean).map((s) => s[0]).slice(0, 2).join('').toUpperCase()

/** One SPOC: their details (profile) and the POs they are the client contact for. */
export default function SpocProfile() {
  const { name } = useParams() // already decoded by the router
  const { can } = useAuth()
  const { version, refresh, date } = useSystem()
  const today = date?.systemDate
  const navigate = useNavigate()
  const toast = useToast()
  const [pos, setPos] = useState(null)
  const [profiles, setProfiles] = useState(null)
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState('ALL')
  const [q, setQ] = useState('')
  const dq = useDebounced(q, 150)

  useEffect(() => {
    api.get('/api/purchase-orders').then(setPos).catch(() => setPos([]))
    api.get('/api/spocs').then(setProfiles).catch(() => setProfiles([]))
    api.get('/api/projects').then(setOwnProjects).catch(() => setOwnProjects([]))
    api.get('/api/vacancies').then(setVacancies).catch(() => setVacancies([]))
  }, [version])
  // projects that have this SPOC themselves (also ones without a PO yet)
  const [ownProjects, setOwnProjects] = useState([])
  const [vacancies, setVacancies] = useState(null)
  // positions on this SPOC's POs and projects, also ones still waiting for a PO
  const positions = useMemo(() => spocPositions(name, { vacancies, pos, projects: ownProjects }), [name, vacancies, pos, ownProjects])
  const spocProjects = ownProjects.filter((p) => same(p.spocName, name))

  const profile = useMemo(() => (profiles || []).find((p) => same(p.name, name)), [profiles, name])
  const mine = useMemo(() => (pos || []).filter((p) => same(p.spocName, name))
    // ending soon first (soonest on top), then the other active POs, then the rest; latest end date first within each
    .sort((a, b) => { const sa = endsInDays(a, today), sb = endsInDays(b, today)
      if ((sa !== null) !== (sb !== null)) return sa !== null ? -1 : 1
      if (sa !== null) return sa - sb
      return (a.status === 'ACTIVE' ? 0 : 1) - (b.status === 'ACTIVE' ? 0 : 1) || (b.endDate || '').localeCompare(a.endDate || '') }), [pos, name, today])
  const shown = useMemo(() => {
    const needle = dq.trim().toLowerCase()
    return mine.filter((p) => (tab === 'ALL' || p.status === tab)
      && (!needle || [p.poNumber, p.projectName].some((x) => x && x.toLowerCase().includes(needle))))
  }, [mine, tab, dq])

  if (!pos || !profiles) return <div className="space-y-6"><CardSkeleton lines={2} /><div className="card overflow-hidden"><TableSkeleton rows={5} cols={5} /></div></div>

  const displayName = profile?.name || mine[0]?.spocName || spocProjects[0]?.spocName || name
  const email = profile?.email || mine.find((p) => p.spocEmail)?.spocEmail || spocProjects.find((p) => p.spocEmail)?.spocEmail
  const active = mine.filter((p) => p.status === 'ACTIVE')
  const totals = (list) => {
    const byCur = {}
    list.forEach((p) => { byCur[p.currency] = (byCur[p.currency] || 0) + Number(p.totalValue) })
    const parts = Object.entries(byCur).map(([c, v]) => money(v, c))
    return parts.length ? parts.join(' + ') : '—'
  }
  const projects = [...new Set([...mine.map((p) => p.projectName), ...spocProjects.map((p) => p.name)])].sort()

  if (!profile && mine.length === 0 && spocProjects.length === 0) {
    return (
      <div>
        <BackLink />
        <div className="card"><Empty icon={Contact} title={`No SPOC called ${name}`}>They have no profile and no POs. It may have been renamed or removed.</Empty></div>
      </div>
    )
  }

  const removeProfile = async () => {
    setBusy(true)
    try {
      await api.del(`/api/spocs/${profile.id}`)
      toast.success('Profile deleted', `${profile.name}'s POs keep them as SPOC`)
      setConfirmDelete(false); refresh()
    } catch (e) { toast.error('Could not delete', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <div>
      <BackLink />

      {/* Header */}
      <div className="card mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-lg font-bold text-white">{initials(displayName)}</div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-xl font-bold">{displayName}</h1>
            {!profile && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">No profile yet</span>}
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Client SPOC{profile?.jobTitle && <> · {profile.jobTitle}</>}{profile?.organization && <> · {profile.organization}</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can.po.spoc && (profile
            ? <button className="btn-secondary" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" />Edit profile</button>
            : <button className="btn-primary" onClick={() => setEditing(true)}><UserPlus className="h-4 w-4" />Create profile</button>)}
          {mine.length > 0 && can.see.pos && (
            <Link to={`/purchase-orders?spoc=${encodeURIComponent(displayName)}`} className="btn-secondary">Open POs<ArrowRight className="h-4 w-4" /></Link>
          )}
          {profile && can.del.spocs && <button className="btn-ghost text-rose-600 dark:text-rose-400" onClick={() => setConfirmDelete(true)}><Trash2 className="h-4 w-4" />Delete profile</button>}
        </div>
      </div>

      <div className="grid gap-7 lg:grid-cols-3">
        {/* Details */}
        <div className="space-y-7">
          <section className="card space-y-4 p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Contact className="h-4 w-4 text-indigo-500" />SPOC information</h2>
            <Info label="Email" icon={Mail} value={email ? <a href={`mailto:${email}`} className="text-indigo-600 hover:underline dark:text-indigo-400">{email}</a> : '—'} />
            <Info label="Phone" icon={Phone} value={profile?.phone ? <a href={`tel:${profile.phone}`} className="text-indigo-600 hover:underline dark:text-indigo-400">{profile.phone}</a> : '—'} />
            <Info label="Job title" icon={Briefcase} value={profile?.jobTitle || '—'} />
            <Info label="Company / department" icon={Building2} value={profile?.organization || '—'} />
            <div>
              <p className="label flex items-center gap-1.5"><StickyNote className="h-3.5 w-3.5 text-slate-400" />Notes</p>
              <p className="whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-300">{profile?.notes || '—'}</p>
            </div>
            {!profile && (
              <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500 dark:bg-slate-800/50">
                Only the name{email ? ' and email' : ''} from the POs is known. {can.po.spoc ? 'Create a profile to add a phone number, job title and notes.' : ''}
              </p>
            )}
            {profile && <p className="text-xs text-slate-400">Profile updated {fmtDate(profile.updatedAt?.slice(0, 10))}</p>}
          </section>

          <section className="card grid grid-cols-2 gap-4 p-5">
            <Info label="POs" value={mine.length} strong />
            <Info label="Active POs" value={active.length} strong />
            <div className="col-span-2"><Info label="Active PO value" value={totals(active)} strong /></div>
            <div className="col-span-2"><Info label="Projects" value={projects.join(', ') || '—'} /></div>
          </section>
        </div>

        {/* POs */}
        <section className="card overflow-hidden lg:col-span-2">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 dark:border-slate-800 sm:flex-row sm:items-center">
            <h2 className="flex flex-1 items-center gap-2 font-semibold"><FileText className="h-4 w-4 text-indigo-500" />Assigned POs <span className="font-normal text-slate-400">({mine.length})</span></h2>
            <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800" role="tablist">
              {[['ALL', 'All'], ['ACTIVE', 'Active'], ['ENDED', 'Ended'], ['CLOSED', 'Closed']].map(([k, l]) => (
                <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={`rounded-md px-2.5 py-1 font-semibold ${tab === k ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}>{l}</button>
              ))}
            </div>
            <div className="relative sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input h-9 pl-9 text-sm" placeholder="PO number or project…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search this SPOC's POs" />
            </div>
          </div>
          {shown.length === 0 ? (
            <Empty icon={FileText} title={mine.length ? 'No matches' : 'No POs yet'}>
              {mine.length ? 'Change the filter or search.' : 'Assign this SPOC to POs from the Client SPOC page.'}
            </Empty>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {shown.map((p) => (
                <li key={p.id}>
                  <Link to={`/purchase-orders?po=${encodeURIComponent(p.poNumber)}`} title={`Open ${p.poNumber}`}
                    className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/40 ${endsInDays(p, today) !== null ? endingSoonRow : ''}`}>
                    <span className="flex min-w-[9rem] items-center gap-2"><span className="font-semibold">{p.poNumber}</span><StatusBadge status={p.status} /></span>
                    <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-300">{p.projectName}</span>
                    <PoDates po={p} today={today} />
                    <span className="w-36 shrink-0 text-right tabular-nums font-medium">{money(p.totalValue, p.currency)}</span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-300" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <SpocPositionsList positions={positions} />
      </div>

      {editing && (
        <SpocProfileModal profile={profile} initial={{ name: displayName, email: email || '' }}
          onClose={() => setEditing(false)}
          onSaved={(saved) => { setEditing(false); refresh(); if (!same(saved.name, name)) navigate(spocPath(saved.name), { replace: true }) }} />
      )}
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={removeProfile} busy={busy}
        title={`Delete ${profile?.name}'s profile?`}>
        The phone number, job title and notes are removed. Their {mine.length} PO{mine.length === 1 ? '' : 's'} keep them as SPOC.
      </ConfirmDialog>
    </div>
  )
}

function BackLink() {
  return <Link to="/spocs" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-indigo-600"><ArrowLeft className="h-4 w-4" />Client SPOC</Link>
}

function Info({ label, value, icon: Icon, strong }) {
  return (
    <div className="min-w-0">
      <p className="label">{label}</p>
      <p className={`flex items-center gap-1.5 break-words text-sm ${strong ? 'font-semibold' : ''}`}>{Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" />}<span className="min-w-0 break-words">{value}</span></p>
    </div>
  )
}

/** Create (no `profile`) or edit a SPOC profile. A new name or email is applied to the SPOC's POs too. */
export function SpocProfileModal({ profile, initial = {}, onClose, onSaved }) {
  const toast = useToast()
  const [form, setForm] = useState({
    name: profile?.name ?? initial.name ?? '', email: profile?.email ?? initial.email ?? '', phone: profile?.phone ?? '',
    jobTitle: profile?.jobTitle ?? '', organization: profile?.organization ?? '', notes: profile?.notes ?? '',
  })
  const [errors, setErrors] = useState({})
  const [phoneBad, phoneBox] = usePhoneProblem(form.phone, profile?.phone)
  const [saving, setSaving] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const renamed = profile && form.name.trim() && !same(form.name, profile.name)

  const save = async () => {
    const wrong = phoneProblem(form.phone, profile?.phone)
    if (wrong) { setErrors({ phone: wrong }); toast.error('Check the phone number'); return }
    setSaving(true); setErrors({})
    try {
      const saved = profile ? await api.put(`/api/spocs/${profile.id}`, form) : await api.post('/api/spocs', form)
      toast.success(profile ? 'Profile saved' : 'Profile created', saved.poCount ? `${saved.name} · ${saved.poCount} PO${saved.poCount === 1 ? '' : 's'}` : saved.name)
      onSaved(saved)
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save', errorText(e)) } finally { setSaving(false) }
  }

  return (
    <Modal open onClose={onClose} width="max-w-xl" title={profile ? `Edit SPOC profile · ${profile.name}` : 'New SPOC profile'}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={saving || !form.name.trim()} onClick={save}>{profile ? 'Save' : <><Plus className="h-4 w-4" />Create profile</>}</button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={errors.name} className="sm:col-span-2"
          hint={renamed ? `Their POs will show the new name instead of ${profile.name}.` : 'POs with this SPOC name are linked to the profile.'}>
          <input autoFocus className="input" maxLength={150} value={form.name} onChange={set('name')} placeholder="e.g. Mostafa Abotalb" />
        </Field>
        <Field label="Email" error={errors.email} hint="Also shown on their POs">
          <input type="email" className="input" maxLength={200} value={form.email} onChange={set('email')} />
        </Field>
        <Field label="Phone" error={errors.phone || phoneBad}>
          <PhoneInput label="Phone" value={form.phone} onChange={(phone) => setForm((f) => ({ ...f, phone }))} invalid={errors.phone || phoneBad} {...phoneBox} />
        </Field>
        <Field label="Job title" error={errors.jobTitle}>
          <input className="input" maxLength={150} value={form.jobTitle} onChange={set('jobTitle')} placeholder="e.g. Procurement Manager" />
        </Field>
        <Field label="Company / department" error={errors.organization}>
          <input className="input" maxLength={150} value={form.organization} onChange={set('organization')} placeholder="e.g. CBU" />
        </Field>
        <Field label="Notes" error={errors.notes} className="sm:col-span-2">
          <textarea className="input min-h-[90px]" maxLength={2000} value={form.notes} onChange={set('notes')} />
        </Field>
      </div>
    </Modal>
  )
}
