// Users' titles, for people given "Users' titles" who aren't administrators: names, roles and titles, nothing else.
import { useEffect, useMemo, useState } from 'react'
import { Check, Pencil, Search, X } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useToast } from '../context'
import { PageHeader, TableSkeleton } from '../components/ui'

export default function UserTitles() {
  const toast = useToast()
  const { user: me, refresh } = useAuth()
  const [rows, setRows] = useState(null)
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(null)   // { id, title }
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.get('/api/users/titles').then(setRows).catch((e) => { setRows([]); toast.error('Could not load users', errorText(e)) }) }, []) // eslint-disable-line
  const list = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (rows || []).filter((u) => !n || [u.fullName, u.title, u.roleLabel].some((s) => s?.toLowerCase().includes(n)))
  }, [rows, q])
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const saved = await api.put(`/api/users/${edit.id}/title`, { title: edit.title })
      setRows((rs) => rs.map((r) => (r.id === saved.id ? saved : r)))
      setEdit(null)
      toast.success('Title saved', `${saved.fullName}: ${saved.title || 'no title'}`)
      if (saved.id === me.id) refresh()
    } catch (err) { toast.error('Could not save the title', errorText(err)) } finally { setBusy(false) }
  }
  return (
    <div>
      <PageHeader title="User titles" subtitle="What each person is called. A title is separate from their role and gives no access." />
      <div className="card overflow-hidden">
        <div className="border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="relative sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search name, title or role…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
          </div>
        </div>
        {!rows ? <TableSkeleton rows={6} /> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((u) => (
              <li key={u.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 ${u.enabled ? '' : 'opacity-60'}`}>
                <div className="min-w-0 flex-1 basis-48">
                  <p className="truncate text-sm font-semibold">{u.fullName}</p>
                  <p className="truncate text-xs text-slate-500">Role: {u.roleLabel}{!u.enabled && ' · deactivated'}</p>
                </div>
                {edit?.id === u.id ? (
                  <form onSubmit={save} className="flex w-full min-w-0 items-center gap-1.5 sm:w-96">
                    <input className="input py-1.5" maxLength={100} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Escape') setEdit(null) }} placeholder="e.g. Senior Recruiter" aria-label={`Title of ${u.fullName}`} autoFocus />
                    <button className="btn-primary px-2.5" disabled={busy} aria-label="Save the title"><Check className="h-4 w-4" /></button>
                    <button type="button" className="btn-secondary px-2.5" onClick={() => setEdit(null)} aria-label="Cancel"><X className="h-4 w-4" /></button>
                  </form>
                ) : (
                  <button className="group flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50 sm:w-96"
                    onClick={() => setEdit({ id: u.id, title: u.title || '' })} aria-label={`Change the title of ${u.fullName}`}>
                    <span className={`min-w-0 flex-1 truncate ${u.title ? 'font-medium' : 'italic text-slate-400'}`}>{u.title || 'No title yet'}</span>
                    <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  </button>
                )}
              </li>
            ))}
            {!list.length && <li className="p-8 text-center text-sm text-slate-500">No users match.</li>}
          </ul>
        )}
      </div>
    </div>
  )
}
