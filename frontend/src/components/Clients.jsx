import { useEffect, useMemo, useRef, useState } from 'react'
import { Building2, ImagePlus, Lock, Pencil, Search, Trash2 } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { Field, Modal, Spinner } from './ui'

/** Clients (e.g. Vodafone Egypt): each owns projects, and through them POs, SPOCs, positions and staff. */

export const CLIENT_COLORS = ['#e60000', '#7c3aed', '#0284c7', '#059669', '#ea580c', '#db2777', '#ca8a04', '#475569']
export const CLIENT_CURRENCIES = ['EGP', 'USD', 'EUR', 'SAR', 'AED', 'GBP']

export const clientColor = (c) => c?.color || CLIENT_COLORS[((c?.id || 0) + 2) % CLIENT_COLORS.length]
export const clientInitials = (c) => (c?.code
  || (c?.name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('')).toUpperCase().slice(0, 4)

/** The client's picture when it has one (whole, on white), else its colour with its initials. */
export function ClientLogo({ client, size = 'md' }) {
  const [broken, setBroken] = useState(null)   // an address that didn't load
  const s = { sm: 'h-8 w-8 rounded-lg text-[10px]', md: 'h-11 w-11 rounded-xl text-sm', lg: 'h-14 w-14 rounded-2xl text-lg' }[size]
  const src = client?.logoUrl
  if (src && src !== broken) {
    return (
      <span className={`grid shrink-0 place-items-center overflow-hidden bg-white ring-1 ring-inset ring-slate-200 dark:ring-white/10 ${size === 'sm' ? 'p-0.5' : 'p-1'} ${s}`} aria-hidden>
        <img src={src} alt="" className="h-full w-full min-h-0 min-w-0 object-contain" onError={() => setBroken(src)} />
      </span>
    )
  }
  return <span className={`grid shrink-0 place-items-center font-bold text-white ${s}`} style={{ background: clientColor(client) }} aria-hidden>{clientInitials(client)}</span>
}

const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/gif']
const LOGO_MAX = 5 * 1024 * 1024
/** What to do with the logo when saving: undefined = leave it, null = take it off, a File = set it. */
const saveLogo = (id, logo) => (logo === undefined ? Promise.resolve() : logo ? api.upload(`/api/clients/${id}/logo`, logo) : api.del(`/api/clients/${id}/logo`))

/** The logo as it will look, with Choose picture / Remove. value: see saveLogo. */
function LogoPicker({ client, value, onChange }) {
  const toast = useToast()
  const input = useRef(null)
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!value) { setUrl(null); return undefined }
    const u = URL.createObjectURL(value)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [value])
  const shown = value === undefined ? client?.logoUrl : value ? url : null
  const pick = (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    if (!LOGO_TYPES.includes(f.type)) { toast.error('Not a picture we can use', 'Choose a PNG, JPEG or GIF file.'); return }
    if (f.size > LOGO_MAX) { toast.error('That logo is too large', 'It can be at most 5 MB.'); return }
    onChange(f)
  }
  return (
    <div className="flex items-center gap-4">
      <ClientLogo client={{ ...client, logoUrl: shown }} size="lg" />
      <div className="min-w-0">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => input.current?.click()}><ImagePlus className="h-3.5 w-3.5" />{shown ? 'Change picture' : 'Choose picture'}</button>
          {shown && <button type="button" className="btn-ghost px-2.5 py-1.5 text-xs text-rose-600" onClick={() => onChange(client?.logoUrl ? null : undefined)}><Trash2 className="h-3.5 w-3.5" />Remove</button>}
        </div>
        <p className="mt-1.5 text-xs text-slate-500">PNG, JPG, JPEG or GIF, up to 5 MB. Without one, the colour and short code are shown.</p>
        <input ref={input} type="file" accept=".png,.jpg,.jpeg,.gif,image/png,image/jpeg,image/gif" className="hidden" onChange={pick} aria-label="Client logo" />
      </div>
    </div>
  )
}

/** The logo with a small pencil: click it to change the picture. Just the logo for people who can't edit clients. */
export function ClientLogoButton({ client, size = 'md' }) {
  const { can } = useAuth()
  const { refresh } = useSystem()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [logo, setLogo] = useState(undefined)
  const [busy, setBusy] = useState(false)
  if (!can.projects) return <ClientLogo client={client} size={size} />
  const save = async () => {
    setBusy(true)
    try {
      await saveLogo(client.id, logo)
      toast.success(logo ? 'Logo saved' : 'Logo removed', client.name)
      setOpen(false); refresh()
    } catch (e) { toast.error('Could not save the logo', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <>
      <button type="button" onClick={() => { setLogo(undefined); setOpen(true) }} title={`Change the logo of ${client.name}`} aria-label={`Change the logo of ${client.name}`}
        className="group/logo relative shrink-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
        <ClientLogo client={client} size={size} />
        <span className={`absolute -bottom-1.5 -right-1.5 grid place-items-center rounded-full bg-white text-slate-500 shadow ring-1 ring-slate-200 transition group-hover/logo:bg-indigo-600 group-hover/logo:text-white dark:bg-slate-800 dark:text-slate-300 dark:ring-white/10 ${size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'}`}>
          <Pencil className={size === 'sm' ? 'h-2 w-2' : 'h-3 w-3'} /></span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Logo of ${client.name}`}
        footer={<><button className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" disabled={busy || logo === undefined} onClick={save}>{busy && <Spinner className="h-4 w-4" />}Save logo</button></>}>
        <LogoPicker client={client} value={logo} onChange={setLogo} />
      </Modal>
    </>
  )
}

/**
 * Every client and every project (with its clientId), reloaded whenever data changes.
 * clientOf(projectId) / clientOfName(projectName) give a project's client id (null = none).
 */
export function useClients() {
  const { version } = useSystem()
  const [state, setState] = useState({ clients: null, projects: [] })
  useEffect(() => {
    let live = true
    Promise.all([api.get('/api/clients'), api.get('/api/projects')])
      .then(([clients, projects]) => { if (live) setState({ clients, projects }) })
      .catch(() => { if (live) setState({ clients: [], projects: [] }) })
    return () => { live = false }
  }, [version])
  return useMemo(() => {
    const byProjectId = new Map(state.projects.map((p) => [String(p.id), p.clientId ?? null]))
    const byProjectName = new Map(state.projects.map((p) => [p.name, p.clientId ?? null]))
    const list = state.clients || []
    return {
      clients: state.clients, list, projects: state.projects,
      byId: new Map(list.map((c) => [String(c.id), c])),
      clientOf: (projectId) => (projectId == null ? null : byProjectId.get(String(projectId)) ?? null),
      clientOfName: (projectName) => (projectName ? byProjectName.get(projectName) ?? null : null),
    }
  }, [state])
}

/** A client filter value ('' all, 'none' no client, else a client id) against a project's client id. */
export const clientMatches = (value, clientId) => !value || (value === 'none' ? clientId == null : String(clientId) === String(value))

/** The Client select used on list pages; hidden while there is only one client (unless one is picked). */
export function ClientFilter({ value, onChange, clients, className = '', withNone = false }) {
  if (clients.length < 2 && !value) return null
  return (
    <select className={`input ${className}`} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Client">
      <option value="">All clients</option>
      {clients.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
      {withNone && <option value="none">No client</option>}
    </select>
  )
}

/** Shown beside a client only chosen people can see. */
export function RestrictedTag({ className = '' }) {
  return (
    <span title="Only chosen users, chosen roles and administrators can see this client"
      className={`inline-flex shrink-0 items-center gap-1 rounded-md bg-violet-50 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-violet-700 ring-1 ring-inset ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-300 ${className}`}>
      <Lock className="h-3 w-3" />Restricted</span>
  )
}

/** Administrators and "Client visibility": everyone, or only the ticked users and roles. value: { restricted, userIds, roleIds }. */
function AccessPicker({ value, onChange }) {
  const [choices, setChoices] = useState(null)   // { users, roles }
  const { user: me, can } = useAuth()
  const [q, setQ] = useState('')
  useEffect(() => { api.get('/api/clients/access-choices').then(setChoices).catch(() => setChoices({ users: [], roles: [] })) }, [])
  const self = (u) => !can.admin && u.id === me?.id   // they stay on the list: they can't lock themselves out
  const picked = new Set(value.userIds)
  const pickedRoles = new Set(value.roleIds)
  const byRole = (u) => u.roleId != null && pickedRoles.has(u.roleId)   // in already, through their role
  const list = (choices?.users || []).filter((u) => u.enabled || picked.has(u.id))
  const count = list.filter((u) => u.enabled && (picked.has(u.id) || self(u) || byRole(u))).length
  const finds = (s) => s.toLowerCase().includes(q.trim().toLowerCase())
  const shown = list.filter((u) => finds(`${u.fullName} ${u.title || ''} ${u.roleLabel}`))
  const shownRoles = (choices?.roles || []).filter((r) => finds(r.name))
  const heading = 'px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400'
  const toggle = (id) => onChange({ ...value, userIds: picked.has(id) ? value.userIds.filter((x) => x !== id) : [...value.userIds, id] })
  const toggleRole = (id) => onChange({ ...value, roleIds: pickedRoles.has(id) ? value.roleIds.filter((x) => x !== id) : [...(value.roleIds || []), id] })
  const option = (restricted, title, text) => (
    <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-sm ${value.restricted === restricted ? 'border-indigo-400 bg-indigo-50/50 dark:border-indigo-400/50 dark:bg-indigo-500/10' : 'border-slate-200 dark:border-slate-700'}`}>
      <input type="radio" name="client-access" className="mt-0.5 accent-indigo-600" checked={value.restricted === restricted} onChange={() => onChange({ ...value, restricted })} />
      <span><b className="font-semibold">{title}</b><span className="block text-xs text-slate-500">{text}</span></span>
    </label>
  )
  return (
    <fieldset>
      <legend className="label">Who can see this client</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {option(false, 'Everyone', 'Every user, as far as their role allows')}
        {option(true, 'Only chosen users or roles', 'Hidden from everyone else, everywhere in the app')}
      </div>
      {value.restricted && (
        <div className="mt-2 rounded-lg border border-slate-200 dark:border-slate-700">
          <div className="relative border-b border-slate-100 p-2 dark:border-slate-800">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input className="input py-1.5 pl-8 text-sm" placeholder="Search roles and users…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search roles and users" />
          </div>
          <ul className="max-h-72 overflow-y-auto py-1">
            {!choices && <li className="px-3 py-2 text-sm text-slate-500">Loading…</li>}
            {choices && !shown.length && !shownRoles.length && <li className="px-3 py-2 text-sm text-slate-500">{q.trim() ? 'No matches' : 'There are no users besides administrators yet.'}</li>}
            {shownRoles.length > 0 && <li className={heading}>Roles</li>}
            {shownRoles.map((r) => (
              <li key={`role-${r.id}`}>
                <label className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={pickedRoles.has(r.id)} onChange={() => toggleRole(r.id)} />
                  <span className="min-w-0 flex-1 truncate">{r.name}</span>
                  <span className="shrink-0 text-xs text-slate-500">{r.users} user{r.users === 1 ? '' : 's'}</span>
                </label>
              </li>
            ))}
            {shown.length > 0 && <li className={heading}>Users</li>}
            {shown.map((u) => (
              <li key={u.id}>
                <label className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={picked.has(u.id) || self(u) || byRole(u)} disabled={self(u) || byRole(u)} onChange={() => toggle(u.id)} />
                  <span className="min-w-0 flex-1 truncate">{u.fullName}{self(u) && <span className="text-slate-400"> (you)</span>}{!u.enabled && <span className="text-slate-400"> (disabled)</span>}</span>
                  <span className="max-w-[45%] shrink-0 truncate text-xs text-slate-500">{byRole(u) ? 'Through their role' : u.title || u.roleLabel}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500 dark:border-slate-800">{count ? `${count} user${count === 1 ? '' : 's'} can see it, plus administrators.` : 'Nobody chosen: administrators only.'}{pickedRoles.size > 0 && ' Anyone given a chosen role later sees it too.'} Everyone else won't see its projects, POs, staff, positions, invoices or figures. What the chosen people see still follows their role.</p>
        </div>
      )}
    </fieldset>
  )
}

/** Only who can see a client: for someone with "Client visibility" who may not edit clients. */
export function ClientAccessModal({ client, open, onClose, onSaved }) {
  const toast = useToast()
  const [access, setAccess] = useState(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!open) return
    setAccess(null)
    api.get(`/api/clients/${client.id}/access`).then(setAccess).catch((e) => { toast.error('Could not load who can see it', errorText(e)); onClose() })
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setSaving(true)
    try { await api.put(`/api/clients/${client.id}/access`, access); toast.success('Client visibility saved', client.name); onSaved?.(); onClose() }
    catch (e) { toast.error('Could not save', errorText(e)) } finally { setSaving(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title={`Who can see ${client.name}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!access || saving} onClick={save}>Save</button></>}>
      {access ? <AccessPicker value={access} onChange={setAccess} /> : <p className="text-sm text-slate-500">Loading…</p>}
    </Modal>
  )
}

/** Create or edit a client: name, short code, default currency, colour and notes. */
export function ClientModal({ open, onClose, onSaved, client }) {
  const toast = useToast()
  const { can } = useAuth()
  const editing = !!client
  const [access, setAccess] = useState(null)        // null = not loaded (or not theirs to set): left as it is
  const [accessWas, setAccessWas] = useState(null)
  const blank = { name: '', code: '', defaultCurrency: 'EGP', color: CLIENT_COLORS[1], notes: '' }
  const [form, setForm] = useState(blank)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [logo, setLogo] = useState(undefined)
  useEffect(() => {
    if (!open) return
    setForm(editing ? { name: client.name, code: client.code || '', defaultCurrency: client.defaultCurrency || '', color: clientColor(client), notes: client.notes || '' } : blank)
    setErrors({}); setLogo(undefined)
    setAccess(null); setAccessWas(null)
    if (can.clientAccess) {
      const got = (a) => { setAccess(a); setAccessWas(JSON.stringify(a)) }
      if (editing) api.get(`/api/clients/${client.id}/access`).then(got).catch(() => {})
      else got({ restricted: false, userIds: [], roleIds: [] })
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const submit = async () => {
    setSaving(true)
    try {
      const saved = editing ? await api.put(`/api/clients/${client.id}`, form) : await api.post('/api/clients', form)
      // the client itself is saved by now: a refused picture is said, but doesn't undo it
      try { await saveLogo(saved.id, logo) } catch (e) { toast.error('The logo was not saved', errorText(e)) }
      if (access && JSON.stringify(access) !== accessWas) {
        try { await api.put(`/api/clients/${saved.id}/access`, access) } catch (e) { toast.error('Who can see it was not saved', errorText(e)) }
      }
      toast.success(editing ? 'Client updated' : 'Client created', saved.name)
      onSaved?.(saved); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save client', errorText(e)) } finally { setSaving(false) }
  }
  const preview = { ...form, id: client?.id, logoUrl: client?.logoUrl }
  return (
    <Modal open={open} onClose={onClose} title={editing ? `Edit ${client.name}` : 'New client'}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={saving || !form.name.trim()} onClick={submit}>{editing ? 'Save' : 'Create client'}</button></>}>
      <div className="space-y-4">
        {!editing && <p className="text-sm text-slate-500">It starts empty: add its projects and SPOCs from the client's page.</p>}
        <Field label="Client name" required error={errors.name}>
            <input className={`input ${errors.name ? 'input-error' : ''}`} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Acme Telecom" autoFocus />
        </Field>
        <div><p className="label">Logo</p><LogoPicker client={preview} value={logo} onChange={setLogo} /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Short code" hint="Shown in its badge; initials when empty" error={errors.code}>
            <input className="input uppercase" maxLength={4} value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="e.g. AT" />
          </Field>
          <Field label="Default currency" hint="New POs of its projects start with it" error={errors.defaultCurrency}>
            <select className="input" value={form.defaultCurrency} onChange={(e) => set('defaultCurrency', e.target.value)}>
              <option value="">Not set</option>
              {[...new Set([...CLIENT_CURRENCIES, form.defaultCurrency].filter(Boolean))].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Colour" error={errors.color}>
          <div className="flex flex-wrap gap-2">
            {CLIENT_COLORS.map((c) => (
              <button key={c} type="button" onClick={() => set('color', c)} aria-label={`Colour ${c}`} aria-pressed={form.color === c}
                className={`h-8 w-8 rounded-lg ring-offset-2 transition dark:ring-offset-slate-900 ${form.color === c ? 'ring-2 ring-slate-900 dark:ring-white' : 'hover:scale-105'}`} style={{ background: c }} />
            ))}
          </div>
        </Field>
        {access && <AccessPicker value={access} onChange={setAccess} />}
        <Field label="Notes" error={errors.notes}><textarea className="input" rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Optional" /></Field>
      </div>
    </Modal>
  )
}

export const ClientIcon = Building2
