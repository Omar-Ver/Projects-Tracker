import { useEffect, useState } from 'react'
import { History, Pencil, Plus, StickyNote } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useToast } from '../context'
import { fmtDateTime } from '../format'
import { Modal, SectionSkeleton } from './ui'

const MAX = 2000

/** "editable for 31 more hours" / "for 20 more minutes": how long the author may still change a note. */
function timeLeft(until) {
  const ms = new Date(until).getTime() - Date.now()
  if (ms <= 0) return null
  const h = Math.floor(ms / 3600000)
  if (h >= 1) return `${h} more hour${h === 1 ? '' : 's'}`
  const m = Math.max(1, Math.floor(ms / 60000))
  return `${m} more minute${m === 1 ? '' : 's'}`
}

/** Who wrote it and when, plus "edited" once it was changed. */
function NoteMeta({ n }) {
  return (
    <p className="text-[11px] text-slate-500 dark:text-slate-400">
      <span className="font-semibold text-slate-600 dark:text-slate-300">{n.createdByName || n.createdBy}</span>
      {' · '}{fmtDateTime(n.createdAt)}
      {n.editedAt && <span title={`Changed ${fmtDateTime(n.editedAt)}`}> · edited</span>}
    </p>
  )
}

/** The box to write a note or change one: Ctrl+Enter saves, Esc cancels. */
function NoteEditor({ initial = '', saving, error, onSave, onCancel, saveLabel }) {
  const [text, setText] = useState(initial)
  return (
    <div className="space-y-2">
      <textarea autoFocus rows={4} maxLength={MAX} className="input min-h-[6rem] resize-y" value={text} onChange={(e) => setText(e.target.value)}
        placeholder="Write a note…" aria-label="Note"
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onCancel() } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSave(text) } }} />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-slate-400">{text.length}/{MAX} · Ctrl+Enter saves · editable for 48 hours</span>
        <button type="button" className="btn-secondary ml-auto px-3 py-1.5 text-xs" disabled={saving} onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary px-3 py-1.5 text-xs" disabled={saving || !text.trim()} onClick={() => onSave(text)}>{saving ? 'Saving…' : saveLabel}</button>
      </div>
      {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
    </div>
  )
}

/**
 * The Notes card on a profile: the latest note, "Add note" for people given "Add notes", and every earlier note in a
 * pop-up. Whoever wrote a note may change it for 48 hours; after that it is fixed (a new note can always be added).
 */
export function NotesSection({ emp, onChanged }) {
  const { can } = useAuth()
  const toast = useToast()
  const [list, setList] = useState(null)
  const [mode, setMode] = useState(null)        // null | 'add' | note id being edited
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [allOpen, setAllOpen] = useState(false)
  const mayAdd = can.admin || can.notes

  const load = () => api.get(`/api/employees/${emp.id}/notes`).then(setList).catch(() => setList([]))
  useEffect(() => { load() }, [emp.id])   // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (text) => {
    setSaving(true); setError(null)
    try {
      if (mode === 'add') { await api.post(`/api/employees/${emp.id}/notes`, { text }); toast.success('Note added', emp.fullName) }
      else { await api.put(`/api/employees/${emp.id}/notes/${mode}`, { text }); toast.success('Note changed', emp.fullName) }
      setMode(null); await load(); onChanged?.()
    } catch (e) {
      setError((e.fieldErrors && Object.values(e.fieldErrors)[0]) || errorText(e))
    } finally { setSaving(false) }
  }
  const start = (m) => { setMode(m); setError(null) }

  const latest = list?.[0]
  const earlier = list ? list.length - 1 : 0
  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><StickyNote className="h-4 w-4 text-indigo-500" />Notes
          {list?.length > 0 && <span className="text-xs font-normal text-slate-400">({list.length})</span>}</h2>
        {mayAdd && mode !== 'add' && (
          <button type="button" className="btn-secondary ml-auto px-2.5 py-1.5 text-xs" onClick={() => start('add')}><Plus className="h-3.5 w-3.5" />Add note</button>
        )}
      </div>

      {mode === 'add' && <NoteEditor saving={saving} error={error} onSave={save} onCancel={() => setMode(null)} saveLabel="Add note" />}

      {!list ? <SectionSkeleton lines={2} />
        : !latest ? (mode !== 'add' && <p className="text-sm text-slate-500">No notes yet.</p>)
        : mode === latest.id ? <NoteEditor initial={latest.text} saving={saving} error={error} onSave={save} onCancel={() => setMode(null)} saveLabel="Save" />
        : (
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-white/[.03]">
            <div className="mb-1.5 flex flex-wrap items-start justify-between gap-2">
              <NoteMeta n={latest} />
              {latest.canEdit && (
                <button type="button" className="btn-ghost -my-1 px-2 py-1 text-xs" onClick={() => start(latest.id)}
                  title={`You can change it for ${timeLeft(latest.editableUntil) || 'a little longer'}`}><Pencil className="h-3.5 w-3.5" />Edit</button>
              )}
            </div>
            <p className="whitespace-pre-line text-sm text-slate-700 [overflow-wrap:anywhere] dark:text-slate-300">{latest.text}</p>
            {latest.canEdit && timeLeft(latest.editableUntil) && (
              <p className="mt-1.5 text-[11px] text-slate-400">You can change it for {timeLeft(latest.editableUntil)}.</p>
            )}
          </div>
        )}

      {earlier > 0 && (
        <button type="button" className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline dark:text-cyan-400" onClick={() => setAllOpen(true)}>
          <History className="h-3.5 w-3.5" />View all notes ({list.length})
        </button>
      )}

      <Modal open={allOpen} onClose={() => setAllOpen(false)} title={`Notes on ${emp.fullName}`} width="max-w-2xl" animateExit
        footer={<button className="btn-primary" onClick={() => setAllOpen(false)}>Close</button>}>
        <ol className="space-y-3">
          {(list || []).map((n, i) => (
            <li key={n.id} className="rounded-lg border border-slate-200 p-3 dark:border-white/10">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <NoteMeta n={n} />
                {i === 0 && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-cyan-400/10 dark:text-cyan-300">Latest</span>}
              </div>
              <p className="whitespace-pre-line text-sm text-slate-700 [overflow-wrap:anywhere] dark:text-slate-300">{n.text}</p>
            </li>
          ))}
        </ol>
      </Modal>
    </section>
  )
}
