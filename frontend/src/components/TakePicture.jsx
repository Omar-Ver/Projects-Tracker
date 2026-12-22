// Someone's picture: choose, drop or paste one (Ctrl+V), or copy it from their LinkedIn page. LinkedIn can't be shown inside
// another site and nothing is read from it: their page opens in the user's own browser window, they copy the picture and
// come back. Used by the Talent Pool and by employee profiles.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ExternalLink, ImagePlus, UserRound } from 'lucide-react'
import ImageCropper, { openPicture } from './ImageCropper'
import { Modal } from './ui'
import { useToast } from '../context'

/** linkedin.com/in/name in its full form, or null when it isn't a profile address (the server checks again). */
export function linkedinUrl(v) {
  const m = String(v || '').trim().match(/^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([^/?#\s"'<>\\]{2,150})\/?(?:[/?#].*)?$/i)
  return m ? `https://www.linkedin.com/in/${m[1]}` : null
}

/** Opens their page in a small window of its own; false when the browser blocked it. */
export function openLinkedin(url) {
  const w = window.open('', 'poms-linkedin', `popup,width=980,height=820,left=${Math.max(0, window.screen.availWidth - 1000)},top=40`)
  if (!w) return false
  try { w.opener = null; w.location.href = url } catch { /* the window is on LinkedIn already */ w.focus() }
  return true
}

const topmost = (el) => { const all = document.querySelectorAll('[role=dialog][aria-modal=true]'); const own = el?.closest('[role=dialog][aria-modal=true]'); return all.length ? all[all.length - 1] === own : true }

/** A blob as an address to show; freed when it changes. */
export function useBlobUrl(blob) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!blob) { setUrl(null); return undefined }
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

/**
 * src: the picture shown now (or null). onPick(blob): a square JPEG, cropped. onClear: offered when there is one.
 * children: how it will look (e.g. their bubble). accept(fn): hands out the function that takes a picture file.
 */
export function PictureBox({ src, onPick, onClear, children, hint, accept }) {
  const toast = useToast()
  const box = useRef(null), input = useRef(null)
  const [crop, setCrop] = useState(null)
  const [over, setOver] = useState(false)
  const take = useCallback(async (file) => {
    if (!file?.type?.startsWith('image/')) { toast.error('That is not a picture', 'Use a JPEG or PNG.'); return }
    try { setCrop(await openPicture(file)) } catch (e) { toast.error('Could not open the picture', e.message) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { accept?.(take) }, [accept, take])
  useEffect(() => {
    const paste = (e) => {
      if (!topmost(box.current)) return
      const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'))
      if (f) { e.preventDefault(); take(f) }
    }
    document.addEventListener('paste', paste)
    return () => document.removeEventListener('paste', paste)
  }, [take])
  return (
    <div ref={box} tabIndex={0} aria-label="Picture: paste, drop or choose one"
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); if (e.dataTransfer.files[0]) take(e.dataTransfer.files[0]) }}
      className={`mb-3 flex items-center gap-4 rounded-2xl border-2 border-dashed px-3.5 py-3 ${over ? 'border-sky-500 bg-sky-50 dark:bg-sky-500/10' : 'border-slate-300 dark:border-slate-600'}`}>
      <span className="shrink-0">{children || <Face src={src} />}</span>
      <div className="min-w-0">
        <b className="text-sm">Picture</b>
        <p className="text-xs opacity-75">{src ? hint || 'Shown on their profile.' : 'None yet, so the default shows. Copy their picture, then press Ctrl+V here.'}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="btn-secondary px-2.5 py-1 text-xs" onClick={() => input.current?.click()}><ImagePlus className="h-3.5 w-3.5" />Choose a picture</button>
          {src && onClear && <button type="button" className="btn-ghost px-2.5 py-1 text-xs" onClick={onClear}>Use the default</button>}
        </div>
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { if (e.target.files[0]) take(e.target.files[0]); e.target.value = '' }} />
      </div>
      <ImageCropper open={!!crop} kind="AVATAR" bitmap={crop} title="Place the picture" onClose={() => setCrop(null)} onDone={(blob) => { setCrop(null); onPick(blob) }} />
    </div>
  )
}

function Face({ src }) {
  return src ? <img src={src} alt="" className="h-[72px] w-[72px] rounded-full object-cover" />
    : <span className="grid h-[72px] w-[72px] place-items-center rounded-full bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-300"><UserRound className="h-8 w-8" /></span>
}

/**
 * Their LinkedIn page in its own window beside this one: copy the picture there, come back, save it here. Their page is
 * opened by the click that opens this (openLinkedin); opened = whether the browser allowed it.
 * onSave(blob) resolves once it is stored.
 */
export default function TakePicture({ name, linkedin, opened, onSave, onClose }) {
  const toast = useToast()
  const [blob, setBlob] = useState(null)
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(!opened)
  const url = useBlobUrl(blob)
  const take = useRef(null), seen = useRef(false)
  // come back to this window: a copied picture is picked up by itself where the browser allows it (a secure address and
  // permission given before); everywhere else Ctrl+V does it
  const read = async (asked) => {
    if (!navigator.clipboard?.read) { if (asked) toast.info('Press Ctrl+V instead', 'The browser gives the copied picture only when you paste it here.'); return }
    try {
      if (!asked && (await navigator.permissions.query({ name: 'clipboard-read' })).state !== 'granted') return
      for (const i of await navigator.clipboard.read()) {
        const t = i.types.find((x) => x.startsWith('image/'))
        if (t) { seen.current = true; take.current?.(await i.getType(t)); return }
      }
      if (asked) toast.info('No picture was copied yet', 'On their page, right-click the picture and choose Copy image.')
    } catch { if (asked) toast.info('Press Ctrl+V instead', 'The browser did not allow reading the copied picture.') }
  }
  useEffect(() => {
    const back = () => { if (!seen.current) read(false) }
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => { setBusy(true); try { await onSave(blob) } finally { setBusy(false) } }
  const cropping = () => document.querySelectorAll('[role=dialog][aria-modal=true]').length > 0 && !topmost(document.getElementById('take-picture'))
  const step = (n, done, now, title, text) => (
    <li className={`flex gap-3 rounded-2xl border-2 p-3 ${now ? 'border-amber-400' : 'border-slate-200 dark:border-slate-700'}`}>
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${done ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200' : 'bg-slate-100 dark:bg-slate-800'}`}>{done ? '✓' : n}</span>
      <div className="text-sm"><b>{title}</b><p className="text-slate-600 dark:text-slate-300">{text}</p></div>
    </li>
  )
  return (
    <Modal open onClose={() => { if (!cropping()) onClose() }} title={`Take ${name}'s picture from LinkedIn`} width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!blob || busy} onClick={save}>{busy ? 'Saving…' : 'Save picture'}</button></>}>
      <div id="take-picture" className="space-y-4">
        <ol className="space-y-2">
          {step(1, !blocked, blocked, blocked ? 'Your browser blocked the window' : 'Their page is open in the other window', blocked ? 'Allow pop-ups for this address, then open it again below.' : 'It is your own browser, signed in as you. Nothing is read from it.')}
          {step(2, !!blob, !blocked && !blob, 'Copy the picture', <>Right-click it and choose <b>Copy image</b>. Ask them first.</>)}
          {step(3, false, !!blob, 'Come back here', blob ? 'The picture is ready. Check it, then save.' : <>Press <b>Ctrl+V</b>.</>)}
        </ol>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-secondary" onClick={() => setBlocked(!openLinkedin(linkedin))}><ExternalLink className="h-4 w-4" />{blocked ? 'Open it' : 'Open it again'}</button>
          {!!navigator.clipboard?.read && <button className="btn-secondary" onClick={() => read(true)}>Use the copied picture</button>}
        </div>
        <PictureBox src={url} onPick={setBlob} onClear={() => setBlob(null)} hint="Check it, then save." accept={(f) => { take.current = f }} />
      </div>
    </Modal>
  )
}
