// Finds the subject of a picture (person, pet, object) for stickers, entirely in the browser: the picture never
// leaves the computer for this. Runs in a worker so the page stays responsive while it thinks (a few seconds).
//
// Model: ormbg (Open Remove Background Model, Apache-2.0, https://huggingface.co/onnx-community/ormbg-ONNX),
// 8-bit version, 44 MB. Served by the app (/cutout/, fetched at build time); if it is missing there, it is
// downloaded once from Hugging Face. Larger models (BiRefNet) ran out of browser memory in testing.
import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'

export const SIZE = 1024
const LOCAL = '/cutout/ormbg-q8-v1.onnx'
const REMOTE = 'https://huggingface.co/onnx-community/ormbg-ONNX/resolve/main/onnx/model_quantized.onnx'

ort.env.wasm.wasmPaths = { wasm: wasmUrl }
// several threads need a cross-origin-isolated page (not the case over plain http on the office network): then one
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1

let session = null

async function download(url) {
  const res = await fetch(url)
  if (!res.ok || !(res.headers.get('content-type') || '').match(/octet-stream|onnx|binary/)) throw new Error(`model not at ${url} (${res.status})`)
  const total = Number(res.headers.get('content-length')) || 44_000_000
  const reader = res.body.getReader()
  const parts = []
  let loaded = 0, last = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    loaded += value.length
    if (loaded - last > 500_000) { last = loaded; self.postMessage({ type: 'progress', phase: 'download', loaded, total }) }
  }
  const out = new Uint8Array(loaded)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

async function load() {
  if (session) return session
  self.postMessage({ type: 'progress', phase: 'download', loaded: 0, total: 44_000_000 })
  let bytes
  try { bytes = await download(LOCAL) } catch { bytes = await download(REMOTE) }
  self.postMessage({ type: 'progress', phase: 'prepare' })
  session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
  return session
}

self.onmessage = async ({ data }) => {
  if (data.type !== 'run') return
  try {
    const s = await load()
    self.postMessage({ type: 'progress', phase: 'think' })
    // RGBA 1024×1024 → planar RGB 0..1 (this model wants no other normalization)
    const px = data.rgba, n = SIZE * SIZE
    const input = new Float32Array(3 * n)
    for (let i = 0; i < n; i++) {
      input[i] = px[i * 4] / 255
      input[n + i] = px[i * 4 + 1] / 255
      input[2 * n + i] = px[i * 4 + 2] / 255
    }
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) })
    const alpha = out[s.outputNames[0]].data
    const mask = new Uint8ClampedArray(n)
    for (let i = 0; i < n; i++) mask[i] = alpha[i] * 255
    self.postMessage({ type: 'done', id: data.id, mask }, [mask.buffer])
  } catch (e) {
    self.postMessage({ type: 'error', id: data.id, message: String(e?.message || e) })
  }
}
