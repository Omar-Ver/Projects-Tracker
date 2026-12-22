// The picture and LinkedIn profile at the top of an employee's page. Without a picture their initials show, as before.
import { useState } from 'react'
import { Camera, Linkedin, Pencil, Search } from 'lucide-react'
import { api, errorText } from '../../api'
import { useToast } from '../../context'
import { Field, Modal, Spinner } from '../../components/ui'
import { UpdatedTag } from '../../components/FieldUpdates'
import TakePicture, { PictureBox, linkedinUrl, openLinkedin, useBlobUrl } from '../../components/TakePicture'

export const employeePicture = (emp) => (emp.pictureAt ? `/api/employees/${emp.id}/picture?v=${Date.parse(emp.pictureAt)}` : null)

async function sendPicture(id, blob) {
  const fd = new FormData()
  fd.append('file', blob, 'picture.jpg')
  await api.form(`/api/employees/${id}/picture`, fd)
}

export function EmployeePicture({ emp, canEdit, onChanged }) {
  const [open, setOpen] = useState(false)
  const src = employeePicture(emp)
  const face = src ? <img src={src} alt={`${emp.fullName}`} className="h-full w-full object-cover" /> : emp.fullName.split(' ').map((p) => p[0]).slice(0, 2).join('')
  const box = 'relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-indigo-600 text-lg font-bold text-white'
  if (!canEdit) return <div className={box}>{face}</div>
  return (
    <>
      <button type="button" className={`${box} group`} onClick={() => setOpen(true)} aria-label={src ? 'Change the picture' : 'Add a picture'} title={src ? 'Change the picture' : 'Add a picture'}>
        {face}
        <span className="absolute inset-0 grid place-items-center bg-slate-950/55 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100"><Camera className="h-5 w-5" /></span>
      </button>
      {open && <PictureDialog emp={emp} src={src} onClose={() => setOpen(false)} onChanged={onChanged} />}
    </>
  )
}

function PictureDialog({ emp, src, onClose, onChanged }) {
  const toast = useToast()
  const [next, setNext] = useState(undefined)   // undefined: as it is; null: the default; a blob: a new one
  const [busy, setBusy] = useState(false)
  const url = useBlobUrl(next || null)
  const save = async () => {
    setBusy(true)
    try {
      if (next) await sendPicture(emp.id, next); else await api.del(`/api/employees/${emp.id}/picture`)
      toast.success(next ? 'Picture saved' : 'Picture removed', emp.fullName)
      onChanged(); onClose()
    } catch (e) { toast.error('Could not save the picture', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`${emp.fullName}'s picture`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || next === undefined} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <PictureBox src={next === undefined ? src : url} onPick={setNext} onClear={() => setNext(src ? null : undefined)} />
    </Modal>
  )
}

/** In the contact details: the icon opens their profile; the address itself isn't shown. */
export function LinkedinLine({ emp, canEdit, updated, onChanged }) {
  const toast = useToast()
  const [editing, setEditing] = useState(false), [taking, setTaking] = useState(null)
  const save = async (blob) => {
    try { await sendPicture(emp.id, blob); toast.success('Picture saved', emp.fullName); setTaking(null); onChanged() } catch (e) { toast.error('Could not save the picture', errorText(e)) }
  }
  if (!emp.linkedin && !canEdit) return null
  return (
    <div className="min-w-0"><p className="label flex flex-wrap items-center gap-x-2 gap-y-1">LinkedIn{updated && <UpdatedTag u={updated} className="ml-auto" />}</p>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      {emp.linkedin
        ? <a href={emp.linkedin} target="_blank" rel="noopener noreferrer" title="Open their LinkedIn profile" aria-label="Open their LinkedIn profile" className="grid h-9 w-9 place-items-center rounded-lg bg-sky-50 text-sky-700 transition hover:bg-sky-100 dark:bg-sky-400/10 dark:text-sky-300 dark:hover:bg-sky-400/20"><Linkedin className="h-5 w-5" /></a>
        : <button type="button" className="inline-flex items-center gap-1.5 text-slate-500 hover:text-sky-700 dark:hover:text-sky-300" onClick={() => setEditing(true)}><Linkedin className="h-4 w-4" />Add their LinkedIn profile</button>}
      {emp.linkedin && canEdit && <>
        <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-sky-700 dark:hover:text-sky-300" onClick={() => setTaking({ opened: openLinkedin(emp.linkedin) })}><Camera className="h-3.5 w-3.5" />Take the picture</button>
        <button type="button" className="text-slate-400 hover:text-sky-700 dark:hover:text-sky-300" onClick={() => setEditing(true)} aria-label="Change the LinkedIn profile" title="Change"><Pencil className="h-3.5 w-3.5" /></button></>}
      {editing && <LinkedinDialog emp={emp} onClose={() => setEditing(false)} onChanged={onChanged} />}
      {taking && <TakePicture name={emp.fullName} linkedin={emp.linkedin} opened={taking.opened} onClose={() => setTaking(null)} onSave={save} />}
    </div></div>
  )
}

function LinkedinDialog({ emp, onClose, onChanged }) {
  const toast = useToast()
  const [v, setV] = useState(emp.linkedin || ''), [error, setError] = useState(''), [hint, setHint] = useState(''), [busy, setBusy] = useState(false), [looking, setLooking] = useState(false)
  // their CV may already say it: shown for checking, never saved by itself
  const look = async () => {
    setLooking(true); setError('')
    try {
      const { linkedin } = await api.get(`/api/employees/${emp.id}/linkedin-in-cv`)
      if (linkedin) { setV(linkedin); setHint('Found in their CV. Check that it is theirs, then save.') } else setHint('No LinkedIn profile in their caliber CV, or no CV on their profile.')
    } catch (e) { setError(errorText(e)) } finally { setLooking(false) }
  }
  const save = async () => {
    if (v.trim() && !linkedinUrl(v)) { setError('Enter a profile address, like linkedin.com/in/their-name.'); return }
    setBusy(true)
    try { await api.put(`/api/employees/${emp.id}/linkedin`, { linkedin: v.trim() || null }); toast.success(v.trim() ? 'LinkedIn profile saved' : 'LinkedIn profile removed', emp.fullName); onChanged(); onClose() } catch (e) { setError(Object.values(e.fieldErrors || {})[0] || e.message) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`${emp.fullName}'s LinkedIn profile`}
      footer={<><button className="btn-secondary mr-auto" onClick={look} disabled={looking}>{looking ? <Spinner className="h-4 w-4" /> : <Search className="h-4 w-4" />}Find in the CV</button><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <Field label="Profile address" error={error} hint={hint || 'Leave it empty to remove it.'}><input className="input" value={v} onChange={(e) => { setV(e.target.value); setError('') }} placeholder="linkedin.com/in/their-name" autoFocus /></Field>
    </Modal>
  )
}
