import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Building2, Globe2, ShieldCheck, Users as UsersIcon, History, Upload, Trash2, Save, UserPlus, KeyRound, Copy, Check, Search, Info,
} from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSettings, useSystem, useToast } from '../context'
import { PALETTES, applyBrand, swatch } from '../brand'
import { fmtDateTime } from '../format'
import { ConfirmDialog, Empty, Field, IconButton, Modal, PageHeader, Spinner, Tabs, Toggle } from '../components/ui'

const TABS = [
  { key: 'company', label: 'Company', icon: Building2 },
  { key: 'regional', label: 'Regional & numbering', icon: Globe2 },
  { key: 'access', label: 'Access & system', icon: ShieldCheck },
  { key: 'users', label: 'Users', icon: UsersIcon },
  { key: 'activity', label: 'Activity log', icon: History },
]

const LOCALE_LABEL = {
  'en-US': 'English (United States) — 1,234.56 · Jan 31, 2026',
  'en-GB': 'English (United Kingdom) — 1,234.56 · 31 Jan 2026',
  'en-IN': 'English (India) — 1,23,456.78',
  'en-AE': 'English (UAE)',
  'ar-EG': 'العربية (مصر) — Arabic digits',
  'de-DE': 'Deutsch — 1.234,56 · 31.01.2026',
  'fr-FR': 'Français — 1 234,56',
  'es-ES': 'Español — 1.234,56',
}

export default function Settings() {
  const [tab, setTab] = useState('company')
  return (
    <div>
      <PageHeader title="Settings" subtitle="Make the application fit your company: branding, formats, numbering, access rules and user accounts." />
      <div className="mb-5 overflow-x-auto">
        <Tabs active={tab} onChange={setTab} tabs={TABS.map((t) => ({ key: t.key, label: t.label }))} />
      </div>
      {['company', 'regional', 'access'].includes(tab) && <PreferencesForm tab={tab} />}
      {tab === 'users' && <UsersPanel />}
      {tab === 'activity' && <ActivityPanel />}
    </div>
  )
}

// ====================================================================== preferences

function PreferencesForm({ tab }) {
  const { settings, apply } = useSettings()
  const { refresh: refreshAuth } = useAuth()
  const { loadDate, refresh } = useSystem()
  const toast = useToast()
  const [f, setF] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => { if (settings?.locales && !f) setF(settings) }, [settings, f])
  // leaving the page without saving undoes the colour preview
  const saved = useRef(settings)
  saved.current = settings
  useEffect(() => () => { if (saved.current?.brandColor) applyBrand(saved.current.brandColor) }, [])
  if (!f) return <div className="flex justify-center p-16"><Spinner /></div>

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const dirty = Object.keys(f).some((k) => JSON.stringify(f[k]) !== JSON.stringify(settings?.[k]))

  const save = async () => {
    setSaving(true)
    try {
      const saved = await api.put('/api/settings', f)
      apply(saved)
      setF(saved)
      setErrors({})
      toast.success('Settings saved', 'Changes apply to everyone straight away.')
      await Promise.all([refreshAuth(), loadDate()])
      refresh()
    } catch (e) {
      setErrors(e.fieldErrors || {})
      toast.error('Could not save settings', errorText(e))
    } finally { setSaving(false) }
  }
  const discard = () => { setF(settings); applyBrand(settings.brandColor); setErrors({}) }

  return (
    <div className="space-y-5">
      {tab === 'company' && <CompanyTab f={f} set={set} errors={errors} />}
      {tab === 'regional' && <RegionalTab f={f} set={set} errors={errors} />}
      {tab === 'access' && <AccessTab f={f} set={set} errors={errors} />}
      <div className="sticky bottom-4 z-10 flex justify-end gap-2">
        {dirty && <span className="mr-auto self-center rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">Unsaved changes</span>}
        <button className="btn-secondary" disabled={!dirty || saving} onClick={discard}>Discard</button>
        <button className="btn-primary shadow-lg" disabled={!dirty || saving} onClick={save}>{saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}Save settings</button>
      </div>
    </div>
  )
}

function Section({ title, description, children }) {
  return (
    <section className="card grid gap-6 p-5 md:grid-cols-3">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{description}</p>}
      </div>
      <div className="space-y-4 md:col-span-2">{children}</div>
    </section>
  )
}

function CompanyTab({ f, set, errors }) {
  const toast = useToast()
  const fileRef = useRef(null)

  // Downscale the logo in the browser so it stays small (max 512 px, PNG).
  const onLogo = (file) => {
    if (!file) return
    if (!file.type.startsWith('image/') || file.type.includes('svg')) { toast.error('Unsupported file', 'Use a PNG, JPG, WEBP or GIF image.'); return }
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const scale = Math.min(1, 512 / Math.max(img.width, img.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        const url = canvas.toDataURL('image/png')
        if (url.length > 400000) { toast.error('Logo too large', 'Please use a simpler or smaller image.'); return }
        set('logoDataUrl', url)
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  }

  return (
    <>
      <Section title="Company details" description="Shown in the sidebar, on the sign-in page and on printed invoices.">
        <Field label="Company name" required error={errors.companyName}>
          <input className={`input ${errors.companyName ? 'input-error' : ''}`} value={f.companyName} maxLength={100} onChange={(e) => set('companyName', e.target.value)} />
        </Field>
        <Field label="Address / invoice header" error={errors.companyAddress} hint="Printed at the top of every invoice (address, tax number, phone…).">
          <textarea className="input" rows={3} maxLength={500} value={f.companyAddress} onChange={(e) => set('companyAddress', e.target.value)} />
        </Field>
      </Section>

      <Section title="Logo" description="A square or wide PNG/JPG works best. It is resized automatically.">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
            {f.logoDataUrl ? <img src={f.logoDataUrl} alt="Company logo" className="h-full w-full object-contain" /> : <Building2 className="h-8 w-8 text-slate-300" />}
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { onLogo(e.target.files?.[0]); e.target.value = '' }} />
          <button className="btn-secondary" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" />Upload logo</button>
          {f.logoDataUrl && <button className="btn-ghost text-rose-600" onClick={() => set('logoDataUrl', '')}><Trash2 className="h-4 w-4" />Remove</button>}
        </div>
        {errors.logoDataUrl && <p className="text-xs font-medium text-rose-600">{errors.logoDataUrl}</p>}
      </Section>

      <Section title="Brand colour" description="Used for buttons, links and highlights. The preview updates as you click.">
        <div className="flex flex-wrap gap-2">
          {f.brandColors.map((c) => (
            <button key={c} onClick={() => { set('brandColor', c); applyBrand(c) }} title={c}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium capitalize transition ${f.brandColor === c ? 'border-slate-900 ring-2 ring-slate-900/10 dark:border-white' : 'border-slate-200 hover:border-slate-400 dark:border-slate-700'}`}>
              <span className="h-4 w-4 rounded-full" style={{ background: swatch(c) }} />{c}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Preview</span>
          <button className="btn-primary">Primary button</button>
          <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-sm font-medium text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">Selected menu item</span>
          <span className="font-mono text-sm font-semibold text-indigo-600 dark:text-indigo-400">EMP-1001</span>
        </div>
        {!PALETTES[f.brandColor] && <p className="text-xs text-rose-600">Unknown colour</p>}
      </Section>
    </>
  )
}

function RegionalTab({ f, set, errors }) {
  const sample = useMemo(() => {
    try {
      return new Intl.NumberFormat(f.locale, { style: 'currency', currency: f.currency || 'USD' }).format(123456.78)
    } catch { return '—' }
  }, [f.locale, f.currency])
  const ym = new Date()
  const stem = `${(f.invoicePrefix || '').toUpperCase()}${ym.getFullYear()}${String(ym.getMonth() + 1).padStart(2, '0')}-001`
  return (
    <>
      <Section title="Currency & format" description="Default currency for new POs and totals, and how numbers and dates are written.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Default currency" required error={errors.currency} hint="3-letter ISO code, e.g. USD, EUR, GBP, EGP, AED, SAR">
            <input className={`input uppercase ${errors.currency ? 'input-error' : ''}`} maxLength={3} value={f.currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} />
          </Field>
          <Field label="Regional format" error={errors.locale}>
            <select className="input" value={f.locale} onChange={(e) => set('locale', e.target.value)}>
              {f.locales.map((l) => <option key={l} value={l}>{LOCALE_LABEL[l] || l}</option>)}
            </select>
          </Field>
        </div>
        <p className="text-sm text-slate-500">Example: <b className="text-slate-800 dark:text-slate-200">{sample}</b></p>
        <p className="flex items-start gap-1.5 text-xs text-slate-500"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />Each PO keeps its own currency; changing the default does not convert existing POs.</p>
      </Section>

      <Section title="Numbering" description="Prefixes for new Employee IDs and issued invoice numbers. Existing numbers never change.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Employee ID prefix" required error={errors.employeeIdPrefix} hint={`Next IDs look like ${(f.employeeIdPrefix || '').toUpperCase()}1001`}>
            <input className={`input uppercase ${errors.employeeIdPrefix ? 'input-error' : ''}`} maxLength={10} value={f.employeeIdPrefix} onChange={(e) => set('employeeIdPrefix', e.target.value.toUpperCase())} />
          </Field>
          <Field label="Invoice number prefix" required error={errors.invoicePrefix} hint={`Next invoice looks like ${stem}`}>
            <input className={`input uppercase ${errors.invoicePrefix ? 'input-error' : ''}`} maxLength={10} value={f.invoicePrefix} onChange={(e) => set('invoicePrefix', e.target.value.toUpperCase())} />
          </Field>
        </div>
      </Section>

      <Section title="Invoice footer" description="Payment terms, bank details or a thank-you note, printed at the bottom of every invoice.">
        <Field error={errors.invoiceFooter}>
          <textarea className="input" rows={4} maxLength={1000} placeholder="e.g. Payment due within 30 days. Bank: … IBAN: …" value={f.invoiceFooter} onChange={(e) => set('invoiceFooter', e.target.value)} />
        </Field>
      </Section>
    </>
  )
}

function AccessTab({ f, set, errors }) {
  return (
    <>
      <Section title="Roles" description="What each type of account can do. Assign roles in the Users tab.">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead><tr><th className="th pl-0">Role</th><th className="th">View & export</th><th className="th">Create & edit</th><th className="th">Delete</th><th className="th">Settings & users</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              <tr><td className="td pl-0 font-semibold">Administrator</td><td className="td">✓</td><td className="td">✓</td><td className="td">✓</td><td className="td">✓</td></tr>
              <tr><td className="td pl-0 font-semibold">Manager</td><td className="td">✓</td><td className="td">✓</td><td className="td">{f.managersCanDelete ? '✓' : '—'}</td><td className="td">—</td></tr>
              <tr><td className="td pl-0 font-semibold">Viewer</td><td className="td">✓</td><td className="td">—</td><td className="td">—</td><td className="td">—</td></tr>
            </tbody>
          </table>
        </div>
        <Toggle checked={f.managersCanDelete} onChange={(v) => set('managersCanDelete', v)}
          label="Allow managers to delete records"
          description="Employees, POs, line items, projects and issued invoices. Deletions are always written to the activity log." />
      </Section>

      <Section title="System date simulator" description="Lets an administrator move “today” to test resignations and invoices. Turn it off for real use.">
        <Toggle checked={f.dateSimulationEnabled} disabled={!f.dateSimulationAllowedByServer}
          onChange={(v) => set('dateSimulationEnabled', v)}
          label="Show the System Date simulator"
          description={f.dateSimulationAllowedByServer
            ? 'When turned off, the date goes back to the real calendar date for everyone.'
            : 'Disabled on this server (ALLOW_DATE_SIMULATION=false).'} />
        {errors.dateSimulationEnabled && <p className="text-xs text-rose-600">{errors.dateSimulationEnabled}</p>}
      </Section>
    </>
  )
}

// ====================================================================== users

const ROLES = [
  { value: 'ADMIN', label: 'Administrator' },
  { value: 'MANAGER', label: 'Manager' },
  { value: 'VIEWER', label: 'Viewer (read-only)' },
]

function UsersPanel() {
  const { user: me } = useAuth()
  const toast = useToast()
  const [rows, setRows] = useState(null)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [resetting, setResetting] = useState(null)
  const [secret, setSecret] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = () => api.get('/api/users').then(setRows).catch((e) => { setRows([]); toast.error('Could not load users', e.message) })
  useEffect(() => { load() }, []) // eslint-disable-line

  const doReset = async () => {
    setBusy(true)
    try {
      const r = await api.post(`/api/users/${resetting.id}/reset-password`)
      setResetting(null)
      setSecret({ user: r.user, password: r.temporaryPassword, reset: true })
      load()
    } catch (e) { toast.error('Could not reset password', errorText(e)) } finally { setBusy(false) }
  }
  const doDelete = async () => {
    setBusy(true)
    try {
      await api.del(`/api/users/${deleting.id}`)
      toast.success('User deleted', deleting.username)
      setDeleting(null)
      load()
    } catch (e) { toast.error('Could not delete user', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
        <div>
          <h2 className="font-semibold">User accounts</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">New users get a temporary password and choose their own at first sign-in.</p>
        </div>
        <button className="btn-primary" onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" />Add user</button>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
          <thead><tr><th className="th">User</th><th className="th">Role</th><th className="th">Status</th><th className="th">Last sign-in</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows?.map((u) => (
              <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="td"><p className="font-semibold">{u.fullName}{u.username === me.username && <span className="ml-2 text-xs font-normal text-slate-400">(you)</span>}</p><p className="font-mono text-xs text-slate-500">{u.username}</p></td>
                <td className="td">{ROLES.find((r) => r.value === u.role)?.label}</td>
                <td className="td">
                  {!u.enabled
                    ? <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">Disabled</span>
                    : u.mustChangePassword
                      ? <span className="text-xs font-medium text-amber-700 dark:text-amber-400">Temporary password</span>
                      : <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Active</span>}
                </td>
                <td className="td text-sm text-slate-500">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never'}</td>
                <td className="td">
                  <div className="flex justify-end gap-1">
                    <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setEditing(u)}>Edit</button>
                    <IconButton icon={KeyRound} label="Reset password" onClick={() => setResetting(u)} />
                    <IconButton icon={Trash2} label="Delete user" danger disabled={u.username === me.username} onClick={() => setDeleting(u)} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows && <div className="flex justify-center p-10"><Spinner /></div>}
      </div>

      <UserModal open={adding} onClose={() => setAdding(false)} onSaved={(r) => { setAdding(false); setSecret({ user: r.user, password: r.temporaryPassword }); load() }} />
      <UserModal open={!!editing} user={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />

      <ConfirmDialog open={!!resetting} onClose={() => setResetting(null)} onConfirm={doReset} busy={busy} danger={false} confirmLabel="Reset password" title="Reset password?">
        <p>A new temporary password will be created for <b>{resetting?.fullName}</b>. Their current password stops working immediately.</p>
      </ConfirmDialog>
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={doDelete} busy={busy} title="Delete user?" confirmLabel="Delete user">
        <p><b>{deleting?.fullName}</b> ({deleting?.username}) will no longer be able to sign in. Their past actions stay in the activity log.</p>
        <p className="text-xs">Tip: to block access temporarily, edit the user and turn off “Account enabled” instead.</p>
      </ConfirmDialog>
      <SecretModal secret={secret} onClose={() => setSecret(null)} />
    </div>
  )
}

function UserModal({ open, user, onClose, onSaved }) {
  const toast = useToast()
  const editing = !!user
  const [f, setF] = useState({})
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) {
      setF(editing ? { fullName: user.fullName, role: user.role, enabled: user.enabled } : { username: '', fullName: '', role: 'MANAGER', password: '' })
      setErrors({})
    }
  }, [open]) // eslint-disable-line
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    setBusy(true)
    try {
      const r = editing
        ? await api.put(`/api/users/${user.id}`, f)
        : await api.post('/api/users', { ...f, password: f.password || null })
      toast.success(editing ? 'User updated' : 'User created', editing ? user.username : f.username.toLowerCase())
      onSaved(r)
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save user', errorText(e)) } finally { setBusy(false) }
  }
  if (!open) return null
  return (
    <Modal open={open} onClose={onClose} title={editing ? `Edit ${user.username}` : 'Add user'}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{editing ? 'Save' : 'Create user'}</button></>}>
      <div className="space-y-4">
        {!editing && (
          <Field label="Username" required error={errors.username} hint="Used to sign in, e.g. first.last">
            <input className={`input ${errors.username ? 'input-error' : ''}`} value={f.username || ''} onChange={set('username')} autoFocus />
          </Field>
        )}
        <Field label="Full name" required error={errors.fullName}><input className="input" value={f.fullName || ''} onChange={set('fullName')} /></Field>
        <Field label="Role" required error={errors.role}>
          <select className="input" value={f.role || ''} onChange={set('role')}>
            {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
        {!editing && (
          <Field label="Temporary password" error={errors.password} hint="Leave empty to generate one. The user must change it at first sign-in.">
            <input className="input" type="text" autoComplete="off" value={f.password || ''} onChange={set('password')} />
          </Field>
        )}
        {editing && <Toggle checked={!!f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label="Account enabled" description="Disabled users are signed out immediately and can't sign in." />}
      </div>
    </Modal>
  )
}

function SecretModal({ secret, onClose }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => setCopied(false), [secret])
  if (!secret) return null
  const copy = async () => {
    try { await navigator.clipboard.writeText(secret.password); setCopied(true) } catch { /* clipboard blocked */ }
  }
  return (
    <Modal open onClose={onClose} title={secret.reset ? 'New temporary password' : 'User created'}
      footer={<button className="btn-primary" onClick={onClose}>Done</button>}>
      <div className="space-y-3 text-sm">
        <p>Give these sign-in details to <b>{secret.user.fullName}</b>. The password is shown <b>only once</b>; they will choose their own after signing in.</p>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
          <p className="text-xs text-slate-500">Username</p>
          <p className="font-mono font-semibold">{secret.user.username}</p>
          <p className="mt-2 text-xs text-slate-500">Temporary password</p>
          <div className="flex items-center gap-2">
            <p className="font-mono text-base font-semibold tracking-wide">{secret.password}</p>
            <button className="btn-ghost px-2 py-1 text-xs" onClick={copy}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? 'Copied' : 'Copy'}</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

// ====================================================================== activity log

const ACTION_LABEL = (a) => a.toLowerCase().replaceAll('_', ' ').replace(/^\w/, (c) => c.toUpperCase())

function ActivityPanel() {
  const [rows, setRows] = useState(null)
  const [q, setQ] = useState('')
  useEffect(() => { api.get('/api/audit?limit=500').then(setRows).catch(() => setRows([])) }, [])
  const filtered = (rows || []).filter((r) => !q || [r.username, r.action, r.entityType, r.entityRef, r.details]
    .some((v) => v && v.toLowerCase().includes(q.toLowerCase())))
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-slate-800 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-semibold">Activity log</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">Who changed what, newest first (last 500 entries).</p>
        </div>
        <div className="relative sm:ml-auto sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Filter by user, action, record…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
          <thead><tr><th className="th">When</th><th className="th">User</th><th className="th">Action</th><th className="th">Record</th><th className="th">Details</th></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((r) => (
              <tr key={r.id}>
                <td className="td text-xs text-slate-500">{fmtDateTime(r.occurredAt)}</td>
                <td className="td font-mono text-xs">{r.username}</td>
                <td className="td"><span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${r.action.includes('DELETED') || r.action.includes('FAILED') ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>{ACTION_LABEL(r.action)}</span></td>
                <td className="td text-sm">{[r.entityType, r.entityRef].filter(Boolean).join(' · ') || '—'}</td>
                <td className="td max-w-md whitespace-normal text-sm text-slate-600 dark:text-slate-400">{r.details || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows && <div className="flex justify-center p-10"><Spinner /></div>}
        {rows && filtered.length === 0 && <Empty icon={History} title="No activity found" />}
      </div>
    </div>
  )
}
