// Before each build: makes sure the sticker cut-out model is in public/cutout/, so the app serves it itself
// (colleagues' browsers then never need the internet for it). Downloaded once (44 MB) and kept; not in git.
// Offline or blocked: the build goes on and browsers fetch the model from Hugging Face the first time instead.
//
// Model: ormbg by schirrmacher, Apache-2.0 — https://huggingface.co/onnx-community/ormbg-ONNX (8-bit version).
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createHash } from 'node:crypto'

const URL_ = 'https://huggingface.co/onnx-community/ormbg-ONNX/resolve/main/onnx/model_quantized.onnx'
// the published file's checksum: anything else (a proxy's error page, a changed upload) is not used
const SHA256 = process.env.CUTOUT_MODEL_SHA256 || 'ffbcae62a7b675d616e64cb392ee028786c4cf74f83596590fba13733ef00171'
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'cutout')
const file = join(dir, 'ormbg-q8-v1.onnx')

if (existsSync(file) && statSync(file).size > 30_000_000) {
  console.log('cut-out model: present')
  process.exit(0)
}
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'NOTICE.txt'), 'ormbg-q8-v1.onnx: ormbg (Open Remove Background Model) by schirrmacher, 8-bit ONNX export\n'
  + 'from https://huggingface.co/onnx-community/ormbg-ONNX. Licensed under the Apache License 2.0.\n')
const part = file + '.part'
try {
  console.log('cut-out model: downloading 44 MB (once)…')
  const res = await fetch(URL_, { signal: AbortSignal.timeout(15 * 60_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const hash = createHash('sha256')
  const body = Readable.fromWeb(res.body)
  body.on('data', (c) => hash.update(c))
  await pipeline(body, createWriteStream(part))
  const digest = hash.digest('hex')
  if (SHA256 && digest !== SHA256) throw new Error(`unexpected checksum ${digest}`)
  if (statSync(part).size < 30_000_000) throw new Error('download too small')
  renameSync(part, file)
  console.log(`cut-out model: saved (${(statSync(file).size / 1e6).toFixed(0)} MB, sha256 ${digest})`)
} catch (e) {
  try { unlinkSync(part) } catch { /* nothing to remove */ }
  console.warn(`cut-out model: not downloaded (${e.message}). Browsers will fetch it from Hugging Face when someone first makes a sticker.`)
}
