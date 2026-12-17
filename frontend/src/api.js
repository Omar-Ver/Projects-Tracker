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

async function request(method, path, body, { form = false } = {}) {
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
  try {
    res = await fetch(BASE + path, opts)
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection or ask IT whether the application is running.')
  }
  const text = await res.text()
  const data = text ? safeJson(text) : null
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/login')) onUnauthorized()
    throw new ApiError(res.status, data?.message || `Request failed (${res.status})`, data?.fieldErrors)
  }
  return data
}

function safeJson(t) {
  try { return JSON.parse(t) } catch { return t }
}

/** Downloads a file: GET `path`, or POST `body` as JSON when one is given (e.g. a report definition). */
/** Downloads a file; name (optional) overrides the server's file name (any language works this way). */
async function download(path, body, name) {
  const opts = { credentials: 'same-origin' }
  if (body !== undefined) {
    opts.method = 'POST'
    opts.headers = { 'Content-Type': 'application/json' }
    const token = csrfToken()
    if (token) opts.headers['X-XSRF-TOKEN'] = token
    opts.body = JSON.stringify(body)
  }
  const res = await fetch(BASE + path, opts)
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
  get: (p) => request('GET', p),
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
