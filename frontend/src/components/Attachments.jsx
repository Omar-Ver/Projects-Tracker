import { useEffect, useRef, useState } from 'react'
import {
  Paperclip, Mail, FileText, FileType2, Image as ImageIcon, Upload, Download, ExternalLink, Trash2, Pencil, X, Check, Eye, BadgeCheck, CircleCheck, Lock, ShieldCheck, Wand2,
} from 'lucide-react'
import { api, errorText } from '../api'
import { useToast } from '../context'
import { fmtDateTime } from '../format'
import { ConfirmDialog, Modal, Spinner, SectionSkeleton } from './ui'

const ACCEPT = '.eml,.msg,.pdf,.doc,.docx,.png,.jpg,.jpeg,.gif,.webp'
const ACCEPT_PERSONAL = '.pdf,.doc,.docx,.png,.jpg,.jpeg,.gif,.webp,.eml,.msg'
const isEmail = (f) => /\.(eml|msg)$/i.test(f.name)
// a first guess at the kind of personal document, from its file name (you can change it before saving)
const GUESS = [
  [/national|(^|[^a-z])(n?id)([^a-z]|$)|بطاقة|رقم قومي/i, 'National ID'], [/passport|جواز/i, 'Passport'],
  [/military|army|tagneed|تجنيد|عسكري/i, 'Military status'], [/birth|ميلاد/i, 'Birth certificate'],
  [/graduat|degree|diploma|certificate of|تخرج|مؤهل/i, 'Graduation certificate'], [/criminal|feesh|fish|فيش|جنائي/i, 'Criminal record'],
  [/insurance|تأمين/i, 'Social insurance'], [/bank|iban|بنك/i, 'Bank account letter'],
]
export const guessDocType = (name, fallback = 'Other') => (GUESS.find(([re]) => re.test(name)) || [null, fallback])[1]
// the kinds of personal document (the server keeps the same list)
export const DOC_TYPES = ['National ID', 'Passport', 'Military status', 'Birth certificate', 'Graduation certificate', 'Criminal record', 'Social insurance', 'Bank account letter', 'Other']
const MAX = 25 * 1024 * 1024
const KIND = {
  EMAIL: { icon: Mail, tint: 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-300', label: 'E-mail' },
  PDF: { icon: FileText, tint: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300', label: 'PDF' },
  WORD: { icon: FileType2, tint: 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300', label: 'Word' },
  IMAGE: { icon: ImageIcon, tint: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300', label: 'Picture' },
}
const FILTERS = [['ALL', 'All'], ['EMAIL', 'E-mails'], ['PDF', 'PDFs'], ['WORD', 'Word'], ['IMAGE', 'Pictures']]
const iconBtn = 'rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-cyan-300'

// files the resume reader understands (old .doc files can't be read)
const readable = (a) => a.kind === 'PDF' || (a.kind === 'WORD' && /\.docx$/i.test(a.fileName))
const size = (b) => b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${Math.round(b / 1024)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`

/**
 * Files on a person's profile. E-mails can be read here (View) or opened in Outlook; PDFs open in a new tab; Word
 * files open in Word; pictures in a viewer here. One file can be marked as the caliber CV: it is listed first.
 */
/** personal: the person's personal documents (ID, passport...), a separate list only some people may see. */
/** onResumeApply(changes): when given, the caliber CV can be read and its skills / experience applied to the profile. */
export function AttachmentsSection({ emp, canEdit, personal = false, onResumeApply }) {
  const toast = useToast()
  const [list, setList] = useState(null)
  const [filter, setFilter] = useState('ALL')
  const [uploading, setUploading] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [picture, setPicture] = useState(null)     // a picture shown large
  const [email, setEmail] = useState(null)         // an e-mail being read
  const [removing, setRemoving] = useState(null)
  const [editing, setEditing] = useState(null)     // { id, note, docType }
  const [types, setTypes] = useState([])           // personal: the kinds shown (none chosen = all)
  const [sorting, setSorting] = useState(null)     // personal: files waiting for their kind before they are saved
  const [dropped, setDropped] = useState([])       // e-mails dropped: choose what to keep from each
  const [reading, setReading] = useState(null)     // the caliber CV being read as a resume
  const [word, setWord] = useState(null)           // a Word file being read here
  const input = useRef(null)
  const base = `/api/employees/${emp.id}/${personal ? 'documents' : 'attachments'}`
  const fileUrl = (a, download) => `${base}/${a.id}/file${download ? '?download=true' : ''}`

  const load = () => api.get(base).then(setList).catch(() => setList([]))
  useEffect(() => { load() }, [emp.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // e-mails: choose what to keep; personal documents: say what each one is; anything else is attached straight away
  const upload = (files) => {
    const all = [...files].filter((f) => {
      if (f.size > MAX) { toast.error(`${f.name} is too large`, 'Files can be up to 25 MB.'); return false }
      return true
    })
    const mails = all.filter(isEmail), rest = all.filter((f) => !isEmail(f))
    if (mails.length) setDropped((d) => [...d, ...mails])
    if (!rest.length) return
    const fallback = types.length === 1 ? types[0] : 'Other'
    if (personal) setSorting(rest.map((f) => ({ file: f, docType: guessDocType(f.name, fallback) })))
    else save(rest.map((f) => ({ file: f })))
  }
  const save = async (ok) => {
    if (!ok.length) return
    setUploading((n) => n + ok.length)
    const done = []
    for (const { file: f, docType } of ok) {
      const fd = new FormData(); fd.append('file', f); if (personal) fd.append('docType', docType)
      try { await api.form(base, fd); done.push(f.name) } catch (e) { toast.error(`Could not attach ${f.name}`, errorText(e)) } finally { setUploading((n) => n - 1) }
    }
    if (done.length) toast.success(done.length === 1 ? 'File attached' : 'Files attached', done.join(', '))
    load()
  }

  const download = (a, hint) => api.download(fileUrl(a, true)).then(() => hint && toast.info(hint[0], hint[1])).catch((e) => toast.error('Could not download', errorText(e)))
  const inOutlook = (a) => download(a, ['E-mail downloaded', 'Open it from your downloads: it opens in Outlook (or your mail app).'])
  const open = (a) => {
    if (a.kind === 'IMAGE') setPicture(a)
    else if (a.kind === 'PDF') window.open(fileUrl(a), '_blank', 'noopener')
    else if (a.kind === 'EMAIL') setEmail(a)
    else setWord(a)
  }
  const toggleCv = async (a) => {
    try {
      if (a.cv) await api.del(`${base}/${a.id}/cv`); else await api.put(`${base}/${a.id}/cv`)
      toast.success(a.cv ? 'No longer the caliber CV' : 'Marked as the caliber CV', a.fileName)
      load()
      // the resume: read it and offer its skills / experience for the profile
      if (!a.cv && onResumeApply && readable(a)) setReading(a)
    } catch (e) { toast.error('Could not change the CV', errorText(e)) }
  }
  const saveNote = async () => {
    try { await api.put(`${base}/${editing.id}`, { note: editing.note, docType: editing.docType }); setEditing(null); load() } catch (e) { toast.error('Could not save the note', errorText(e)) }
  }
  const remove = async () => {
    try { await api.del(`${base}/${removing.id}`); toast.success('File removed', removing.fileName); setRemoving(null); load() } catch (e) { toast.error('Could not remove', errorText(e)) }
  }

  const shown = (list || []).filter((a) => personal ? !types.length || types.includes(a.docType) : filter === 'ALL' || a.kind === filter)
  const typeCount = (t) => (list || []).filter((a) => a.docType === t).length
  const listedTypes = [...new Set([...DOC_TYPES, ...(list || []).map((a) => a.docType)].filter((t) => t && typeCount(t)))]
  const toggleType = (t) => setTypes((ts) => ts.includes(t) ? ts.filter((x) => x !== t) : [...ts, t])
  // once a file is the caliber CV, the tick shows only on it (untick it to choose another)
  const hasCv = (list || []).some((a) => a.cv)
  const count = (k) => (list || []).filter((a) => a.kind === k).length
  const onDrop = (e) => { e.preventDefault(); setDragging(false); if (canEdit && e.dataTransfer.files?.length) upload(e.dataTransfer.files) }

  return (
    <section className={`card p-5 transition ${dragging ? 'ring-2 ring-indigo-400' : ''}`}
      onDragOver={(e) => { if (canEdit) { e.preventDefault(); setDragging(true) } }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 font-semibold">
          {personal ? <Lock className="h-4 w-4 text-rose-500" /> : <Paperclip className="h-4 w-4 text-indigo-500" />}
          {personal ? 'Personal documents' : 'Files'}{list?.length ? <span className="text-sm font-normal text-slate-400">({list.length})</span> : null}
        </h2>
        {uploading > 0 && <span className="flex items-center gap-1.5 text-xs text-slate-500"><Spinner className="h-3.5 w-3.5" />Uploading {uploading}…</span>}
        {canEdit && <>
          <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => input.current?.click()}><Upload className="h-3.5 w-3.5" />{personal ? 'Attach documents' : 'Attach'}</button>
          <input ref={input} type="file" multiple accept={personal ? ACCEPT_PERSONAL : ACCEPT} className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = '' }} />
        </>}
      </div>
      {personal && <p className="-mt-1 mb-3 flex items-center gap-1.5 text-xs text-slate-500"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />Only people allowed to see personal documents can see this card.</p>}

      {personal && list && list.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5" aria-label="Show documents of these kinds">
          <button onClick={() => setTypes([])} aria-pressed={!types.length}
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${!types.length ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'}`}>All {list.length}</button>
          {listedTypes.map((t) => {
            const on = types.includes(t)
            return (
              <button key={t} onClick={() => toggleType(t)} aria-pressed={on}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${on ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'}`}>
                {on && <Check className="h-3 w-3" />}{t} {typeCount(t)}
              </button>
            )
          })}
          {types.length > 0 && <span className="text-[11px] text-slate-400">Click more kinds to show them together.</span>}
        </div>
      )}

      {!personal && list && list.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5" role="tablist">
          {FILTERS.filter(([k]) => k === 'ALL' || count(k)).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium ${filter === k ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'}`}>
              {label}{k !== 'ALL' && ` ${count(k)}`}
            </button>
          ))}
        </div>
      )}

      {list === null ? <p className="flex items-center gap-2 text-sm text-slate-500"><Spinner className="h-4 w-4" />Loading…</p>
        : list.length === 0 ? (
          <button type="button" disabled={!canEdit} onClick={() => input.current?.click()}
            className="flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500 enabled:hover:border-indigo-300 enabled:hover:bg-indigo-50/40 dark:border-slate-700 dark:enabled:hover:bg-indigo-500/5">
            <Paperclip className="h-5 w-5 text-slate-400" />
            {canEdit ? <><span className="font-medium text-slate-700 dark:text-slate-200">{personal ? 'Drop scans here or click to attach' : 'Drop files here or click to attach'}</span>
              <span className="text-xs">{personal ? 'ID, passport, military status… as PDFs, Word files or pictures, or an e-mail that has them attached. You say what each one is before it is saved.' : 'E-mails (.eml, .msg), PDFs, Word files and pictures'} · up to 25 MB each</span></>
              : personal ? 'No personal documents yet.' : 'No files yet.'}
          </button>
        ) : (
          shown.length === 0 ? <p className="py-4 text-center text-sm text-slate-500">No {types.join(" or ")} documents yet.</p> : <ul className="space-y-1">
            {shown.map((a) => {
              const k = KIND[a.kind] || KIND.PDF
              return (
                <li key={a.id} className={`flex items-start gap-3 rounded-lg px-2 py-2.5 ${a.cv ? 'bg-emerald-50/70 ring-1 ring-emerald-300 dark:bg-emerald-500/10 dark:ring-emerald-500/40' : 'border-b border-slate-100 last:border-0 dark:border-slate-800'}`}>
                  <button type="button" onClick={() => open(a)} title={a.kind === 'EMAIL' ? 'Read the e-mail' : 'Open'}
                    className={`relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg ${a.kind === 'IMAGE' ? 'bg-slate-100 dark:bg-slate-800' : k.tint}`}>
                    {a.kind === 'IMAGE' ? <img src={fileUrl(a)} alt="" loading="lazy" className="h-full w-full object-cover" /> : <k.icon className="h-5 w-5" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <button type="button" onClick={() => open(a)} className="truncate text-left text-sm font-medium hover:text-indigo-600 hover:underline dark:hover:text-cyan-300" title={a.fileName}>{a.fileName}</button>
                      {a.docType && <span className="shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30">{a.docType}</span>}
                      {a.cv && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white"><BadgeCheck className="h-3 w-3" />Caliber CV</span>}
                    </div>
                    <p className="text-xs text-slate-500">{k.label} · {size(a.sizeBytes)} · {fmtDateTime(a.uploadedAt)}{a.uploadedBy ? ` · ${a.uploadedBy}` : ''}</p>
                    {editing?.id === a.id ? (
                      <div className="mt-1 flex items-center gap-1">
                        {personal && <select className="input h-8 w-auto py-0 text-xs" value={editing.docType} onChange={(e) => setEditing({ ...editing, docType: e.target.value })} aria-label="Kind of document">
                          {[...new Set([...DOC_TYPES, editing.docType].filter(Boolean))].map((t) => <option key={t}>{t}</option>)}</select>}
                        <input className="input h-8 py-1 text-xs" autoFocus maxLength={500} value={editing.note} placeholder={personal ? 'e.g. number, expiry date' : 'e.g. Offer letter, signed contract'}
                          onChange={(e) => setEditing({ ...editing, note: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') saveNote(); if (e.key === 'Escape') setEditing(null) }} />
                        <button className="btn-secondary h-8 px-2 py-0" onClick={saveNote} aria-label="Save note"><Check className="h-3.5 w-3.5" /></button>
                        <button className="btn-secondary h-8 px-2 py-0" onClick={() => setEditing(null)} aria-label="Cancel"><X className="h-3.5 w-3.5" /></button>
                      </div>
                    ) : a.note ? <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{a.note}</p> : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {!personal && a.kind !== 'EMAIL' && canEdit && (a.cv || !hasCv) && (
                      <button className={`rounded-md p-1.5 ${a.cv ? 'text-emerald-600 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-500/20' : 'text-slate-400 hover:bg-slate-100 hover:text-emerald-600 dark:hover:bg-slate-800'}`}
                        onClick={() => toggleCv(a)} aria-pressed={a.cv} title={a.cv ? 'The caliber CV: click to unmark' : 'Mark as the caliber CV (only one per person)'} aria-label={`${a.cv ? 'Unmark' : 'Mark'} ${a.fileName} as the caliber CV`}>
                        <CircleCheck className={`h-4 w-4 ${a.cv ? 'fill-emerald-600 text-white dark:fill-emerald-400' : ''}`} />
                      </button>
                    )}
                    {a.cv && onResumeApply && readable(a) && (
                      <button className={iconBtn} onClick={() => setReading(a)} title="Read the CV: take its skills and experience onto the profile (you confirm first)" aria-label={`Read ${a.fileName} as a resume`}><Wand2 className="h-4 w-4" /></button>
                    )}
                    {a.kind === 'EMAIL' ? <>
                      <button className={iconBtn} onClick={() => setEmail(a)} title="View the e-mail here" aria-label={`View ${a.fileName}`}><Eye className="h-4 w-4" /></button>
                      <button className={iconBtn} onClick={() => inOutlook(a)} title="Open in Outlook / your mail app" aria-label={`Open ${a.fileName} in Outlook`}><Mail className="h-4 w-4" /></button>
                    </> : <>
                      {a.kind === 'WORD'
                        ? <button className={iconBtn} onClick={() => setWord(a)} title="View the document here" aria-label={`View ${a.fileName}`}><Eye className="h-4 w-4" /></button>
                        : <button className={iconBtn} onClick={() => open(a)} title={a.kind === 'PDF' ? 'Open in a new tab' : 'View'} aria-label={`Open ${a.fileName}`}><ExternalLink className="h-4 w-4" /></button>}
                      <button className={iconBtn} onClick={() => download(a, a.kind === 'WORD' && ['Word file downloaded', 'Open it from your downloads: it opens in Word.'])} title={a.kind === 'WORD' ? 'Download and open in Word' : 'Download'} aria-label={`Download ${a.fileName}`}><Download className="h-4 w-4" /></button>
                    </>}
                    {canEdit && <button className={iconBtn} onClick={() => setEditing({ id: a.id, note: a.note || '', docType: a.docType })} title={personal ? 'Change the kind or the note' : 'Add or change the note'} aria-label={`Note for ${a.fileName}`}><Pencil className="h-4 w-4" /></button>}
                    {canEdit && <button className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10" onClick={() => setRemoving(a)} title="Remove" aria-label={`Remove ${a.fileName}`}><Trash2 className="h-4 w-4" /></button>}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      {!personal && canEdit && list?.length > 0 && <p className="mt-2 text-[11px] text-slate-400">Drop files on this card to attach more. {hasCv ? <>To choose another caliber CV, untick <CircleCheck className="inline h-3 w-3" /> on the current one.</> : <>Tick <CircleCheck className="inline h-3 w-3" /> to mark the caliber CV.</>} To keep an Outlook e-mail: File › Save As (.msg), or drag it to your desktop first.</p>}

      <Modal open={!!picture} onClose={() => setPicture(null)} title={picture?.fileName} width="max-w-4xl"
        footer={picture && <><button className="btn-secondary" onClick={() => window.open(fileUrl(picture), '_blank', 'noopener')}><ExternalLink className="h-4 w-4" />Open in a new tab</button>
          <button className="btn-primary" onClick={() => download(picture)}><Download className="h-4 w-4" />Download</button></>}>
        {picture && <img src={fileUrl(picture)} alt={picture.fileName} className="mx-auto max-h-[70vh] w-auto rounded-lg" />}
      </Modal>
      {email && <EmailViewer base={base} file={email} onClose={() => setEmail(null)} onOutlook={() => inOutlook(email)} />}
      {word && <WordViewer url={`${base}/${word.id}/word`} file={word} onClose={() => setWord(null)} onDownload={() => download(word, ['Word file downloaded', 'Open it from your downloads: it opens in Word.'])} />}
      {sorting && <SortDocumentsDialog items={sorting} onClose={() => setSorting(null)} onSave={(items) => { setSorting(null); save(items) }} />}
      {dropped[0] && <EmailDropDialog key={`${dropped[0].name}-${dropped.length}`} base={base} file={dropped[0]} personal={personal} fallbackType={types.length === 1 ? types[0] : 'Other'}
        onClose={() => setDropped((d) => d.slice(1))} onSaved={() => { setDropped((d) => d.slice(1)); load() }} />}
      {reading && <ResumeApplyDialog emp={emp} url={`${base}/${reading.id}/resume`} file={reading} onApply={onResumeApply} onClose={() => setReading(null)} />}
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} onConfirm={remove} title={personal ? 'Remove this document?' : 'Remove this file?'} confirmLabel={personal ? 'Remove document' : 'Remove file'}>
        <p><b>{removing?.fileName}</b> is removed from {emp.fullName}'s profile. This can't be undone.</p>
      </ConfirmDialog>
    </section>
  )
}

// What the e-mail's HTML may do inside the frame: show its own text, styles and embedded pictures; no scripts, no
// outside pictures or trackers, links open in a new tab.
const FRAME_HEAD = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; font-src data:">'
  + '<base target="_blank"><style>body{font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f172a;margin:12px;word-wrap:break-word}img{max-width:100%;height:auto}</style>'

/** Reads a saved e-mail in the app: who, when, subject, the message and its own attachments. */
export function EmailViewer({ base, file, onClose, onOutlook }) {
  const toast = useToast()
  const [mail, setMail] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => { api.get(`${base}/${file.id}/email`).then(setMail).catch((e) => setError(errorText(e))) }, [base, file.id])
  const row = (label, value) => value ? <div className="flex gap-3"><dt className="w-14 shrink-0 text-slate-500">{label}</dt><dd className="min-w-0 break-words">{value}</dd></div> : null
  return (
    <Modal open onClose={onClose} title={mail?.subject || file.fileName} width="max-w-4xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Close</button><button className="btn-primary" onClick={onOutlook}><Mail className="h-4 w-4" />Open in Outlook</button></>}>
      {error ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{error}</p>
        : !mail ? <p className="flex items-center gap-2 text-sm text-slate-500"><Spinner className="h-4 w-4" />Opening…</p>
        : (
          <div className="space-y-3">
            <dl className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
              {row('From', mail.from)}{row('To', mail.to)}{row('Cc', mail.cc)}{row('Date', mail.date)}{row('Subject', mail.subject)}
            </dl>
            {mail.attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {mail.attachments.map((p) => (
                  <button key={p.index} className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-slate-200 px-2 py-1 text-xs hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    onClick={() => api.download(`${base}/${file.id}/email/attachments/${p.index}`, undefined, p.name).catch((e) => toast.error('Download failed', errorText(e)))}
                    title="Download">
                    <Paperclip className="h-3 w-3 shrink-0" /><span className="truncate">{p.name}</span><span className="shrink-0 text-slate-400">{size(p.sizeBytes)}</span>
                  </button>
                ))}
              </div>
            )}
            {mail.html
              ? <iframe title="E-mail message" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={FRAME_HEAD + mail.html}
                  className="h-[55vh] w-full rounded-lg border border-slate-200 bg-white dark:border-slate-700" />
              : <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 p-3 font-sans text-sm dark:border-slate-700">{mail.text || '(no message text)'}</pre>}
            {mail.html && <p className="text-[11px] text-slate-400">Pictures from the internet aren't loaded here; open the e-mail in Outlook to see everything.</p>}
          </div>
        )}
    </Modal>
  )
}

const splitSkills = (s) => (s || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)
const sameSkill = (a, b) => a.toLowerCase() === b.toLowerCase()

/**
 * The caliber CV read as a resume: what it found next to what the profile has, each change ticked to apply.
 * Skills found are added to the ones already there (nothing is removed); experience and title replace.
 */
function ResumeApplyDialog({ emp, url, file, onApply, onClose }) {
  const toast = useToast()
  const [r, setR] = useState(null)
  const [error, setError] = useState(null)
  const [pick, setPick] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.get(url).then((x) => {
      setR(x)
      const current = splitSkills(emp.skills)
      const added = (x.skills || []).filter((s) => !current.some((c) => sameSkill(c, s)))
      setPick({
        skills: added.length > 0,
        experienceYears: x.experienceYears != null && x.experienceYears !== emp.experienceYears,
        role: false,   // the title usually comes from the position: off unless chosen
      })
    }).catch((e) => setError(errorText(e)))
  }, [url]) // eslint-disable-line react-hooks/exhaustive-deps

  const current = splitSkills(emp.skills)
  const added = (r?.skills || []).filter((s) => !current.some((c) => sameSkill(c, s)))
  const rows = r ? [
    added.length > 0 && { key: 'skills', label: 'Skills', from: current.length ? current.join(', ') : '—', to: [...current, ...added].join(', '), note: `adds ${added.join(', ')}` },
    r.experienceYears != null && r.experienceYears !== emp.experienceYears && { key: 'experienceYears', label: 'Experience', from: emp.experienceYears != null ? `${emp.experienceYears} years` : '—', to: `${r.experienceYears} years`, note: r.experienceNote },
    r.role && r.role !== emp.role && { key: 'role', label: 'Title / role', from: emp.role || '—', to: r.role },
  ].filter(Boolean) : []
  const chosen = rows.filter((x) => pick[x.key])

  const apply = async () => {
    const changes = {}
    if (pick.skills) changes.skills = [...current, ...added].join(', ')
    if (pick.experienceYears) changes.experienceYears = r.experienceYears
    if (pick.role) changes.role = r.role
    setBusy(true)
    try {
      await onApply(changes)
      toast.success('Profile updated from the CV', chosen.map((x) => x.label).join(', '))
      onClose()
    } catch (e) { toast.error('Could not update the profile', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title="Update the profile from the CV" width="max-w-2xl"
      footer={<>
        <button className="btn-secondary" onClick={onClose}>{rows.length ? 'Not now' : 'Close'}</button>
        {rows.length > 0 && <button className="btn-primary" disabled={!chosen.length || busy} onClick={apply}><Check className="h-4 w-4" />Apply {chosen.length || ''} change{chosen.length === 1 ? '' : 's'}</button>}
      </>}>
      <p className="mb-3 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"><Wand2 className="h-4 w-4 text-indigo-500" />Read from <b className="truncate">{file.fileName}</b></p>
      {error ? <p className="text-sm text-rose-600">{error}</p>
        : !r ? <SectionSkeleton lines={2} />
        : rows.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
            Nothing new: {r.skills?.length || r.experienceYears != null ? 'the profile already has what the CV says.' : 'no skills or years of experience could be found in this CV.'}
          </p>
        ) : (
          <>
            <p className="mb-2 text-sm text-slate-600 dark:text-slate-300">Tick what to apply to {emp.fullName}'s profile. Skills are added to the ones already there; nothing is removed.</p>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {rows.map((x) => (
                <li key={x.key}>
                  <label className="flex cursor-pointer items-start gap-3 p-3">
                    <input type="checkbox" className="mt-1 h-4 w-4 accent-indigo-600" checked={!!pick[x.key]} onChange={(e) => setPick((p) => ({ ...p, [x.key]: e.target.checked }))} />
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="font-semibold">{x.label}</span>
                      <span className="mt-1 grid gap-1 sm:grid-cols-2">
                        <span className="break-words text-slate-500"><span className="block text-[11px] uppercase tracking-wide text-slate-400">Now</span>{x.from}</span>
                        <span className="break-words font-medium text-emerald-700 dark:text-emerald-300"><span className="block text-[11px] uppercase tracking-wide text-slate-400">From the CV</span>{x.to}</span>
                      </span>
                      {x.note && <span className="mt-1 block text-xs text-slate-500">{x.note}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
    </Modal>
  )
}

const WORD_STYLE = '<style>body{font:14px/1.55 Calibri,Segoe UI,Arial,sans-serif;color:#1e293b;margin:24px 32px;background:#fff}'
  + 'h1{font-size:22px;margin:0 0 8px}h2{font-size:17px;margin:18px 0 6px;border-bottom:1px solid #e2e8f0;padding-bottom:3px}h3{font-size:15px;margin:14px 0 4px}'
  + 'p{margin:0 0 6px}p.gap{height:6px}ul,ol{margin:0 0 8px;padding-left:22px}li{margin:2px 0}'
  + 'table{border-collapse:collapse;width:100%;margin:8px 0}td{border:1px solid #cbd5e1;padding:4px 8px;vertical-align:top}td p{margin:0}'
  + 'img{max-width:100%;height:auto}</style>'

/** A Word file read here (converted to simple HTML; the layout may differ a little from Word). */
export function WordViewer({ url, file, onClose, onDownload }) {
  // first the exact look (the server turns the file into a PDF with LibreOffice), else the simple HTML preview
  const [pdf, setPdf] = useState(null)
  const [html, setHtml] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let gone = false, blobUrl = null
    fetch(url.replace(/\/word$/, '/pdf'), { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.blob() : null))
      .catch(() => null)
      .then((b) => {
        if (gone) return
        if (b) { blobUrl = URL.createObjectURL(b); setPdf(blobUrl); return }
        api.get(url).then((r) => !gone && setHtml(r.html)).catch((e) => !gone && setError(errorText(e)))
      })
    return () => { gone = true; if (blobUrl) URL.revokeObjectURL(blobUrl) }
  }, [url])
  return (
    <Modal open onClose={onClose} title={file.fileName} width="max-w-5xl"
      footer={<>
        <span className="mr-auto text-xs text-slate-500">{pdf ? 'Shown as it looks in Word.' : html != null ? 'A simple preview: the layout may differ a little from Word.' : ''}</span>
        {pdf && <button className="btn-secondary" onClick={() => window.open(pdf, '_blank', 'noopener')}><ExternalLink className="h-4 w-4" />Open in a new tab</button>}
        <button className="btn-secondary" onClick={onDownload}><Download className="h-4 w-4" />Download to open in Word</button>
        <button className="btn-primary" onClick={onClose}>Close</button>
      </>}>
      {error ? <p className="text-sm text-rose-600">{error}</p>
        : pdf ? <iframe title="Word document" src={`${pdf}#view=FitH&navpanes=0`} className="h-[75vh] w-full rounded-lg border border-slate-200 bg-white dark:border-slate-700" />
        : html == null ? <div className="flex flex-col items-center gap-2 p-8 text-xs text-slate-500"><Spinner />Preparing the document…</div>
        : <iframe title="Word document" sandbox="" srcDoc={FRAME_HEAD + WORD_STYLE + html} className="h-[70vh] w-full rounded-lg border border-slate-200 bg-white dark:border-slate-700" />}
    </Modal>
  )
}

/** Personal documents: say what each file is (a first guess comes from its name) before it is saved. */
function SortDocumentsDialog({ items, onClose, onSave }) {
  const [rows, setRows] = useState(items)
  const set = (i, docType) => setRows((r) => r.map((x, j) => (j === i ? { ...x, docType } : x)))
  return (
    <Modal open onClose={onClose} title={rows.length === 1 ? 'What is this document?' : `What are these ${rows.length} documents?`} width="max-w-xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={() => onSave(rows)}><Upload className="h-4 w-4" />Attach {rows.length === 1 ? 'it' : `all ${rows.length}`}</button></>}>
      <p className="mb-3 text-sm text-slate-500">Guessed from the file name: check each one and change it if needed.</p>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {rows.map((r, i) => (
          <li key={i} className="flex items-center gap-3 py-2">
            <FileText className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="min-w-0 flex-1 truncate text-sm" title={r.file.name}>{r.file.name}<span className="ml-1 text-xs text-slate-400">({size(r.file.size)})</span></span>
            <select className="input h-8 w-48 py-0 text-xs" value={r.docType} onChange={(e) => set(i, e.target.value)} aria-label={`Kind of document for ${r.file.name}`}>
              {DOC_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </li>
        ))}
      </ul>
    </Modal>
  )
}

/**
 * An e-mail dropped on the card: lists its attachments to keep, each saved as if attached by hand. On the Files card
 * the e-mail itself can be kept too (or only it); personal documents keep attachments only, each with its kind.
 */
function EmailDropDialog({ base, file, personal, fallbackType, onClose, onSaved }) {
  const toast = useToast()
  const [peek, setPeek] = useState(null)
  const [error, setError] = useState(null)
  const [picked, setPicked] = useState({})        // index -> docType ('' on the Files card)
  const [keepMail, setKeepMail] = useState(!personal)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const fd = new FormData(); fd.append('file', file)
    api.form(`${base}/email-preview`, fd).then((p) => {
      setPeek(p)
      const pick = {}
      p.attachments.filter((a) => a.supported).forEach((a) => { pick[a.index] = personal ? guessDocType(a.name, fallbackType) : '' })
      setPicked(pick)
    }).catch((e) => setError(errorText(e)))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = Object.keys(picked).map(Number)
  const toggle = (a) => setPicked((p) => { const n = { ...p }; if (a.index in n) delete n[a.index]; else n[a.index] = personal ? guessDocType(a.name, fallbackType) : ''; return n })
  const nothing = !chosen.length && !keepMail
  const keep = async () => {
    setBusy(true)
    try {
      const kept = []
      if (keepMail) { const fd = new FormData(); fd.append('file', file); await api.form(base, fd); kept.push('the e-mail') }
      if (chosen.length) {
        const fd = new FormData(); fd.append('file', file)
        chosen.forEach((i) => { fd.append('indexes', i); if (personal) fd.append('docTypes', picked[i]) })
        const added = await api.form(`${base}/from-email`, fd)
        kept.push(added.length === 1 ? added[0].fileName : `${added.length} attachments`)
      }
      toast.success('Attached', `Kept ${kept.join(' and ')} from ${file.name}.`)
      onSaved()
    } catch (e) { toast.error('Could not attach', errorText(e)); setBusy(false) }
  }
  const label = !chosen.length ? 'Keep the e-mail' : keepMail ? `Keep the e-mail and ${chosen.length} attachment${chosen.length > 1 ? 's' : ''}` : `Keep ${chosen.length} attachment${chosen.length > 1 ? 's' : ''} only`
  return (
    <Modal open onClose={onClose} title="What do you want to keep from this e-mail?" width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-primary" onClick={keep} disabled={busy || !peek || nothing}>{busy ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}{label}</button></>}>
      <div className="mb-3 flex items-start gap-2 rounded-lg bg-sky-50 p-3 text-sm dark:bg-sky-500/10">
        <Mail className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
        <div className="min-w-0"><p className="truncate font-medium">{peek?.subject || file.name}</p>{peek?.from && <p className="truncate text-xs text-slate-500">From {peek.from}</p>}</div>
      </div>
      {error ? <p className="text-sm text-rose-600">{error}</p>
        : !peek ? <div className="flex justify-center p-6"><Spinner /></div>
        : <>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Its attachments</p>
          {peek.attachments.length === 0 ? <p className="text-sm text-slate-500">This e-mail has no attachments.</p> : (
            <ul className="mb-3 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {peek.attachments.map((a) => (
                <li key={a.index} className={`flex items-center gap-3 px-3 py-2 ${a.supported ? '' : 'opacity-50'}`}>
                  <input type="checkbox" className="h-4 w-4" checked={a.index in picked} disabled={!a.supported} onChange={() => toggle(a)} aria-label={`Keep ${a.name}`} />
                  <span className="min-w-0 flex-1 truncate text-sm" title={a.name}>{a.name}<span className="ml-1 text-xs text-slate-400">({size(a.sizeBytes)}){!a.supported && ' · this kind of file can\'t be kept'}</span></span>
                  {personal && a.index in picked && (
                    <select className="input h-8 w-44 py-0 text-xs" value={picked[a.index]} onChange={(e) => setPicked({ ...picked, [a.index]: e.target.value })} aria-label={`Kind of document for ${a.name}`}>
                      {DOC_TYPES.map((t) => <option key={t}>{t}</option>)}
                    </select>
                  )}
                </li>
              ))}
            </ul>
          )}
          {personal ? <p className="text-xs text-slate-500">Each one is saved as a personal document of the kind chosen, as if you had attached it yourself. The e-mail itself isn't kept here.</p> : (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={keepMail} onChange={(e) => setKeepMail(e.target.checked)} />
              Keep the e-mail too <span className="text-xs text-slate-500">(untick to take the attachments only)</span>
            </label>
          )}
        </>}
    </Modal>
  )
}
