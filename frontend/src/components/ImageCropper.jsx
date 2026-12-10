// Crop a picture to the shapes Instagram and Facebook use: drag to move, zoom, turn; the server checks the shape
// again and re-encodes. Pictures are read in the browser (phone photos come out the right way up).
import { useEffect, useMemo, useRef, useState } from 'react'
import { RotateCw, ZoomIn, ZoomOut } from 'lucide-react'
import { Modal } from './ui'

/** The shapes per kind of picture: ratio = width / height; out = stored width; min = smallest width allowed. */
export const SHAPES = {
  AVATAR: [{ key: 'square', label: 'Square', ratio: 1, out: 720, min: 180 }],
  COVER: [{ key: 'cover', label: 'Cover (820 × 312)', ratio: 820 / 312, out: 1640, min: 820 }],
  PHOTO: [
    { key: 'square', label: 'Square 1:1', ratio: 1, out: 1080, min: 320 },
    { key: 'portrait', label: 'Portrait 4:5', ratio: 4 / 5, out: 1080, min: 320 },
    { key: 'landscape', label: 'Landscape 1.91:1', ratio: 1.91, out: 1080, min: 320 },
  ],
}

/** Opens a picture file: a bitmap the right way up, or an error people can act on. */
export async function openPicture(file) {
  if (!file) throw new Error('No picture chosen.')
  if (file.size > 30 * 1024 * 1024) throw new Error('That picture is larger than 30 MB. Choose a smaller one.')
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('That file could not be opened as a picture. Use a JPEG or PNG (on an iPhone, the photo picker converts for you).')
  }
}

/**
 * kind: AVATAR | COVER | PHOTO. bitmap: from openPicture. onDone(blob, { width, height }) gets a JPEG of the crop.
 */
export default function ImageCropper({ open, kind, bitmap, title, onDone, onClose, busy }) {
  const shapes = SHAPES[kind] || SHAPES.PHOTO
  const [shapeKey, setShapeKey] = useState(shapes[0].key)
  const shape = shapes.find((s) => s.key === shapeKey) || shapes[0]
  const [turn, setTurn] = useState(0)          // quarter turns clockwise
  const [zoom, setZoom] = useState(1)          // 1 = the picture just covers the frame
  const [pos, setPos] = useState({ x: 0.5, y: 0.5 })   // the frame's centre within the picture, 0..1
  const stageRef = useRef(null)
  const [stageW, setStageW] = useState(560)
  useEffect(() => { setShapeKey(shapes[0].key) }, [kind]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setZoom(1); setPos({ x: 0.5, y: 0.5 }); setTurn(0) }, [bitmap])
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setStageW(Math.floor(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [open])

  // the picture as turned
  const turned = useMemo(() => {
    if (!bitmap) return null
    if (turn % 4 === 0) return bitmap
    const c = document.createElement('canvas')
    const side = turn % 2 === 1
    c.width = side ? bitmap.height : bitmap.width
    c.height = side ? bitmap.width : bitmap.height
    const g = c.getContext('2d')
    g.translate(c.width / 2, c.height / 2)
    g.rotate((turn % 4) * Math.PI / 2)
    g.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
    return c
  }, [bitmap, turn])

  // frame size on screen: as wide as fits, at most 380px tall
  const fw = Math.min(stageW - 24, 380 * shape.ratio), fh = fw / shape.ratio
  const iw = turned?.width || 1, ih = turned?.height || 1
  const scale = Math.max(fw / iw, fh / ih) * zoom          // screen px per picture px
  const dw = iw * scale, dh = ih * scale
  // keep the frame covered: the frame's centre can move only so far
  const clamp = (p) => ({
    x: Math.min(1 - fw / dw / 2, Math.max(fw / dw / 2, p.x)),
    y: Math.min(1 - fh / dh / 2, Math.max(fh / dh / 2, p.y)),
  })
  const c = clamp(pos)
  const left = fw / 2 - c.x * dw, top = fh / 2 - c.y * dh
  // the crop in picture pixels, and what it will be stored as
  const sw = fw / scale, sh = fh / scale
  const ow = Math.min(shape.out, Math.floor(sw)), oh = Math.round(ow / shape.ratio)
  const tooSmall = ow < shape.min

  const drag = useRef(null)
  const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, p: c } }
  const move = (e) => {
    if (!drag.current) return
    const d = drag.current
    setPos(clamp({ x: d.p.x - (e.clientX - d.x) / dw, y: d.p.y - (e.clientY - d.y) / dh }))
  }
  const up = () => { drag.current = null }
  const wheel = (e) => { setZoom((z) => Math.min(5, Math.max(1, z * (e.deltaY < 0 ? 1.08 : 1 / 1.08)))) }
  const key = (e) => {
    const step = 0.02
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (moves[e.key]) { e.preventDefault(); setPos(clamp({ x: c.x + moves[e.key][0], y: c.y + moves[e.key][1] })) }
    if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(5, z * 1.1))
    if (e.key === '-') setZoom((z) => Math.max(1, z / 1.1))
  }

  const save = () => {
    const out = document.createElement('canvas')
    out.width = ow; out.height = oh
    const g = out.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, ow, oh)
    g.drawImage(turned, c.x * iw - sw / 2, c.y * ih - sh / 2, sw, sh, 0, 0, ow, oh)
    out.toBlob((blob) => blob && onDone(blob, { width: ow, height: oh }), 'image/jpeg', 0.92)
  }

  return (
    <Modal open={open} onClose={onClose} title={title} width="max-w-2xl"
      footer={<>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={!turned || tooSmall || busy}>{busy ? 'Saving…' : 'Use this'}</button>
      </>}>
      {shapes.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-1 rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800" role="group" aria-label="Shape">
          {shapes.map((s) => (
            <button key={s.key} onClick={() => setShapeKey(s.key)} aria-pressed={s.key === shape.key}
              className={`flex-1 rounded-md px-2.5 py-1.5 font-semibold ${s.key === shape.key ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}>{s.label}</button>
          ))}
        </div>
      )}
      <div ref={stageRef} className="flex justify-center rounded-xl bg-slate-900 p-3">
        {turned && (
          <div className="relative touch-none select-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
            style={{ width: fw, height: fh, cursor: 'grab' }} tabIndex={0} aria-label="Picture: drag or use the arrow keys to move it, + and − to zoom"
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={wheel} onKeyDown={key}>
            <CanvasImage source={turned} style={{ position: 'absolute', left, top, width: dw, height: dh, maxWidth: 'none' }} />
            {/* the frame: a circle for the profile picture (as it shows), thirds to help placing */}
            <div className={`pointer-events-none absolute inset-0 ring-2 ring-white/90 ${kind === 'AVATAR' ? 'rounded-full shadow-[0_0_0_9999px_rgba(15,23,42,.55)]' : ''}`} />
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-40">
              {Array.from({ length: 9 }, (_, i) => <span key={i} className="border border-white/30" />)}
            </div>
          </div>
        )}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button className="btn-ghost p-1.5" onClick={() => setZoom((z) => Math.max(1, z / 1.2))} aria-label="Zoom out"><ZoomOut className="h-4 w-4" /></button>
        <input type="range" min="1" max="5" step="0.01" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="flex-1 accent-indigo-600" aria-label="Zoom" />
        <button className="btn-ghost p-1.5" onClick={() => setZoom((z) => Math.min(5, z * 1.2))} aria-label="Zoom in"><ZoomIn className="h-4 w-4" /></button>
        <button className="btn-secondary px-2.5" onClick={() => { setTurn((t) => t + 1); setPos({ x: 0.5, y: 0.5 }) }} title="Turn a quarter" aria-label="Turn a quarter clockwise"><RotateCw className="h-4 w-4" /></button>
      </div>
      <p className={`mt-2 text-xs ${tooSmall ? 'font-semibold text-rose-600' : 'text-slate-500'}`}>
        {tooSmall
          ? `Too small for this shape: at least ${shape.min} pixels wide are needed (this crop is ${Math.floor(sw)}). Zoom out or choose a bigger picture.`
          : `Saved as ${ow} × ${oh} pixels${kind === 'AVATAR' ? ', shown as a circle' : ''}. Drag to move, scroll or use the slider to zoom.`}
      </p>
    </Modal>
  )
}

/** Shows a bitmap or canvas without re-encoding it (no blob URL to clean up). */
function CanvasImage({ source, style }) {
  const ref = useRef(null)
  useEffect(() => {
    const c = ref.current
    if (!c || !source) return
    const max = 1600   // the on-screen copy needn't be full size
    const f = Math.min(1, max / Math.max(source.width, source.height))
    c.width = Math.round(source.width * f); c.height = Math.round(source.height * f)
    const g = c.getContext('2d')
    g.imageSmoothingQuality = 'high'
    g.drawImage(source, 0, 0, c.width, c.height)
  }, [source])
  return <canvas ref={ref} style={style} aria-hidden="true" />
}
