// Administration (administrators only): users and the roles that decide which sections they can open,
// which sensitive fields they can see and what they may change.
import { useEffect, useMemo, useState } from 'react'
import {
  UserPlus, KeyRound, Trash2, Copy, Check, Search, Plus, Pencil, ShieldCheck, Lock, Users as UsersIcon,
  LayoutGrid, EyeOff, Wrench, Power, Bell,
} from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useToast } from '../context'
import { fmtDateTime } from '../format'
import { ConfirmDialog, Field, IconButton, Modal, PageHeader, Spinner, Tabs, Toggle, copyText } from '../components/ui'
import { AdminDelegations } from '../components/Delegation'

const KINDS = [
  { key: 'SECTION', title: 'Sections they can open', hint: 'Pages in the sidebar.', icon: LayoutGrid },
  { key: 'FIELD', title: 'Sensitive fields they can see', hint: 'Hidden fields come back empty from the server.', icon: EyeOff },
  { key: 'CHANGE', title: 'What they may change', hint: 'Without these, the sections they open are read-only.', icon: Wrench },
  { key: 'NOTIFY', title: 'Notifications they get', hint: 'In the bell. Each one is sent only if they can open a section it is about.', icon: Bell },
]

/** A notification is sent only when one of its sections is ticked too (administrators get all of them). */
const notificationReaches = (p, set) => set.has('ADMIN') || !(p.visibleWith?.length) || p.visibleWith.some((s) => set.has(s))

export default function Administration() {
  const [tab, setTab] = useState('users')
  const [catalog, setCatalog] = useState(null)
  const toast = useToast()
  const loadCatalog = () => api.get('/api/users/catalog').then(setCatalog).catch((e) => toast.error('Could not load roles', e.message))
  useEffect(() => { loadCatalog() }, []) // eslint-disable-line
  return (
    <div>
      <PageHeader title="Users & Roles" subtitle="Who can sign in, and what each role can open, see and change. Changes apply on the user's next click." />
      <div className="mb-5">
        <Tabs active={tab} onChange={setTab} tabs={[{ key: 'users', label: 'Users' }, { key: 'roles', label: 'Roles & permissions' }, { key: 'delegations', label: 'Delegations' }]} />
      </div>
      {!catalog ? <div className="flex justify-center p-16"><Spinner /></div>
        : tab === 'users' ? <UsersPanel catalog={catalog} onRolesChanged={loadCatalog} goRoles={() => setTab('roles')} />
          : tab === 'delegations' ? <AdminDelegations catalog={catalog} />
            : <RolesPanel catalog={catalog} onChanged={loadCatalog} />}
    </div>
  )
}

/** What a permission list adds up to: sections they open, sensitive fields hidden, what they may change. */
function accessParts(perms, catalog) {
  const by = (kind) => catalog.permissions.filter((p) => p.kind === kind)
  const has = new Set(perms)
  if (has.has('ADMIN')) return null
  const sections = by('SECTION').filter((p) => has.has(p.key)).map((p) => p.label)
  const hidden = by('FIELD').filter((p) => !has.has(p.key)).map((p) => p.label.toLowerCase())
  // by area: a whole area ticked reads as "All <area>", otherwise each permission is named
  const changes = []
  for (const area of [...new Set(by('CHANGE').map((p) => p.area))]) {
    const items = by('CHANGE').filter((p) => p.area === area)
    const held = items.filter((p) => has.has(p.key))
    if (held.length && held.length === items.length && items.length > 1) changes.push(`All of ${(area || '').toLowerCase()}`)
    else changes.push(...held.map((p) => p.label))
  }
  const notify = by('NOTIFY')
  const gets = notify.filter((p) => has.has(p.key) && notificationReaches(p, has))
  return {
    notified: notify.length === 0 ? null : gets.length === notify.length ? 'All notifications' : gets.length ? gets.map((p) => p.label).join(', ') : 'None',
    sees: sections.length === by('SECTION').length ? 'All sections' : sections.length ? sections.join(', ') : 'No sections',
    hidden: hidden.length ? hidden.join(', ') : null,
    changes: changes.length ? changes.join(', ') : 'Read-only',
  }
}

/** Short "what can they do" line for a permission list. */
function summary(perms, catalog) {
  const a = accessParts(perms, catalog)
  if (!a) return 'Everything (administrator)'
  return [a.sees, a.hidden && `no ${a.hidden.replace(/, /g, ' or ')}`, a.changes === 'Read-only' ? 'read-only' : `changes: ${a.changes}`].filter(Boolean).join(' · ')
}

/** The same, laid out as labelled lines that wrap inside a table cell or card. */
function AccessSummary({ perms, catalog }) {
  const a = accessParts(perms, catalog)
  if (!a) return <span className="font-medium text-slate-700 dark:text-slate-200">Everything (administrator)</span>
  const row = (label, text, cls = '') => (
    <p className="flex gap-2"><span className="w-[4.5rem] shrink-0 font-semibold uppercase tracking-wide text-[10px] leading-4 text-slate-400">{label}</span><span className={`min-w-0 break-words ${cls}`}>{text}</span></p>
  )
  return (
    <div className="space-y-1 whitespace-normal">
      {row('Sees', a.sees)}
      {a.hidden && row('Hidden', a.hidden, 'text-amber-700 dark:text-amber-400')}
      {row('Changes', a.changes)}
      {a.notified && row('Notified', a.notified, a.notified === 'None' ? 'text-slate-400' : '')}
    </div>
  )
}

// ====================================================================== users

function UsersPanel({ catalog, onRolesChanged, goRoles }) {
  const { user: me, refresh: refreshMe } = useAuth()
  const toast = useToast()
  const [rows, setRows] = useState(null)
  const [q, setQ] = useState('')
  const [show, setShow] = useState('all')
  const [editing, setEditing] = useState(null)   // user, or {} for a new one
  const [confirm, setConfirm] = useState(null)   // { kind: 'delete' | 'reset' | 'disable', user }
  const [secret, setSecret] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = () => api.get('/api/users').then(setRows).catch((e) => { setRows([]); toast.error('Could not load users', e.message) })
  useEffect(() => { load() }, []) // eslint-disable-line

  const list = useMemo(() => (rows || []).filter((u) => {
    if (show === 'active' && !u.enabled) return false
    if (show === 'inactive' && u.enabled) return false
    const n = q.trim().toLowerCase()
    return !n || [u.fullName, u.username, u.roleLabel, u.hrCode, u.email].some((s) => s?.toLowerCase().includes(n))
  }), [rows, q, show])

  const setEnabled = async (u, enabled) => {
    setBusy(true)
    try {
      const saved = await api.put(`/api/users/${u.id}/status`, { enabled })
      setRows((rs) => rs.map((r) => (r.id === u.id ? saved : r)))
      toast.success(enabled ? 'User reactivated' : 'User deactivated', `${u.fullName} ${enabled ? 'can sign in again' : 'is signed out and can no longer sign in'}.`)
      setConfirm(null)
    } catch (e) { toast.error('Could not change the account', errorText(e)) } finally { setBusy(false) }
  }
  const doConfirm = async () => {
    const { kind, user: u } = confirm
    if (kind === 'disable') return setEnabled(u, false)
    setBusy(true)
    try {
      if (kind === 'reset') {
        const r = await api.post(`/api/users/${u.id}/reset-password`)
        setSecret({ user: r.user, password: r.temporaryPassword, reset: true })
      } else {
        await api.del(`/api/users/${u.id}`)
        toast.success('User deleted', u.username)
      }
      setConfirm(null); load(); onRolesChanged()
    } catch (e) { toast.error(kind === 'reset' ? 'Could not reset password' : 'Could not delete user', errorText(e)) } finally { setBusy(false) }
  }
  const active = (rows || []).filter((u) => u.enabled).length

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
        <div className="min-w-[16rem] flex-1">
          <h2 className="font-semibold">Users{rows && <span className="ml-2 text-sm font-normal text-slate-500">{active} active · {rows.length - active} deactivated</span>}</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">Permissions come from each user's role (<button className="font-semibold text-indigo-600 hover:underline dark:text-cyan-300" onClick={goRoles}>manage roles</button>).</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input w-full pl-9 sm:w-56" placeholder="Search users…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
          </div>
          <select className="input w-auto" value={show} onChange={(e) => setShow(e.target.value)} aria-label="Show">
            <option value="all">All users</option><option value="active">Active</option><option value="inactive">Deactivated</option>
          </select>
          <button className="btn-primary" onClick={() => setEditing({})}><UserPlus className="h-4 w-4" />Add user</button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="table-stack min-w-full divide-y divide-slate-200 dark:divide-slate-800">
          <thead><tr><th className="th">User</th><th className="th">Role</th><th className="th">Access</th><th className="th">Status</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((u) => {
              const self = u.username === me.username
              return (
                <tr key={u.id} className={`align-top hover:bg-slate-50 dark:hover:bg-slate-800/40 ${!u.enabled ? 'opacity-60' : ''}`}>
                  <td className="td">
                    <p className="font-semibold">{u.fullName}{self && <span className="ml-2 text-xs font-normal text-slate-400">(you)</span>}</p>
                    <p className="font-mono text-xs text-slate-500">{u.username}</p>
                    {(u.hrCode || u.email) && <p className="text-[11px] text-slate-500">{[u.hrCode, u.email].filter(Boolean).join(' · ')}</p>}
                    <p className="text-[11px] text-slate-400">Last sign-in: {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'never'}</p>
                  </td>
                  <td className="td text-sm font-medium">{u.roleLabel}</td>
                  <td className="td min-w-[18rem] max-w-md !whitespace-normal text-xs text-slate-600 dark:text-slate-400"><AccessSummary perms={u.permissions} catalog={catalog} /></td>
                  <td className="td">
                    {!u.enabled ? <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">Deactivated</span>
                      : u.mustChangePassword ? <span className="text-xs font-medium text-amber-700 dark:text-amber-400">Temporary password</span>
                        : <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Active</span>}
                  </td>
                  <td className="td">
                    <div className="flex justify-end gap-1">
                      <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setEditing(u)} title="Edit user" aria-label={`Edit ${u.fullName}`}><Pencil className="h-3.5 w-3.5" /><span className="hidden 2xl:inline">Edit</span></button>
                      {u.enabled
                        ? <button className="btn-ghost px-2.5 py-1.5 text-xs text-amber-700 dark:text-amber-400" disabled={self} title={self ? "You can't deactivate yourself" : 'Block sign-in (can be undone)'} onClick={() => setConfirm({ kind: 'disable', user: u })} aria-label={`Deactivate ${u.fullName}`}><Power className="h-3.5 w-3.5" /><span className="hidden 2xl:inline">Deactivate</span></button>
                        : <button className="btn-ghost px-2.5 py-1.5 text-xs text-emerald-700 dark:text-emerald-400" disabled={busy} onClick={() => setEnabled(u, true)} title="Allow sign-in again" aria-label={`Reactivate ${u.fullName}`}><Power className="h-3.5 w-3.5" /><span className="hidden 2xl:inline">Reactivate</span></button>}
                      <IconButton icon={KeyRound} label="Reset password" onClick={() => setConfirm({ kind: 'reset', user: u })} />
                      <IconButton icon={Trash2} label="Delete user" danger disabled={self} onClick={() => setConfirm({ kind: 'delete', user: u })} />
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!rows && <div className="flex justify-center p-10"><Spinner /></div>}
        {rows && !list.length && <p className="p-8 text-center text-sm text-slate-500">No users match.</p>}
      </div>

      <UserModal user={editing} catalog={catalog} onClose={() => setEditing(null)}
        onSaved={(r, created) => {
          setEditing(null); load(); onRolesChanged()
          if (created) setSecret({ user: r.user, password: r.temporaryPassword })
          else if (r.username === me.username) refreshMe()
        }} />
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} onConfirm={doConfirm} busy={busy}
        danger={confirm?.kind === 'delete'}
        title={{ delete: 'Delete user?', reset: 'Reset password?', disable: 'Deactivate user?' }[confirm?.kind]}
        confirmLabel={{ delete: 'Delete user', reset: 'Reset password', disable: 'Deactivate' }[confirm?.kind]}>
        {confirm?.kind === 'delete' && <><p><b>{confirm.user.fullName}</b> ({confirm.user.username}) is removed and can no longer sign in. Their past actions stay in the audit log.</p>
          <p className="text-xs">To block access but keep the account, use <b>Deactivate</b> instead.</p></>}
        {confirm?.kind === 'reset' && <p>A new temporary password is created for <b>{confirm.user.fullName}</b>. Their current password stops working immediately, and the account is unlocked if wrong passwords had locked it.</p>}
        {confirm?.kind === 'disable' && <p><b>{confirm.user.fullName}</b> is signed out on their next click and can't sign in until reactivated. Nothing else changes.</p>}
      </ConfirmDialog>
      <SecretModal secret={secret} onClose={() => setSecret(null)} />
    </div>
  )
}

function UserModal({ user, catalog, onClose, onSaved }) {
  const toast = useToast()
  const open = !!user
  const editing = !!user?.id
  const [f, setF] = useState({})
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    const fallback = catalog.appRoles.find((r) => r.name === 'Viewer (read-only)') || catalog.appRoles[0]
    setF(editing
      ? { fullName: user.fullName, roleId: user.roleId ?? '', permissions: user.permissions, enabled: user.enabled, hrCode: user.hrCode || '', email: user.email || '' }
      : { username: '', fullName: '', roleId: fallback?.id ?? '', permissions: [], password: '', hrCode: '', email: '' })
    setErrors({})
  }, [open]) // eslint-disable-line
  if (!open || !f.permissions) return null
  const custom = f.roleId === ''
  const role = catalog.appRoles.find((r) => r.id === Number(f.roleId))
  const save = async () => {
    setBusy(true)
    try {
      const roleFields = custom ? { roleId: null, role: 'CUSTOM', permissions: f.permissions } : { roleId: Number(f.roleId) }
      const r = editing
        ? await api.put(`/api/users/${user.id}`, { fullName: f.fullName, enabled: f.enabled, hrCode: f.hrCode, email: f.email, ...roleFields })
        : await api.post('/api/users', { username: f.username, fullName: f.fullName, password: f.password || null, hrCode: f.hrCode, email: f.email, ...roleFields })
      toast.success(editing ? 'User updated' : 'User created', editing ? user.username : f.username.toLowerCase())
      onSaved(r, !editing)
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save user', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={editing ? `Edit ${user.username}` : 'Add user'} width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{editing ? 'Save' : 'Create user'}</button></>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {!editing && (
            <Field label="Username / email" required error={errors.username} hint="Used to sign in">
              <input className={`input ${errors.username ? 'input-error' : ''}`} value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoFocus />
            </Field>
          )}
          <Field label="Full name" required error={errors.fullName}><input className="input" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <Field label="HR code" error={errors.hrCode} hint="Shown on their profile">
            <input className={`input ${errors.hrCode ? 'input-error' : ''}`} maxLength={30} value={f.hrCode} onChange={(e) => setF({ ...f, hrCode: e.target.value })} />
          </Field>
          <Field label="Work email" error={errors.email} hint="Shown on their profile">
            <input type="email" className={`input ${errors.email ? 'input-error' : ''}`} maxLength={200} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="Role" required error={errors.roleId || errors.role}>
            <select className="input" value={f.roleId} onChange={(e) => setF({ ...f, roleId: e.target.value === '' ? '' : Number(e.target.value), permissions: e.target.value === '' ? (role?.permissions || f.permissions) : f.permissions })}>
              {catalog.appRoles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              <option value="">Custom: pick permissions for this user only</option>
            </select>
          </Field>
          {!editing && (
            <Field label="Temporary password" error={errors.password} hint="Leave empty to generate one; they change it at first sign-in.">
              <input className="input" type="text" autoComplete="off" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
            </Field>
          )}
        </div>
        {custom
          ? <PermissionPicker catalog={catalog} value={f.permissions} onChange={(p) => setF({ ...f, permissions: p })} error={errors.permissions} />
          : role && <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300"><b>{role.name}:</b> {summary(role.permissions, catalog)}</p>}
        {editing && <Toggle checked={!!f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label="Account active" description="Deactivated users are signed out immediately and can't sign in." />}
      </div>
    </Modal>
  )
}

// ====================================================================== roles

function RolesPanel({ catalog, onChanged }) {
  const toast = useToast()
  const { refresh: refreshMe } = useAuth()
  const [editing, setEditing] = useState(null)   // role, or {} for a new one
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    setBusy(true)
    try {
      await api.del(`/api/roles/${deleting.id}`)
      toast.success('Role deleted', deleting.name)
      setDeleting(null); onChanged()
    } catch (e) { toast.error('Could not delete role', errorText(e)); setDeleting(null) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">A role decides which sections a user can open, which sensitive fields they see and what they may change. Editing a role updates everyone who has it.</p>
        <button className="btn-primary" onClick={() => setEditing({})}><Plus className="h-4 w-4" />New role</button>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {catalog.appRoles.map((r) => (
          <section key={r.id} className="card flex flex-col p-4">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{r.name}</p>
                {r.description && <p className="text-xs text-slate-500">{r.description}</p>}
              </div>
              {r.builtIn && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500 dark:bg-slate-800">Built-in</span>}
            </div>
            <div className="mt-3 flex-1 text-xs text-slate-600 dark:text-slate-400"><AccessSummary perms={r.permissions} catalog={catalog} /></div>
            <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <span className="flex flex-1 items-center gap-1 text-xs text-slate-500"><UsersIcon className="h-3.5 w-3.5" />{r.users} user{r.users === 1 ? '' : 's'}</span>
              <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setEditing(r)}><Pencil className="h-3.5 w-3.5" />Edit</button>
              {!r.administrator && <IconButton icon={Trash2} label={r.users ? 'Give its users another role first' : 'Delete role'} danger disabled={r.users > 0} onClick={() => setDeleting(r)} />}
            </div>
          </section>
        ))}
      </div>
      <RoleModal role={editing} catalog={catalog} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); refreshMe() }} />
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} busy={busy} title="Delete role?" confirmLabel="Delete role">
        <p>The role <b>{deleting?.name}</b> is removed. No user has it.</p>
      </ConfirmDialog>
    </div>
  )
}

function RoleModal({ role, catalog, onClose, onSaved }) {
  const toast = useToast()
  const open = !!role
  const editing = !!role?.id
  const [f, setF] = useState(null)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    const sees = catalog.permissions.filter((p) => p.kind !== 'CHANGE').map((p) => p.key)
    setF(editing ? { name: role.name, description: role.description || '', permissions: role.permissions }
      : { name: '', description: '', permissions: sees })   // new roles start by seeing everything, changing nothing
    setErrors({})
  }, [open]) // eslint-disable-line
  if (!open || !f) return null
  const save = async () => {
    setBusy(true)
    try {
      const body = { name: f.name, description: f.description || null, permissions: f.permissions }
      if (editing) await api.put(`/api/roles/${role.id}`, body); else await api.post('/api/roles', body)
      toast.success(editing ? 'Role updated' : 'Role created', editing && role.users ? `${f.name}: applied to ${role.users} user${role.users === 1 ? '' : 's'}.` : f.name)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save role', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={editing ? `Edit role: ${role.name}` : 'New role'} width="max-w-3xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{editing ? 'Save role' : 'Create role'}</button></>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Role name" required error={errors.name}><input className="input" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
          <Field label="Description" error={errors.description}><input className="input" maxLength={300} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="e.g. Recruiters: candidates only, no salaries" /></Field>
        </div>
        {role.administrator
          ? <p className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-800/60 dark:text-slate-300"><Lock className="mt-0.5 h-4 w-4 shrink-0" />The Administrator role always has every permission, so there's always someone who can manage the system.</p>
          : <PermissionPicker catalog={catalog} value={f.permissions} onChange={(p) => setF({ ...f, permissions: p })} error={errors.permissions} />}
        {editing && role.users > 0 && !role.administrator && <p className="text-xs text-slate-500">Saving applies these permissions to the {role.users} user{role.users === 1 ? '' : 's'} with this role right away.</p>}
      </div>
    </Modal>
  )
}

/** Permission checkboxes grouped as sections / fields / changes, with select-all per group. */
/** One permission to tick, with what it needs to be of any use. */
function PermissionBox({ p, set, flip, catalog }) {
  const label = (k) => catalog.permissions.find((x) => x.key === k)?.label || k
  const missing = (p.needs || []).filter((k) => !set.has(k))
  return (
    <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-2.5 text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50">
      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-indigo-600" checked={set.has(p.key)} onChange={() => flip(p.key)} />
      <span><span className="block font-semibold">{p.label}</span><span className="block text-xs text-slate-500">{p.description}</span>
        {p.needs?.length > 0 && (set.has(p.key) && missing.length
          ? <span className="mt-1 block text-xs font-medium text-amber-700 dark:text-amber-400">No effect yet: also tick the {missing.map(label).join(' and ')} field</span>
          : <span className="mt-1 block text-xs text-slate-400">Needs the {p.needs.map(label).join(' and ')} field</span>)}
      </span>
    </label>
  )
}

function PermissionPicker({ catalog, value, onChange, error }) {
  const set = new Set(value)
  const flip = (k) => onChange(set.has(k) ? value.filter((p) => p !== k) : [...value, k])
  return (
    <div className="space-y-4">
      {KINDS.map(({ key, title, hint, icon: Icon }) => {
        const items = catalog.permissions.filter((p) => p.kind === key)
        const all = items.every((p) => set.has(p.key))
        const toggleAll = () => onChange(all ? value.filter((k) => !items.some((p) => p.key === k)) : [...new Set([...value, ...items.map((p) => p.key)])])
        return (
          <div key={key}>
            <div className="mb-2 flex items-center gap-2">
              <Icon className="h-4 w-4 text-indigo-500" />
              <p className="text-sm font-semibold">{title}</p>
              <span className="hidden text-xs text-slate-500 sm:inline">{hint}</span>
              <button type="button" className="ml-auto text-xs font-semibold text-indigo-600 hover:underline dark:text-cyan-300" onClick={toggleAll}>{all ? 'Clear all' : 'Select all'}</button>
            </div>
            {key === 'CHANGE' ? [...new Set(items.map((p) => p.area))].map((area) => {
              const sub = items.filter((p) => p.area === area)
              const subAll = sub.every((p) => set.has(p.key))
              return (
                <div key={area || 'other'} className="mb-3">
                  <div className="mb-1.5 flex items-center gap-2 border-b border-slate-100 pb-1 dark:border-slate-800">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{area}</p>
                    <span className="text-xs text-slate-400">{sub.filter((p) => set.has(p.key)).length}/{sub.length}</span>
                    <button type="button" className="ml-auto text-xs font-semibold text-indigo-600 hover:underline dark:text-cyan-300"
                      onClick={() => onChange(subAll ? value.filter((k) => !sub.some((p) => p.key === k)) : [...new Set([...value, ...sub.map((p) => p.key)])])}>
                      {subAll ? 'Clear' : 'Select all'}
                    </button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">{sub.map((p) => <PermissionBox key={p.key} p={p} set={set} flip={flip} catalog={catalog} />)}</div>
                </div>
              )
            }) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {items.map((p) => (
                <label key={p.key} className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-2.5 text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-indigo-600" checked={set.has(p.key)} onChange={() => flip(p.key)} />
                  <span><span className="block font-semibold">{p.label}</span><span className="block text-xs text-slate-500">{p.description}</span>
                    {p.visibleWith?.length > 0 && (() => {
                      const needs = p.visibleWith.map((s) => catalog.permissions.find((x) => x.key === s)?.label || s).join(' or ')
                      return set.has(p.key) && !notificationReaches(p, set)
                        ? <span className="mt-1 block text-xs font-medium text-amber-700 dark:text-amber-400">Not sent: also tick the {needs} section</span>
                        : <span className="mt-1 block text-xs text-slate-400">Needs the {needs} section</span>
                    })()}</span>
                </label>
              ))}
            </div>
            )}
          </div>
        )
      })}
      {set.has('ADMIN') && <p className="text-xs text-amber-700 dark:text-amber-300">Administration gives full access: such users see every section and field whatever else is ticked.</p>}
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  )
}

function SecretModal({ secret, onClose }) {
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  useEffect(() => setCopied(false), [secret])
  if (!secret) return null
  const copy = async () => {
    try { await copyText(secret.password); setCopied(true) } catch (e) { toast.error('Could not copy', e.message) }
  }
  return (
    <Modal open onClose={onClose} title={secret.reset ? 'New temporary password' : 'User created'}
      footer={<button className="btn-primary" onClick={onClose}>Done</button>}>
      <div className="space-y-3 text-sm">
        <p>Give these sign-in details to <b>{secret.user.fullName}</b>. The password is shown <b>only once</b>; they choose their own after signing in.</p>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
          <p className="text-xs text-slate-500">Username</p>
          {/* select-all: one click selects exactly the value, nothing around it */}
          <p className="select-all break-all font-mono font-semibold">{secret.user.username}</p>
          <p className="mt-2 text-xs text-slate-500">Temporary password</p>
          <div className="flex items-center gap-2">
            <p className="select-all break-all font-mono text-base font-semibold tracking-wide">{secret.password}</p>
            <button className="btn-ghost px-2 py-1 text-xs" onClick={copy}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? 'Copied' : 'Copy'}</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
