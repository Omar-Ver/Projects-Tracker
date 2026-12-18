// Make a sticker from a picture: cut out around the subject (found in the browser, see lib/cutout.js), or keep the
// full picture. A white sticker border and a soft shadow are optional. Saved as a see-through PNG.
import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Scissors, Image as ImageIcon, Sparkles } from 'lucide-react'
import { Modal, Spinner } from './ui'
import { openPicture } from './ImageCropper'

const WORK = 1024      // working size (longest side)
const OUT = 768        // stored size (longest side), as the server keeps it

/** Draws `source` scaled so its longest side is at most `max`. */
function fit(source, max) {
  const f = Math.min(1, max / Math.max(source.width, source.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(source.width * f)); c.height = Math.max(1, Math.round(source.height * f))
  const g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.drawImage(source, 0, 0, c.width, c.height)
  return c
}

/** The smallest box around what is not see-through (null: nothing visible). */
function trim(c) {
  const { width: w, height: h } = c
  const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data
  let top = h, left = w, bottom = -1, right = -1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 8) { if (y < top) top = y; if (y > bottom) bottom = y; if (x < left) left = x; if (x > right) right = x }
  }
  if (bottom < 0) return null
  const out = document.createElement('canvas')
  out.width = right - left + 1; out.height = bottom - top + 1
  out.getContext('2d').drawImage(c, -left, -top)
  return out
}

/** Rounded corners for a full picture, so it still reads as a sticker. */
function rounded(c) {
  const out = document.createElement('canvas')
  out.width = c.width; out.height = c.height
  const g = out.getContext('2d')
  const r = Math.round(Math.min(c.width, c.height) * 0.08)
  g.beginPath()
  g.roundRect(0, 0, c.width, c.height, r)
  g.clip()
  g.drawImage(c, 0, 0)
  return out
}

/** A white border following the shape's edge (and a soft shadow), like a die-cut sticker. */
function sticker(c, { border, shadow }) {
  const t = border ? Math.max(3, Math.round(Math.max(c.width, c.height) * 0.022)) : 0
  const pad = t + (shadow ? Math.max(4, t * 2) : 0)
  const out = document.createElement('canvas')
  out.width = c.width + pad * 2; out.height = c.height + pad * 2
  const g = out.getContext('2d')
  if (border) {
    // the shape in solid white, stamped around a circle of radius t
    const s = document.createElement('canvas')
    s.width = c.width; s.height = c.height
    const sg = s.getContext('2d')
    sg.drawImage(c, 0, 0)
    sg.globalCompositeOperation = 'source-in'
    sg.fillStyle = '#ffffff'
    sg.fillRect(0, 0, s.width, s.height)
    if (shadow) { g.shadowColor = 'rgba(15, 23, 42, .28)'; g.shadowBlur = t * 2; g.shadowOffsetY = Math.round(t / 2) }
    const steps = 24
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      g.drawImage(s, pad + Math.cos(a) * t, pad + Math.sin(a) * t)
      if (i === 0) { g.shadowColor = 'transparent' }   // one shadow is enough
    }
    g.drawImage(s, pad, pad)
  } else if (shadow) {
    g.shadowColor = 'rgba(15, 23, 42, .28)'; g.shadowBlur = 10; g.shadowOffsetY = 3
  }
  g.drawImage(c, pad, pad)
  return out
}

const PHASE = { download: 'Getting the cut-out tool ready (44 MB, only the first time)…', prepare: 'Starting the cut-out tool…', think: 'Finding the subject…' }

/** photos: the user's photos ({ id, url }) to pick from. onSave(blob, cutOut). */
export default function StickerMaker({ open, onClose, onSave, saving, photos = [] }) {
  const [base, setBase] = useState(null)        // the chosen picture at working size
  const [mode, setMode] = useState('cut')       // cut | full
  const [cut, setCut] = useState(null)          // the cut-out (trimmed), once found
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [border, setBorder] = useState(true)
  const [shadow, setShadow] = useState(true)
  const fileRef = useRef(null)
  const previewRef = useRef(null)
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (open) return
    setBase(null); setCut(null); setError(''); setProgress(null); setMode('cut'); setResult(null)
  }, [open])
  // free the cut-out tool's memory when the window closes
  useEffect(() => () => { import('../lib/cutout').then((m) => m.release()) }, [])

  const choose = async (file) => {
    setError(''); setCut(null)
    try { setBase(fit(await openPicture(file), WORK)) } catch (e) { setError(e.message) }
  }
  const fromPhoto = async (p) => {
    setError(''); setCut(null)
    try { setBase(fit(await createImageBitmap(await (await fetch(p.url, { credentials: 'same-origin' })).blob()), WORK)) } catch { setError('That photo could not be opened.') }
  }

  // find the subject when asked for and not done yet
  useEffect(() => {
    if (!base || mode !== 'cut' || cut) return
    let stop = false
    setProgress({ phase: 'download', loaded: 0, total: 1 })
    import('../lib/cutout').then(({ cutOut }) => cutOut(base, (p) => !stop && setProgress(p)))
      .then((c) => {
        if (stop) return
        const t = trim(c)
        if (!t) { setError('No subject was found in this picture. Try another, or use the full picture.'); setMode('full') } else setCut(t)
      })
      .catch((e) => !stop && setError(`The cut-out did not work here (${e.message}). You can use the full picture instead.`))
      .finally(() => !stop && setProgress(null))
    // switched to the full picture (or another picture) meanwhile: this run's result is not wanted, and nothing waits on it
    return () => { stop = true; setProgress(null) }
  }, [base, mode, cut])

  // the finished sticker, redrawn when an option changes
  useEffect(() => {
    const shape = mode === 'cut' ? cut : base && rounded(base)
    if (!shape) { setResult(null); return }
    setResult(fit(sticker(shape, { border, shadow }), OUT))
  }, [mode, cut, base, border, shadow])
  useEffect(() => {
    const c = previewRef.current
    if (!c) return
    if (!result) { c.width = 1; c.height = 1; return }
    c.width = result.width; c.height = result.height
    c.getContext('2d').drawImage(result, 0, 0)
  }, [result])

  const ratio = result ? result.width / result.height : 1
  const tooLong = ratio > 3 || ratio < 1 / 3
  const save = () => result && result.toBlob((b) => b && onSave(b, mode === 'cut'), 'image/png')

  return (
    <Modal open={open} onClose={onClose} title="Make a sticker" width="max-w-2xl"
      footer={<>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={!result || !!progress || saving || tooLong}>
          {saving ? <Spinner className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}Add sticker
        </button>
      </>}>
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="hidden"
        onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} />
      {!base ? (
        <div className="space-y-4">
          <button className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-8 text-sm text-slate-600 hover:border-indigo-400 hover:bg-indigo-50/40 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-[#4e5058]/30"
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files?.[0]) }}>
            <ImagePlus className="h-8 w-8 text-indigo-500" />
            <span className="font-semibold">Choose a picture</span>
            <span className="text-xs text-slate-500">or drop one here. A clear subject (you, a pet, a mug…) works best.</span>
          </button>
          {photos.length > 0 && (
            <div>
              <p className="label">Or one of your photos</p>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {photos.map((p) => (
                  <button key={p.id} className="aspect-square overflow-hidden rounded-lg ring-1 ring-slate-200 hover:ring-2 hover:ring-indigo-400 dark:ring-slate-700" onClick={() => fromPhoto(p)} aria-label="Use this photo">
                    <img src={p.url} alt="" className="h-full w-full object-cover" loading="lazy" />
                  </button>
                ))}
              </div>
            </div>
          )}
          {error && <p className="text-sm text-rose-600">{error}</p>}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800" role="group" aria-label="Sticker type">
            {[['cut', 'Cut out the subject', Scissors], ['full', 'Use the full picture', ImageIcon]].map(([k, l, Icon]) => (
              <button key={k} onClick={() => { setMode(k); setError('') }} aria-pressed={mode === k}
                className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 font-semibold ${mode === k ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}><Icon className="h-3.5 w-3.5" />{l}</button>
            ))}
          </div>
          <div className="checkerboard relative grid min-h-[16rem] place-items-center overflow-hidden rounded-xl p-4">
            {progress ? (
              <div className="w-64 max-w-full text-center text-sm text-slate-700">
                <Spinner className="mx-auto mb-2 h-6 w-6 text-indigo-600" />
                <p className="font-medium">{PHASE[progress.phase]}</p>
                {progress.phase === 'download' && progress.total > 1 && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/70"><div className="h-full bg-indigo-500" style={{ width: `${Math.min(100, (progress.loaded / progress.total) * 100)}%` }} /></div>
                )}
                <p className="mt-2 text-xs text-slate-500">Your picture stays on this computer while this runs.</p>
              </div>
            ) : (
              <canvas ref={previewRef} className="max-h-[22rem] max-w-full" style={{ width: 'auto', height: 'auto' }} aria-label="Sticker preview" />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={border} onChange={(e) => setBorder(e.target.checked)} />White sticker border</label>
            <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={shadow} onChange={(e) => setShadow(e.target.checked)} />Soft shadow</label>
            <button className="ml-auto text-xs font-medium text-indigo-600 hover:underline dark:text-cyan-300" onClick={() => { setBase(null); setCut(null); setError('') }}>Choose another picture</button>
          </div>
          {tooLong && <p className="text-sm text-rose-600">This one is too long and thin for a sticker (at most 3 times as wide as tall). Try the cut-out, or another picture.</p>}
          {error && <p className="text-sm text-rose-600">{error}</p>}
        </div>
      )}
    </Modal>
  )
}
