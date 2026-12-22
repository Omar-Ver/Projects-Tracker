import { useEffect, useRef, useState } from 'react'
import { Bookmark, BookmarkPlus, ChevronDown, Trash2, Users, Lock } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useToast } from '../context'
import { Field, Modal } from './ui'

/**
 * Saved filters for one screen, personal or shared with everyone: pick one to apply it, save the current filters under a name
 * (re-using a name replaces it), or delete one. Stored per user on the server.
 */
export default function SavedFilters({ scope, current, active, onApply }) {
  const toast = useToast()
  const { can } = useAuth()
  const [shared, setShared] = useState(false)
  const [list, setList] = useState([])
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [applied, setApplied] = useState(null)
  const ref = useRef(null)
  const pending = useRef(null) // name of a filter just applied, recorded once the new filters arrive

  const load = () => api.get(`/api/saved-filters?scope=${scope}`).then(setList).catch(() => setList([]))
  useEffect(() => { load() }, [scope]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  // show the applied filter's name until the filters are changed by hand
  useEffect(() => {
    const json = JSON.stringify(current)
    if (pending.current) { setApplied({ name: pending.current, filters: json }); pending.current = null }
    else if (applied && json !== applied.filters) setApplied(null)
  }, [current]) // eslint-disable-line react-hooks/exhaustive-deps

  const apply = (f) => {
    try {
      pending.current = f.name
      onApply(JSON.parse(f.filters))
    } catch { toast.error('Could not apply filter', 'This saved filter is damaged; delete it and save it again.') }
    setOpen(false)
  }
  const save = async () => {
    try {
      const f = await api.post(`/api/saved-filters?scope=${scope}`, { name, filters: JSON.stringify(current), shared })
      toast.success('Filter saved', f.shared ? `“${f.name}” is shared with everyone.` : `“${f.name}” is in your saved filters.`)
      setSaving(false)
      setApplied({ name: f.name, filters: JSON.stringify(current) })
      load()
    } catch (e) { toast.error('Could not save filter', errorText(e)) }
  }
  const share = async (f, ev) => {
    ev.stopPropagation()
    try { await api.put(`/api/saved-filters/${f.id}/shared`, { shared: !f.shared }); load() } catch (e) { toast.error('Could not change sharing', errorText(e)) }
  }
  const remove = async (f, ev) => {
    ev.stopPropagation()
    if (!window.confirm(`Delete the saved filter “${f.name}”?`)) return
    try { await api.del(`/api/saved-filters/${f.id}`); if (applied?.name === f.name) setApplied(null); load() }
    catch (e) { toast.error('Could not delete filter', errorText(e)) }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div ref={ref} className="relative">
        <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <Bookmark className="h-3.5 w-3.5" />{applied ? applied.name : 'Saved filters'}{list.length > 0 && !applied && <span className="text-slate-400">({list.length})</span>}
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
        </button>
        {open && (
          <div className="card absolute left-0 z-[25] mt-1 w-72 overflow-hidden p-1 shadow-lg">
            {list.length === 0
              ? <p className="px-3 py-3 text-xs text-slate-500">No saved filters yet. Set some filters, then click “Save filter”.</p>
              : list.map((f) => (
                <div key={f.id} role="button" tabIndex={0} onClick={() => apply(f)} onKeyDown={(e) => e.key === 'Enter' && apply(f)}
                  className="group flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
                  <Bookmark className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                  <span className="min-w-0 flex-1"><span className="block truncate">{f.name}</span>{!f.mine && <span className="block truncate text-[11px] text-slate-500">Shared by {f.owner}</span>}</span>
                  {f.mine && (
                    <button type="button" onClick={(e) => share(f, e)} className={`rounded p-1 ${f.shared ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 opacity-0 group-hover:opacity-100'} hover:text-indigo-600`}
                      title={f.shared ? 'Shared with everyone: click to make it personal' : 'Personal: click to share with everyone'} aria-label={f.shared ? `Make ${f.name} personal` : `Share ${f.name}`}>
                      {f.shared ? <Users className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                    </button>
                  )}
                  {(f.mine || can.admin) && <button type="button" onClick={(e) => remove(f, e)} className="rounded p-1 text-slate-400 opacity-0 hover:text-rose-600 group-hover:opacity-100" title="Delete" aria-label={`Delete ${f.name}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>}
                </div>
              ))}
          </div>
        )}
      </div>
      <button type="button" className="btn-ghost px-2.5 py-1.5 text-xs" disabled={!active} onClick={() => { setName(applied?.name || ''); setShared(false); setSaving(true) }}
        title={active ? 'Save the current filters to reuse them later' : 'Set some filters first'}>
        <BookmarkPlus className="h-3.5 w-3.5" />Save filter
      </button>

      <Modal open={saving} onClose={() => setSaving(false)} title="Save filter"
        footer={<><button className="btn-secondary" onClick={() => setSaving(false)}>Cancel</button><button className="btn-primary" disabled={!name.trim()} onClick={save}>Save</button></>}>
        <Field label="Name" hint="Saving under an existing name of yours replaces it.">
          <input autoFocus className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && name.trim() && save()} placeholder="e.g. Cash POs – resigning" />
        </Field>
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={shared} onChange={(e) => setShared(e.target.checked)} />
          Share with everyone (otherwise only you see it)
        </label>
      </Modal>
    </div>
  )
}
