import { useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Copy, GripVertical, ImagePlus, Mail, PenLine, Plus, Star, Trash2 } from 'lucide-react'
import { useAuth, useToast } from '../context'
import { fmtDate, money } from '../format'
import { Modal } from './ui'

const DEFAULT_TO = 'Talent.Acquisition@advansys-esc.com'
const OLD_TO_KEY = 'poms.replacementEmail.to'
// per-user settings kept in this browser: default To / Cc, the signature, and the order of the details
const prefsKey = (user) => `poms.replacementEmail.prefs.${user?.username || user?.email || 'me'}`
export function readPrefs(user) {
  try { return JSON.parse(localStorage.getItem(prefsKey(user)) || 'null') || {} } catch { return {} }
}
function savePrefs(user, patch) {
  const next = { ...readPrefs(user), ...patch }
  try { localStorage.setItem(prefsKey(user), JSON.stringify(next)) } catch { /* not remembered (too big?) */ }
  return next
}

export const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
/** Keeps the formatting of a pasted signature but drops anything that could run (scripts, event handlers, js: links). */
export function cleanHtml(html) {
  if (!html) return ''
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html')
  doc.querySelectorAll('script,style,iframe,object,embed,link,meta,form,input,button,title').forEach((n) => n.remove())
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT)
  const comments = []; while (walker.nextNode()) comments.push(walker.currentNode)
  comments.forEach((c) => c.remove())
  doc.querySelectorAll('*').forEach((n) => {
    for (const a of [...n.attributes]) {
      if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*(javascript|vbscript|data:text)/i.test(a.value))) n.removeAttribute(a.name)
    }
  })
  return doc.body.firstChild.innerHTML.trim()
}
export const isBlank = (html) => !html || !html.replace(/<(?!img)[^>]*>|&nbsp;|\s/gi, '')

/*
 * Outlook-friendly HTML. Outlook (Word inside) ignores margins on tables, and when a style repeats a property it may
 * keep the first one, so: every style is written once per element, paragraphs have no margins, and blank lines are
 * empty paragraphs, the same as typing Enter in Outlook.
 */
export const FAMILY = 'font-family:Calibri,Arial,sans-serif;font-size:11pt'
const P = `margin-top:0;margin-bottom:0;${FAMILY};color:#1f2937`
const BORDER = 'border:1px solid #bfbfbf;padding:5pt 8pt'
export const para = (html) => `<p style="${P}">${html}</p>`
export const BLANK = `<p style="margin-top:0;margin-bottom:0;${FAMILY}">&nbsp;</p>`
/**
 * The e-mail body. ending: 'none' (Outlook adds your signature after it), 'name' ("Best regards," and your name) or
 * 'signature' (the signature saved here, used as it is, so it carries your own sign-off).
 */
function emailBody({ intro, lines, note, ending, name, signature }) {
  const rows = lines.map(([k, v]) => `<tr><td style="${BORDER};background:#f2f6fa;${FAMILY};font-weight:bold;color:#1f2937;white-space:nowrap">${esc(k)}</td>`
    + `<td style="${BORDER};${FAMILY};color:#1f2937">${esc(v)}</td></tr>`).join('')
  const table = !rows ? '' : '<table cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse">'
    + `<tr><td colspan="2" bgcolor="#1F4E79" style="border:1px solid #1F4E79;padding:5pt 8pt;background:#1F4E79;${FAMILY}">`
    + '<b><span style="color:#ffffff">Position details</span></b></td></tr>' + rows + '</table>'
  return [
    para('Dear Talent Acquisition Team,'), BLANK,
    para(esc(intro)), BLANK,
    ...(table ? [table, BLANK] : []),
    ...(note ? [para(esc(note).replace(/\n/g, '<br>')), BLANK] : []),
    para('Looking forward to your support.'),
    ...(ending === 'signature' && signature ? [BLANK, `<div style="${FAMILY};color:#1f2937">${signature}</div>`]
      : ending === 'name' ? [BLANK, para('Best regards,'), para(esc(name || ''))] : [BLANK]),
  ].join('')
}

/**
 * An Outlook draft (X-Unsent: opens as a new e-mail ready to send). Pictures (the signature logo) go inside the file
 * as attachments the e-mail points to, which is how Outlook itself sends them; it doesn't show pictures written inline.
 */
export function emlDraft({ to, cc, subject, html }) {
  const b64 = (t) => { let bin = ''; new TextEncoder().encode(t).forEach((b) => { bin += String.fromCharCode(b) }); return btoa(bin) }
  const wrap = (s) => (s.match(/.{1,76}/g) || []).join('\r\n')
  const pics = []
  const body = html.replace(/(<img\b[^>]*?\bsrc=")data:(image\/[a-z0-9.+-]+);base64,([^"]+)"/gi, (m, pre, type, data) => {
    const n = String(pics.length + 1).padStart(3, '0')
    const pic = { cid: `image${n}@poms`, type, name: `image${n}.${type.split('/')[1].replace('jpeg', 'jpg').replace(/\+.*/, '')}`, data: data.replace(/\s+/g, '') }
    pics.push(pic)
    return `${pre}cid:${pic.cid}"`
  })
  const page = `<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body>${body}</body></html>`
  const head = [`To: ${to}`, ...(cc ? [`Cc: ${cc}`] : []), `Subject: =?UTF-8?B?${b64(subject)}?=`, 'X-Unsent: 1', 'MIME-Version: 1.0']
  const htmlPart = ['Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64(page))]
  if (!pics.length) return [...head, ...htmlPart].join('\r\n')
  const B = `----=_poms_${Math.random().toString(36).slice(2)}`
  return [
    ...head, `Content-Type: multipart/related; type="text/html"; boundary="${B}"`, '',
    `--${B}`, ...htmlPart,
    ...pics.flatMap((p) => [`--${B}`, `Content-Type: ${p.type}; name="${p.name}"`, 'Content-Transfer-Encoding: base64',
      `Content-ID: <${p.cid}>`, `Content-Disposition: inline; filename="${p.name}"`, '', wrap(p.data)]),
    `--${B}--`, '',
  ].join('\r\n')
}

/**
 * Puts exactly this HTML on the clipboard (not the browser's re-written copy of it), so Outlook gets the styles as
 * written. Works on plain http too, where the newer clipboard API is blocked.
 */
export function copyHtml(html, text) {
  let done = false
  const onCopy = (e) => { e.clipboardData.setData('text/html', html); e.clipboardData.setData('text/plain', text); e.preventDefault(); done = true }
  document.addEventListener('copy', onCopy)
  try { document.execCommand('copy') } catch { done = false } finally { document.removeEventListener('copy', onCopy) }
  if (done) return Promise.resolve(true)
  if (navigator.clipboard?.write && window.ClipboardItem) {
    return navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]).then(() => true, () => false)
  }
  return Promise.resolve(false)
}

/** A picture as a data URL, made smaller when it's large (a signature logo doesn't need more than ~480 px). */
async function pictureUrl(file) {
  const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file) })
  if (url.length < 300000) return url
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
  const scale = Math.min(1, 480 / img.naturalWidth)
  const c = document.createElement('canvas')
  c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale)
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/png')
}
const PIC_MARK = '<span data-pic="1" style="color:#94a3b8">[picture]</span>'

/**
 * Asks the Talent Acquisition team for a replacement when someone resigns. "Open in Outlook" gives a ready Outlook
 * e-mail (details table and your saved signature); each detail can be ticked in or out, edited, reordered, and added.
 */
export function ReplacementEmailDialog({ emp, onClose }) {
  const { user, can } = useAuth()
  const toast = useToast()
  const cur = emp.currentAssignment
  const title = [emp.seniority, emp.role].filter(Boolean).join(' ')
  const client = cur?.clientName || cur?.projectName || ''
  const [prefs, setPrefs] = useState(() => readPrefs(user))
  const defaultTo = prefs.to ?? localStorage.getItem(OLD_TO_KEY) ?? DEFAULT_TO
  const defaultCc = prefs.cc ?? ''

  const [to, setTo] = useState(defaultTo)
  const [cc, setCc] = useState(defaultCc)
  const [subject, setSubject] = useState(['Replacement', client, emp.fullName, title, emp.employeeId].filter(Boolean).join(' - '))
  // [label, value, ticked]: the usual four ticked; the rest offered. The order you used last time is kept.
  const [rows, setRows] = useState(() => {
    const list = [
      ['Title', title, true],
      ['Project', cur?.projectName || '', true],
      ['Team', emp.team || '', true],
      ['Position budget', can.see?.budget && emp.positionBudget != null ? money(emp.positionBudget, cur?.currency) : '', true],
      ['Client', cur?.clientName || '', false],
      ['PO number', cur ? `${cur.poNumber}${cur.lineNumber ? ` / line ${cur.lineNumber}` : ''}` : '', false],
      ['Last working day', emp.lastWorkingDay ? fmtDate(emp.lastWorkingDay) : '', false],
      ['Notice period', emp.noticePeriod || '', false],
      ['Experience', emp.experienceYears != null ? `${emp.experienceYears} years` : '', false],
      ['Skills', emp.skills || '', false],
    ].map(([label, value, on]) => ({ label, value, on: on && !!value }))
    const order = Array.isArray(prefs.order) ? prefs.order : null
    if (!order) return list
    const rank = (r) => { const i = order.indexOf(r.label); return i < 0 ? 999 : i }
    return list.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map(({ r }) => r)
  })
  const [note, setNote] = useState('')
  const [editSig, setEditSig] = useState(false)
  const [sigWarn, setSigWarn] = useState('')
  const sigRef = useRef(null)
  const picInput = useRef(null)
  const signature = prefs.signature && !isBlank(prefs.signature) ? cleanHtml(prefs.signature) : ''
  const [drag, setDrag] = useState(null)

  const set = (i, patch) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  const move = (from, toIndex) => setRows((r) => {
    if (toIndex < 0 || toIndex >= r.length || from === toIndex) return r
    const next = [...r]; const [x] = next.splice(from, 1); next.splice(toIndex, 0, x); return next
  })
  const lines = rows.filter((r) => r.on && r.label.trim() && r.value.trim()).map((r) => [r.label.trim(), r.value.trim()])
  const intro = `Kindly arrange a replacement for ${emp.fullName} (${emp.employeeId})${emp.lastWorkingDay ? `, whose last working day is ${fmtDate(emp.lastWorkingDay)}` : ''}.`
  const name = user?.fullName || ''
  const key = JSON.stringify([intro, lines, note])
  // the ready e-mail (Open in Outlook): signed with the signature saved here, or "Best regards" and your name
  const draftBody = useMemo(() => emailBody({ intro, lines, note: note.trim(), ending: signature ? 'signature' : 'name', name, signature }), [key, signature, name]) // eslint-disable-line react-hooks/exhaustive-deps
  // what's copied: the message only, so pasting into an Outlook e-mail keeps Outlook's own signature below it
  const pasteBody = useMemo(() => emailBody({ intro, lines, note: note.trim(), ending: 'none' }), [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const text = ['Dear Talent Acquisition Team,', '', intro, '', 'Position details:', ...lines.map(([k, v]) => `- ${k}: ${v}`),
    ...(note.trim() ? ['', note.trim()] : []), '', 'Looking forward to your support.', ''].join('\n')
  const ok = to.trim() && subject.trim()
  const rememberOrder = () => setPrefs(savePrefs(user, { order: rows.map((r) => r.label.trim()).filter(Boolean) }))

  // Main way: a ready Outlook e-mail (an Outlook draft file): To, Cc, subject, the text and table, and your signature
  const openOutlook = () => {
    rememberOrder()
    const blob = new Blob([emlDraft({ to: to.trim(), cc: cc.trim(), subject, html: draftBody })], { type: 'message/rfc822' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${subject.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 120)}.eml`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    toast.info('Open the downloaded e-mail', 'Click it in the browser\'s downloads: it opens in Outlook as a new e-mail, ready to send. Tip: choose "Always open files of this type" once and it opens by itself next time.', 12000)
  }
  // The other way: an empty Outlook e-mail (To, Cc, subject; Outlook adds its signature) with the text to paste
  const openEmpty = async () => {
    const copied = await copyHtml(pasteBody, text)
    rememberOrder()
    const q = [`subject=${encodeURIComponent(subject)}`, cc.trim() && `cc=${encodeURIComponent(cc.trim())}`].filter(Boolean).join('&')
    window.location.href = `mailto:${encodeURIComponent(to.trim()).replace(/%40/g, '@').replace(/%3B/gi, ';').replace(/%2C/gi, ',')}?${q}`
    if (copied) toast.info('Paste the text in Outlook', 'Click at the top of the new e-mail and press Ctrl+V.', 10000)
  }
  const copy = async () => {
    if (await copyHtml(pasteBody, text)) toast.success('Copied with the table', 'Paste it into the e-mail in Outlook (Ctrl+V), above your signature.')
    else toast.error('Could not copy', 'Your browser blocked copying.')
  }
  const saveDefault = (field, value) => {
    setPrefs(savePrefs(user, { [field]: value.trim() }))
    toast.success(field === 'to' ? 'Default To saved' : 'Default Cc saved', value.trim() ? 'It will be filled in for you next time.' : 'Cleared.')
  }

  // ----- signature: pasted from Outlook (pictures it can't hand over are marked, to add with "Add picture")
  const insertHtml = (html) => {
    const box = sigRef.current
    if (!box) return
    box.focus()
    const sel = window.getSelection()
    if (!sel.rangeCount || !box.contains(sel.anchorNode)) { const r = document.createRange(); r.selectNodeContents(box); r.collapse(false); sel.removeAllRanges(); sel.addRange(r) }
    document.execCommand('insertHTML', false, html)
  }
  const onSigPaste = async (e) => {
    const cd = e.clipboardData
    const html = cd.getData('text/html')
    const files = [...cd.items].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).filter(Boolean)
    if (!html && !files.length) return // plain text: let it paste normally
    e.preventDefault()
    const urls = await Promise.all(files.map((f) => pictureUrl(f).catch(() => null))).then((u) => u.filter(Boolean))
    let out = ''
    let missing = 0
    if (html) {
      const doc = new DOMParser().parseFromString(html, 'text/html')
      let k = 0
      doc.querySelectorAll('img').forEach((img) => {
        const src = img.getAttribute('src') || ''
        if (/^(https?:|data:image\/)/i.test(src)) return
        if (k < urls.length) { img.setAttribute('src', urls[k++]); return }
        missing++
        const mark = doc.createElement('span'); mark.setAttribute('data-pic', '1'); mark.setAttribute('style', 'color:#94a3b8'); mark.textContent = '[picture]'
        img.replaceWith(mark)
      })
      out = cleanHtml(doc.body.innerHTML)
    } else {
      out = urls.map((u) => `<img src="${u}" alt="">`).join('')
    }
    insertHtml(out)
    setSigWarn(missing ? `${missing === 1 ? 'A picture (your logo?)' : `${missing} pictures`} didn't come across from Outlook: it's marked [picture]. Save the logo as an image and use "Add picture" to put it there.` : '')
  }
  const addPicture = async (file) => {
    if (!file) return
    if (!file.type.startsWith('image/')) { toast.error('Not a picture', 'Choose a PNG, JPG or GIF.'); return }
    const url = await pictureUrl(file).catch(() => null)
    if (!url) { toast.error('Could not read the picture'); return }
    const mark = sigRef.current?.querySelector('[data-pic]')
    if (mark) {
      const img = document.createElement('img'); img.src = url; img.alt = ''
      mark.replaceWith(img)
    } else insertHtml(`<img src="${url}" alt="">`)
    if (!sigRef.current?.querySelector('[data-pic]')) setSigWarn('')
  }
  const saveSignature = () => {
    const box = sigRef.current
    box?.querySelectorAll('[data-pic]').forEach((m) => m.remove())
    const html = cleanHtml(box?.innerHTML || '')
    const next = savePrefs(user, { signature: isBlank(html) ? '' : html })
    if ((next.signature || '') !== (isBlank(html) ? '' : html)) { toast.error('Could not save the signature', 'It is too big to keep in this browser: use a smaller logo.'); return }
    setPrefs(next)
    setEditSig(false); setSigWarn('')
    toast.success(isBlank(html) ? 'Signature removed' : 'Signature saved', isBlank(html) ? 'E-mails end with "Best regards," and your name.' : 'It will be added to these e-mails from now on.')
  }
  const defaultBtn = (field, value, saved) => (
    value.trim() === (saved || '').trim()
      ? (saved ? <span className="inline-flex items-center gap-1 text-[11px] font-normal normal-case text-emerald-600"><Star className="h-3 w-3 fill-current" />Your default</span> : null)
      : <button type="button" className="text-[11px] font-normal normal-case text-indigo-600 hover:underline" onClick={() => saveDefault(field, value)}>{value.trim() ? 'Save as my default' : 'Clear my default'}</button>
  )

  return (
    <Modal open onClose={onClose} title="Ask Talent Acquisition for a replacement" width="max-w-5xl"
      footer={<>
        <button className="btn-ghost mr-auto text-xs" onClick={openEmpty} disabled={!ok} title="Opens a new e-mail in Outlook with only To, Cc and the subject (Outlook adds your signature) and copies the text to paste in"><Mail className="h-3.5 w-3.5" />Empty Outlook e-mail + paste</button>
        <button className="btn-secondary" onClick={copy}><Copy className="h-4 w-4" />Copy with table</button>
        <button className="btn-primary" onClick={openOutlook} disabled={!ok}><Mail className="h-4 w-4" />Open in Outlook</button>
      </>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <label className="block"><span className="label flex items-center justify-between gap-2"><span>To</span>{defaultBtn('to', to, prefs.to ?? defaultTo)}</span>
            <input className="input" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Talent Acquisition team e-mail" /></label>
          <label className="block"><span className="label flex items-center justify-between gap-2"><span>Cc <span className="font-normal normal-case text-slate-400">(optional, separate with ;)</span></span>{defaultBtn('cc', cc, prefs.cc)}</span>
            <input className="input" value={cc} onChange={(e) => setCc(e.target.value)} /></label>
          <label className="block"><span className="label">Subject</span>
            <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
          <div>
            <span className="label">Position details <span className="font-normal normal-case text-slate-400">(tick what to include, edit any value, drag or use the arrows to reorder)</span></span>
            <ul className="space-y-1.5">
              {rows.map((r, i) => (
                <li key={`${r.label}-${i}`} className={`flex items-center gap-1.5 rounded-lg ${drag === i ? 'opacity-40' : ''}`}
                  draggable onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move' }}
                  onDragOver={(e) => { e.preventDefault(); if (drag !== null && drag !== i) { move(drag, i); setDrag(i) } }}
                  onDragEnd={() => setDrag(null)}>
                  <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-slate-300" aria-hidden="true" />
                  <input type="checkbox" className="h-4 w-4 shrink-0" checked={r.on} onChange={(e) => set(i, { on: e.target.checked })} aria-label={`Include ${r.label || 'this line'}`} />
                  <input className="input h-8 w-32 shrink-0 py-0 text-xs" value={r.label} onChange={(e) => set(i, { label: e.target.value })} aria-label="Label" />
                  <input className="input h-8 py-0 text-xs" value={r.value} placeholder="—" onChange={(e) => set(i, { value: e.target.value, on: e.target.value.trim() ? true : r.on })} aria-label={`${r.label} value`} />
                  <div className="flex shrink-0">
                    <button className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-800" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move ${r.label} up`} title="Move up"><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-800" onClick={() => move(i, i + 1)} disabled={i === rows.length - 1} aria-label={`Move ${r.label} down`} title="Move down"><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label={`Remove ${r.label}`} title="Remove this line"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </li>
              ))}
            </ul>
            <button className="btn-ghost mt-1.5 px-2 py-1 text-xs" onClick={() => setRows((x) => [...x, { label: '', value: '', on: true }])}><Plus className="h-3.5 w-3.5" />Add a line</button>
          </div>
          <label className="block"><span className="label">Anything else <span className="font-normal normal-case text-slate-400">(optional)</span></span>
            <textarea className="input min-h-[64px]" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Client prefers someone who can start within a month" /></label>
          <div className={`rounded-xl border p-3 ${signature || editSig ? 'border-slate-200 dark:border-slate-700' : 'border-amber-300 bg-amber-50/50 dark:border-amber-500/40 dark:bg-amber-500/5'}`}>
            <div className="flex items-center gap-2">
              <p className="label mb-0 flex-1">My signature</p>
              {!editSig && <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setEditSig(true)}><PenLine className="h-3.5 w-3.5" />{signature ? 'Change' : 'Add my signature'}</button>}
            </div>
            {!editSig && <p className="text-xs text-slate-500">{signature
              ? 'Added at the end of the e-mail "Open in Outlook" gives you, as it is (with your own sign-off).'
              : 'Not saved yet: the e-mail ends with "Best regards," and your name. Add your Outlook signature once and it\'s used from then on.'}</p>}
            {editSig && (
              <div className="mt-1 space-y-2">
                <p className="text-xs text-slate-500">In Outlook, open a new e-mail, select your whole signature (with "Best Regards,") and copy it (Ctrl+C). Click in the box below and paste (Ctrl+V).</p>
                <div ref={sigRef} contentEditable suppressContentEditableWarning role="textbox" aria-label="Signature" aria-multiline="true" onPaste={onSigPaste}
                  className="input min-h-[110px] overflow-auto bg-white text-sm text-slate-800" dangerouslySetInnerHTML={{ __html: signature }} />
                {sigWarn && <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{sigWarn}</p>}
                <input ref={picInput} type="file" accept="image/*" className="hidden" onChange={(e) => { addPicture(e.target.files?.[0]); e.target.value = '' }} />
                <div className="flex flex-wrap justify-end gap-2">
                  <button className="btn-ghost mr-auto text-xs" onClick={() => picInput.current?.click()} title="Add a picture (e.g. your logo) where [picture] is, or at the cursor"><ImagePlus className="h-3.5 w-3.5" />Add picture</button>
                  {signature && <button className="btn-ghost text-xs text-rose-600" onClick={() => { if (sigRef.current) sigRef.current.innerHTML = ''; saveSignature() }}>Remove</button>}
                  <button className="btn-secondary text-xs" onClick={() => { setEditSig(false); setSigWarn('') }}>Cancel</button>
                  <button className="btn-primary text-xs" onClick={saveSignature}>Save signature</button>
                </div>
              </div>
            )}
          </div>
        </div>
        <div>
          <span className="label">Preview</span>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-900">
            <p className="text-xs text-slate-500"><b>To</b> {to || '—'}{cc && <> · <b>Cc</b> {cc}</>}</p>
            <p className="mb-2 mt-1 font-semibold">{subject}</p>
            {/* the e-mail as Outlook will show it (every value escaped, the signature cleaned); nothing can run in it */}
            <iframe title="E-mail preview" sandbox="" srcDoc={`<html><body style="margin:12px">${draftBody}</body></html>`}
              className="h-[480px] w-full rounded-lg border border-slate-200 bg-white" />
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500"><b>Open in Outlook</b> downloads this e-mail; click it in the downloads and Outlook opens it as a new e-mail, ready to send.</p>
          </div>
        </div>
      </div>
    </Modal>
  )
}
