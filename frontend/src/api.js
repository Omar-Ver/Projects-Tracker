// Thin fetch wrapper for the Spring Boot REST API (session cookie + CSRF token).
const BASE = import.meta.env.VITE_API_BASE || ''

export class ApiError extends Error {
  constructor(status, message, fieldErrors = {}) {
    super(message)
    this.status = status
    this.fieldErrors = fieldErrors || {}
  }
}

// Called when the server answers 401 (session expired or account disabled).
let onUnauthorized = () => {}
export function setUnauthorizedHandler(fn) { onUnauthorized = fn }

export function qs(params = {}) {
  const sp = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    // a list goes as the same name repeated (k=a&k=b), so values may contain commas
    if (Array.isArray(v)) v.filter((x) => x !== undefined && x !== null && String(x).trim() !== '').forEach((x) => sp.append(k, x))
    else if (v !== undefined && v !== null && String(v).trim() !== '') sp.append(k, v)
  })
  const s = sp.toString()
  return s ? `?${s}` : ''
}

function csrfToken() {
  const m = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/)
  return m ? decodeURIComponent(m[1]) : null
}

// How long to wait for the whole answer. Sending files has no limit: a slow connection is not a fault.
const READ_LIMIT = 45000, SAVE_LIMIT = 180000
const RETRIES = 2                       // only for reading, only when no answer came or the server is just starting
const RESTARTING = [502, 503, 504]
const wait = (ms) => new Promise((done) => { setTimeout(done, ms) })
const STOPPED = new Promise(() => {})   // a caller that lost interest: neither an answer nor an error

/** One attempt: { status, text }, or an ApiError when no whole answer came in time. */
async function attempt(path, opts, limit, signal) {
  const stop = new AbortController()
  let late = false
  const timer = limit ? setTimeout(() => { late = true; stop.abort() }, limit) : null
  const cancel = () => stop.abort()
  if (signal?.aborted) cancel()
  signal?.addEventListener('abort', cancel)
  try {
    const res = await fetch(BASE + path, { ...opts, signal: stop.signal })
    return { status: res.status, ok: res.ok, text: await res.text() }
  } catch {
    if (late) {
      const e = new ApiError(0, opts.method === 'GET' ? 'The server is taking too long to answer. Try again in a moment.'
        : 'The server took too long to answer, so it may or may not have gone through. Check before trying again.')
      e.late = true
      throw e
    }
    throw new ApiError(0, navigator.onLine === false ? 'You are offline. Check your connection.'
      : 'Cannot reach the server. Check your connection or ask IT whether the application is running.')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

/** Reading only: tries again after a short, growing and slightly random pause, so everyone's pages don't come back at the same moment. */
async function read(path, opts, signal) {
  for (let n = 0; ; n++) {
    let res, failed
    try { res = await attempt(path, opts, READ_LIMIT, signal) } catch (e) { failed = e }
    const again = failed ? !failed.late && navigator.onLine !== false : RESTARTING.includes(res.status)
    if (signal?.aborted || !again || n >= RETRIES) {
      if (failed) throw failed
      return res
    }
    await wait(400 * 3 ** n * (0.75 + Math.random() / 2))
  }
}

// Parts of a page that ask for the same thing at the same moment share one request (each gets its own copy of the answer).
// Anything being changed ends the sharing, so what is asked for after a change is never answered with what was there before it.
const reading = new Map()
function readShared(path, opts) {
  let going = reading.get(path)
  if (!going) {
    going = read(path, opts).finally(() => { if (reading.get(path) === going) reading.delete(path) })
    reading.set(path, going)
  }
  return going
}

/** signal (reading only): stops the request when its answer is no longer wanted; the caller then hears nothing more. */
async function request(method, path, body, { form = false, signal } = {}) {
  const opts = { method, headers: {}, credentials: 'same-origin' }
  if (method !== 'GET') {
    const token = csrfToken()
    if (token) opts.headers['X-XSRF-TOKEN'] = token
  }
  if (body !== undefined) {
    if (form) opts.body = body
    else {
      opts.headers['Content-Type'] = 'application/json'
      opts.body = JSON.stringify(body)
    }
  }
  let res
  if (method === 'GET') {
    try { res = await (signal ? read(path, opts, signal) : readShared(path, opts)) } catch (e) { if (signal?.aborted) return STOPPED; throw e }
    if (signal?.aborted) return STOPPED
  } else {
    reading.clear()
    try { res = await attempt(path, opts, form ? 0 : SAVE_LIMIT) } finally { reading.clear() }
  }
  const data = res.text ? safeJson(res.text) : null
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/login')) onUnauthorized()
    throw new ApiError(res.status, data?.message || `Request failed (${res.status})`, data?.fieldErrors)
  }
  return data
}

function safeJson(t) {
  try { return JSON.parse(t) } catch { return t }
}

/**
 * Downloads a file: GET `path`, or POST `body` as JSON when one is given (e.g. a report definition).
 * name (optional) overrides the server's file name (any language works this way).
 */
async function download(path, body, name) {
  const opts = { credentials: 'same-origin' }
  if (body !== undefined) {
    opts.method = 'POST'
    opts.headers = { 'Content-Type': 'application/json' }
    const token = csrfToken()
    if (token) opts.headers['X-XSRF-TOKEN'] = token
    opts.body = JSON.stringify(body)
  }
  let res
  try { res = await fetch(BASE + path, opts) } catch { throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.') }
  if (res.status === 401) onUnauthorized()
  if (!res.ok) {
    const data = safeJson(await res.text().catch(() => ''))
    throw new ApiError(res.status, data?.message || 'Export failed', data?.fieldErrors)
  }
  const cd = res.headers.get('Content-Disposition') || ''
  // filename*=UTF-8''… carries the real name (spaces, Arabic, …); the plain filename= may be an encoded fallback
  const star = cd.match(/filename\*=UTF-8''([^;]+)/i)
  const match = star ? [null, decodeURIComponent(star[1])] : cd.match(/filename="?([^";]+)"?/)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name || (match ? match[1] : 'export')
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** First field error, or the general message: the most useful text for a toast. */
export const errorText = (e) => Object.values(e?.fieldErrors || {})[0] || e?.message || 'Something went wrong'

export const api = {
  get: (p, options) => request('GET', p, undefined, options),
  post: (p, b) => request('POST', p, b),
  put: (p, b) => request('PUT', p, b),
  patch: (p, b) => request('PATCH', p, b),
  del: (p) => request('DELETE', p),
  /** POST a ready-made FormData (file + extra fields). */
  form: (p, fd) => request('POST', p, fd, { form: true }),
  upload: (p, file) => {
    const fd = new FormData()
    fd.append('file', file)
    return request('POST', p, fd, { form: true })
  },
  download,
}
