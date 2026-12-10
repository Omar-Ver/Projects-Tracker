// Cut the subject out of a picture for a sticker (see cutout.worker.js). One worker at a time; release() frees its
// memory (the model takes a few hundred MB while loaded).
const SIZE = 1024
let worker = null
let seq = 0

function getWorker() {
  if (!worker) worker = new Worker(new URL('./cutout.worker.js', import.meta.url), { type: 'module' })
  return worker
}

export function release() {
  worker?.terminate()
  worker = null
}

/**
 * source: anything drawImage takes (img, bitmap, canvas), already at the size the sticker should have.
 * onProgress({ phase: 'download' | 'prepare' | 'think', loaded, total }).
 * Returns a canvas of the same size with everything but the subject made see-through.
 */
export function cutOut(source, onProgress = () => {}) {
  const w = source.width, h = source.height
  const square = canvasOf(SIZE, SIZE)
  const g = square.getContext('2d', { willReadFrequently: true })
  g.drawImage(source, 0, 0, SIZE, SIZE)
  const rgba = g.getImageData(0, 0, SIZE, SIZE).data
  const id = ++seq
  const wk = getWorker()
  return new Promise((resolve, reject) => {
    const onMessage = ({ data }) => {
      if (data.type === 'progress') { onProgress(data); return }
      if (data.id !== id) return
      wk.removeEventListener('message', onMessage)
      wk.removeEventListener('error', onError)
      if (data.type === 'error') { reject(new Error(data.message)); return }
      resolve(applyMask(source, w, h, data.mask))
    }
    const onError = (e) => {
      wk.removeEventListener('message', onMessage)
      release()
      reject(new Error(e.message || 'The cut-out tool stopped'))
    }
    wk.addEventListener('message', onMessage)
    wk.addEventListener('error', onError)
    wk.postMessage({ type: 'run', id, rgba }, [rgba.buffer])
  })
}

/** The 1024² mask scaled smoothly to the picture, faint haze dropped, as the picture's transparency. */
function applyMask(source, w, h, mask) {
  const m = canvasOf(SIZE, SIZE)
  const mg = m.getContext('2d')
  const img = mg.createImageData(SIZE, SIZE)
  for (let i = 0; i < mask.length; i++) {
    // a gentle curve: below ~8% is background haze, above ~92% is solid subject; soft edges (hair) stay soft
    const a = Math.min(1, Math.max(0, (mask[i] / 255 - 0.08) / 0.84))
    img.data[i * 4 + 3] = Math.round(a * 255)
  }
  mg.putImageData(img, 0, 0)
  const out = document.createElement('canvas')
  out.width = w; out.height = h
  const og = out.getContext('2d')
  og.drawImage(source, 0, 0, w, h)
  og.globalCompositeOperation = 'destination-in'
  og.imageSmoothingQuality = 'high'
  og.drawImage(m, 0, 0, w, h)
  return out
}

/** OffscreenCanvas where there is one (all current browsers), a plain canvas otherwise. */
function canvasOf(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  return c
}
