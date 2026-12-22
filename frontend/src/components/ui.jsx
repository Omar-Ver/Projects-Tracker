import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Loader2, AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Check, Search, MoreHorizontal } from 'lucide-react'

const STATUS_LABEL = { WAITING_TO_JOIN: 'Waiting to join', ON_HOLD: 'On hold', CONTRACT_ENDING: 'Contract ending', CONTRACT_ENDED: 'Contract ended', DROPPED: 'Dropped' }
/** A candidate's badge status: a contract that was not renewed shows as Contract ending / ended (still counted with the resigned). */
export const employeeStatus = (e) => (e?.exitType === 'DROPPED' && e.status === 'RESIGNED' ? 'DROPPED' : e?.exitType === 'CONTRACT_END' && (e.status === 'RESIGNING' || e.status === 'RESIGNED') ? (e.status === 'RESIGNED' ? 'CONTRACT_ENDED' : 'CONTRACT_ENDING') : e?.status)
const STATUS = {
  WAITING_TO_JOIN: 'bg-sky-100 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-500/30',
  HIRED: 'bg-emerald-100 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30',
  RESIGNING: 'bg-amber-100 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/30',
  RESIGNED: 'bg-slate-200 text-slate-700 ring-slate-500/20 dark:bg-slate-700/40 dark:text-slate-300 dark:ring-slate-500/30',
  CONTRACT_ENDING: 'bg-orange-100 text-orange-800 ring-orange-600/20 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-500/30',
  CONTRACT_ENDED: 'bg-stone-200 text-stone-700 ring-stone-500/20 dark:bg-stone-700/40 dark:text-stone-300 dark:ring-stone-500/30',
  DROPPED: 'bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30',
  OPEN: 'bg-sky-100 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-500/30',
  ON_HOLD: 'bg-violet-100 text-violet-700 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30',
  FILLED: 'bg-emerald-100 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30',
  CANCELLED: 'bg-rose-100 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-400 dark:ring-rose-500/30',
  ACTIVE: 'bg-emerald-100 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30',
  ENDED: 'bg-orange-100 text-orange-800 ring-orange-600/20 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-500/30',
  CLOSED: 'bg-slate-200 text-slate-700 ring-slate-500/20 dark:bg-slate-700/40 dark:text-slate-300 dark:ring-slate-500/30',
  VACANT: 'bg-sky-100 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-500/30',
}

export function StatusBadge({ status, className = '', title }) {
  const label = STATUS_LABEL[status] || (status ? status.charAt(0) + status.slice(1).toLowerCase() : '—')
  return (
    <span title={title} className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5 ring-1 ring-inset ${STATUS[status] || STATUS.CLOSED} ${className}`}>
      {label}
    </span>
  )
}

export function PageHeader({ title, subtitle, actions, eyebrow }) {
  return (
    <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <div className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] text-cyan-600 dark:text-cyan-300/80"><span className="h-px w-5 bg-cyan-400" />{eyebrow}</div>}
        <h1 className="text-[22px] font-semibold tracking-tight text-slate-900 dark:text-white sm:text-[25px]">{title}</h1>
        {subtitle && <p className="mt-1 text-[13px] text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 print:hidden">{actions}</div>}
    </div>
  )
}

export function KpiCard({ icon: Icon, label, value, unit, title, hint, tone = 'indigo' }) {
  const tones = {
    indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400',
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400',
    sky: 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400',
    violet: 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400',
    slate: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  }
  return (
    <div className="card flex min-w-0 flex-col p-4" title={title}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-xs font-semibold uppercase leading-5 tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
        {Icon && <span className={`shrink-0 rounded-lg p-1.5 ${tones[tone]}`}><Icon className="h-4 w-4" /></span>}
      </div>
      <p className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-1.5 font-bold tabular-nums leading-tight tracking-tight">
        {unit && <span className="text-xs font-semibold text-slate-400">{unit}</span>}
        <span className="min-w-0 break-words text-xl sm:text-2xl">{value}</span>
      </p>
      {hint && <p className="mt-auto pt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  )
}

export function Field({ label, error, hint, children, required, className = '' }) {
  return (
    <div className={className}>
      {label && (
        <label className="label">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</p>
      ) : null}
    </div>
  )
}

/**
 * Phones and tablets: while a pop-up is open the page behind it stays still, so a swipe scrolls the pop-up's list
 * and not the (long) page under it. Counted, so a pop-up opened from another one doesn't unlock the page early.
 * Wider screens keep their scrollbar (hiding it would make the page jump sideways).
 */
let scrollLocks = 0
export function useScrollLock(on) {
  useEffect(() => {
    if (!on || !window.matchMedia('(max-width: 1023px)').matches) return
    const root = document.documentElement
    if (scrollLocks++ === 0) { root.style.overflow = 'hidden'; document.body.style.overflow = 'hidden' }
    return () => { if (--scrollLocks === 0) { root.style.overflow = ''; document.body.style.overflow = '' } }
  }, [on])
}

export function Modal({ open, onClose, title, children, footer, width = 'max-w-lg', animateExit = false }) {
  // every pop-up eases in; with animateExit it also eases out (only where its content stays valid while closing)
  const [shown, setShown] = useState(open)
  const [leaving, setLeaving] = useState(false)
  const wasOpen = useRef(open)
  useEffect(() => {
    if (open) { wasOpen.current = true; setShown(true); setLeaving(false); return undefined }
    // only a pop-up that was actually open eases out; one that starts closed must not flash its closing animation
    if (!animateExit || !wasOpen.current) { setShown(false); return undefined }
    wasOpen.current = false
    setLeaving(true)
    const t = setTimeout(() => { setShown(false); setLeaving(false) }, 180)
    return () => clearTimeout(t)
  }, [open, animateExit])
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  useScrollLock(open)
  if (!open && !(animateExit && (shown || leaving))) return null
  // rendered at the end of <body> so a blurred or transformed parent (e.g. the top bar) can't displace it
  // phones: a sheet from the bottom, full width; title and buttons stay put while the content scrolls
  return createPortal(
    <div className={`fixed inset-0 z-50 flex items-end justify-center print:hidden sm:items-center sm:p-4 ${!open ? 'modal-leaving pointer-events-none' : ''}`}>
      <div className="modal-backdrop absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={onClose} />
      <div className={`modal-card card relative z-10 flex w-full ${width} max-h-[92dvh] flex-col overflow-hidden rounded-b-none sm:max-h-[90vh] sm:rounded-b-2xl`} role="dialog" aria-modal="true">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800 sm:px-5 sm:py-4">
          <h2 className="min-w-0 break-words text-base font-semibold">{title}</h2>
          <button onClick={onClose} className="btn-ghost -mr-2 shrink-0 p-1.5" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        {/* overflow-x-hidden: a stray wide row can never turn the whole sheet into a sideways-dragging page */}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-4 sm:px-5">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-800 sm:px-5 sm:pb-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/**
 * Copy text to the clipboard. Works on the plain-http office address too (http://<PC>:8090), where browsers
 * don't offer navigator.clipboard; throws with a readable message if the browser refuses both ways.
 */
export async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(text); return } catch { /* blocked: fall back below */ }
  }
  const focused = document.activeElement
  const t = document.createElement('textarea')
  t.value = text
  t.setAttribute('readonly', '')
  t.setAttribute('aria-hidden', 'true')
  Object.assign(t.style, { position: 'fixed', top: '0', left: '0', opacity: '0', pointerEvents: 'none' })
  document.body.appendChild(t)
  t.select()
  t.setSelectionRange(0, text.length)
  let ok = false
  try { ok = document.execCommand('copy') } finally { t.remove(); focused?.focus?.() }
  if (!ok) throw new Error('Your browser blocked copying. Select the text and press Ctrl+C.')
}

export function Spinner({ className = 'h-5 w-5' }) {
  return <Loader2 className={`animate-spin ${className}`} />
}

export function Empty({ icon: Icon, title, children }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {Icon && <Icon className="h-10 w-10 text-slate-300 dark:text-slate-600" />}
      <p className="mt-3 text-sm font-semibold">{title}</p>
      {children && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{children}</p>}
    </div>
  )
}

export function ProgressBar({ value, max = 100, tone = 'bg-indigo-500' }) {
  const pct = Math.max(0, Math.min(100, max ? (value / max) * 100 : 0))
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function Tabs({ tabs, active, onChange }) {
  return (
    <div className="flex w-full flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-transparent dark:bg-surface-card sm:inline-flex sm:w-auto sm:p-1.5">
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={`min-h-[2.5rem] flex-1 whitespace-nowrap rounded-lg border px-2.5 py-2 text-[13px] font-semibold transition sm:min-h-0 sm:flex-none sm:px-3 ${
            active === t.key
              ? 'border-transparent bg-white text-slate-900 shadow-sm dark:bg-[#404249] dark:text-white dark:shadow-none'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-[#949ba4] dark:hover:bg-[#4e5058]/30 dark:hover:text-[#dbdee1]'
          }`}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 rounded-full bg-slate-200 px-1.5 text-xs dark:bg-slate-800">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

/**
 * Confirmation dialog for destructive actions. With `requireText`, the user must type it
 * (e.g. the employee ID) before the confirm button unlocks.
 */
export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel = 'Delete', danger = true, requireText, busy }) {
  const [typed, setTyped] = useState('')
  useEffect(() => { if (open) setTyped('') }, [open])
  const locked = requireText && typed.trim().toUpperCase() !== requireText.toUpperCase()
  return (
    <Modal open={open} onClose={onClose} title={title}
      footer={<>
        <button className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button className={danger ? 'btn-danger' : 'btn-primary'} disabled={busy || locked} onClick={onConfirm}>
          {busy && <Spinner className="h-4 w-4" />}{confirmLabel}
        </button>
      </>}>
      <div className="flex gap-3">
        {danger && <AlertTriangle className="h-6 w-6 shrink-0 text-rose-500" />}
        <div className="min-w-0 flex-1 space-y-2 text-sm text-slate-600 dark:text-slate-300">
          {children}
          {requireText && (
            <div className="pt-2">
              <label className="label">Type <span className="font-mono normal-case text-slate-900 dark:text-white">{requireText}</span> to confirm</label>
              <input className="input" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

/** On/off switch with a label and description. */
export function Toggle({ checked, onChange, label, description, disabled }) {
  return (
    <label className={`flex items-start gap-3 ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
      <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition ${checked ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </button>
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {description && <span className="block text-xs text-slate-500 dark:text-slate-400">{description}</span>}
      </span>
    </label>
  )
}

/** Small square icon button for table rows. */
export function IconButton({ icon: Icon, label, onClick, danger, disabled }) {
  return (
    <button type="button" title={label} aria-label={label} disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick?.(e) }}
      className={`rounded-lg p-2.5 transition disabled:opacity-40 sm:p-1.5 ${danger
        ? 'text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/10'
        : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'}`}>
      <Icon className="h-4 w-4" />
    </button>
  )
}

/**
 * useState that is remembered for this browser tab (sessionStorage): a page's filters are still set when you come
 * back to it, e.g. from a profile, until you change them. Closing the tab forgets them.
 */
export function useKept(key, initial) {
  const k = `kept:${key}`
  const [v, setV] = useState(() => {
    try { const s = sessionStorage.getItem(k); return s == null ? initial : JSON.parse(s) } catch { return initial }
  })
  useEffect(() => {
    try { sessionStorage.setItem(k, JSON.stringify(v)) } catch { /* storage full or blocked: just not kept */ }
  }, [k, v])
  return [v, setV]
}

/** useState kept in this browser for good (localStorage): a preference such as how many rows a page shows. */
export function usePref(key, initial) {
  const k = `pref:${key}`
  const [v, setV] = useState(() => {
    try { const s = localStorage.getItem(k); return s == null ? initial : JSON.parse(s) } catch { return initial }
  })
  useEffect(() => {
    try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* blocked: just not kept */ }
  }, [k, v])
  return [v, setV]
}

export const PAGE_SIZES = [10, 20, 50, 100]

/**
 * Pages over a list that is already searched, filtered and sorted. The page size is the user's preference (kept in
 * this browser); the page goes back to 1 whenever `signature` changes (a new search or filter), so results found
 * anywhere in the list show from the first page. The page is remembered for this tab while the filters stay the same.
 */
export function usePaged(rows, key, signature) {
  const [size, setSize] = usePref(`pageSize:${key}`, 20)
  const [kept, setKept] = useKept(`page:${key}`, { sig: signature, page: 1 })
  const total = rows ? rows.length : 0
  const pages = Math.max(1, Math.ceil(total / size))
  const page = Math.min(kept.sig === signature ? kept.page : 1, pages)
  const setPage = (p) => setKept({ sig: signature, page: Math.max(1, Math.min(pages, p)) })
  const from = (page - 1) * size
  return {
    pageRows: rows ? rows.slice(from, from + size) : rows, page, pages, size, total, from,
    setPage, setSize: (n) => { setSize(n); setKept({ sig: signature, page: 1 }) },
  }
}

/** The page numbers to show: first, last, the current one and its neighbours, with gaps as "…". */
function pageList(page, pages) {
  const want = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages))
  const out = []
  ;[...want].sort((a, b) => a - b).forEach((p, i, all) => { if (i && p - all[i - 1] > 1) out.push('…' + p); out.push(p) })
  return out
}

/** "Showing 21–40 of 197", the per-page choice and the page buttons, under a paged list. */
export function Pager({ paged, noun = 'rows', className = '' }) {
  const { page, pages, size, total, from, setPage, setSize } = paged
  if (!total) return null
  const btn = 'inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-sm tabular-nums transition disabled:cursor-not-allowed disabled:opacity-40'
  return (
    <nav className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-slate-500 dark:text-slate-400 ${className}`} aria-label="Pages">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="tabular-nums">Showing <b className="text-slate-700 dark:text-slate-200">{from + 1}–{Math.min(from + size, total)}</b> of {total} {noun}</span>
        <label className="inline-flex items-center gap-1.5">
          <span className="text-xs">Per page</span>
          <select className="input h-8 w-auto py-0 pl-2 text-sm" value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Rows per page">
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>
      {pages > 1 && (
        <div className="flex items-center gap-1">
          <button type="button" className={`${btn} hover:bg-slate-100 dark:hover:bg-white/5`} disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
          {pageList(page, pages).map((p) => typeof p === 'string'
            ? <span key={p} className="px-1 text-slate-400">…</span>
            : <button key={p} type="button" onClick={() => setPage(p)} aria-current={p === page ? 'page' : undefined}
                className={`${btn} ${p === page ? 'bg-indigo-600 font-semibold text-white dark:bg-cyan-500 dark:text-slate-950' : 'hover:bg-slate-100 dark:hover:bg-white/5'}`}>{p}</button>)}
          <button type="button" className={`${btn} hover:bg-slate-100 dark:hover:bg-white/5`} disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
        </div>
      )}
    </nav>
  )
}

/* ---------- Skeletons: placeholders in the shape of what is loading, so the page doesn't jump when it arrives ---------- */

/** One grey shimmering block; size it with classes (h-4 w-32, rounded-full...). */
export function Skeleton({ className = '' }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />
}

/** A few lines of text: the last one shorter, like a paragraph. */
export function SkeletonText({ lines = 3, className = '' }) {
  return (
    <div className={`space-y-2.5 ${className}`} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => <Skeleton key={i} className={`h-3.5 ${i === lines - 1 && lines > 1 ? 'w-3/5' : 'w-full'}`} />)}
    </div>
  )
}

/** A table that is loading: a header and rows of cells; the first cell looks like an avatar + name. */
export function TableSkeleton({ rows = 8, cols = 5, header = true, className = '' }) {
  return (
    <div className={className} role="status" aria-label="Loading">
      {header && <div className="hidden gap-4 border-b border-slate-100 px-4 py-3 dark:border-slate-800 md:grid" style={{ gridTemplateColumns: `2fr repeat(${cols - 1}, 1fr)` }}>
        {Array.from({ length: cols }, (_, i) => <Skeleton key={i} className="h-3 w-2/3" />)}
      </div>}
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="grid items-center gap-4 border-b border-slate-100 px-4 py-3.5 last:border-0 dark:border-slate-800/70 md:[grid-template-columns:var(--cols)]"
          style={{ '--cols': `2fr repeat(${cols - 1}, 1fr)` }}>
          <div className="flex items-center gap-3">
            <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-3.5 w-3/4" /><Skeleton className="h-3 w-1/2" /></div>
          </div>
          {Array.from({ length: cols - 1 }, (_, c) => <Skeleton key={c} className={`hidden h-3.5 md:block ${c % 2 ? 'w-1/2' : 'w-3/4'}`} />)}
        </div>
      ))}
      <span className="sr-only">Loading…</span>
    </div>
  )
}

/** A card that is loading: a heading and a few lines. */
export function CardSkeleton({ lines = 3, className = '' }) {
  return (
    <div className={`card p-5 ${className}`} role="status" aria-label="Loading">
      <Skeleton className="mb-4 h-4 w-40" />
      <SkeletonText lines={lines} />
    </div>
  )
}

/** A section inside a card that is loading (history, rewards, notes...): just lines, no card around them. */
export function SectionSkeleton({ lines = 3, className = '' }) {
  return <div className={`py-1 ${className}`} role="status" aria-label="Loading"><SkeletonText lines={lines} /></div>
}

/** A whole page that is loading (opening a page for the first time): title, figures, then a list. */
export function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading page">
      <div className="mb-5 space-y-2.5">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-3.5 w-full max-w-md" />
      </div>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="card space-y-3 p-4"><Skeleton className="h-3 w-20" /><Skeleton className="h-6 w-24" /></div>
        ))}
      </div>
      <div className="card overflow-hidden"><TableSkeleton rows={6} /></div>
    </div>
  )
}

/** Debounce a changing value (used for reactive search + real-time duplicate checks). */
export function useDebounced(value, delay = 350) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return v
}

/** The button of an open list went under the top bar or off the screen while scrolling: the list closes (not inside a dialog, which has its own scrolling). */
export function scrolledAway(el) {
  if (!el || el.closest('[role="dialog"]')) return false
  const r = el.getBoundingClientRect()
  return r.bottom <= (document.getElementById('top-bar')?.getBoundingClientRect().bottom ?? 0) || r.top >= window.innerHeight
}

/**
 * Dropdown with checkboxes. value: array of selected option values; options: [{ value, label, hint? }].
 * Shows "All …" when nothing is selected; a search box appears for long lists.
 */
export function MultiSelect({ value = [], onChange, options, allLabel = 'All', label, className = '' }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef(null)
  const pop = useRef(null)
  const [pos, setPos] = useState(null)
  // The list is rendered at the end of <body> (fixed, under the button) so no card or panel can cover it.
  useEffect(() => {
    if (!open) return
    const place = () => {
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      const below = window.innerHeight - r.bottom - 8, above = r.top - 8
      const up = below < 260 && above > below
      setPos({ left: Math.min(r.left, window.innerWidth - Math.max(r.width, 224) - 8), width: Math.max(r.width, 224),
        ...(up ? { bottom: window.innerHeight - r.top + 4, maxH: Math.min(360, above) } : { top: r.bottom + 4, maxH: Math.min(360, below) }) })
    }
    place()
    const close = (e) => { if (!ref.current?.contains(e.target) && !pop.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    const scroll = () => (scrolledAway(ref.current) ? setOpen(false) : place())
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc)
      window.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', place)
    }
  }, [open])
  const toggle = (v) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])
  const shown = options.filter((o) => !q || `${o.label} ${o.hint || ''}`.toLowerCase().includes(q.toLowerCase()))
  const summary = value.length === 0 ? allLabel
    : value.length === 1 ? (options.find((o) => o.value === value[0])?.label ?? value[0])
      : `${value.length} selected`
  return (
    <div ref={ref} className={`relative ${className}`}>
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className={`input flex items-center gap-2 text-left ${value.length ? 'border-indigo-400 ring-1 ring-indigo-400/40' : ''}`}>
        <span className="min-w-0 flex-1 truncate">{summary}</span>
        {value.length > 0 && (
          <span role="button" tabIndex={-1} className="rounded p-0.5 text-slate-400 hover:text-slate-700" title="Clear"
            onClick={(e) => { e.stopPropagation(); onChange([]) }}><X className="h-3.5 w-3.5" /></span>
        )}
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </button>
      {open && pos && createPortal(
        <div ref={pop} role="listbox" aria-label={label}
          className="fixed z-[80] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-white/10 dark:bg-[#111214]"
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }}>
          {options.length > 8 && (
            <div className="relative p-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input autoFocus className="input h-8 pl-7 text-xs" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {shown.map((o) => {
              const on = value.includes(o.value)
              return (
                <button key={o.value} type="button" onClick={() => toggle(o.value)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800">
                  <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 dark:border-slate-600'}`}>
                    {on && <Check className="h-3 w-3" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {o.hint && <span className="shrink-0 text-xs text-slate-400">{o.hint}</span>}
                </button>
              )
            })}
            {shown.length === 0 && <p className="px-2 py-3 text-center text-xs text-slate-500">No matches</p>}
          </div>
          {value.length > 0 && (
            <button type="button" onClick={() => onChange([])} className="mt-1 w-full border-t border-slate-100 px-2 py-1.5 text-left text-xs font-semibold text-indigo-600 dark:border-slate-800">Clear selection</button>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}

/**
 * A "⋯" button opening a short list of actions (kept off the row until needed). Items: { label, icon, onClick, to, title, danger }.
 * The list is rendered at the end of <body>, under (or above) the button, so table cells and cards can't clip it.
 */
export function ActionMenu({ items, label = 'More actions', className = '' }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const ref = useRef(null)
  const pop = useRef(null)
  const list = items.filter(Boolean)
  useEffect(() => {
    if (!open) return
    const place = () => {
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      const w = 216, below = window.innerHeight - r.bottom
      setPos({ left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)), width: w, ...(below < 220 ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) })
    }
    place()
    const close = (e) => { if (!ref.current?.contains(e.target) && !pop.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    const scroll = () => (scrolledAway(ref.current) ? setOpen(false) : place())
    window.addEventListener('scroll', scroll, true); window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc)
      window.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', place)
    }
  }, [open])
  if (!list.length) return null
  const itemCls = (danger) => `flex w-full items-center gap-2 min-h-[2.75rem] rounded-md px-2.5 py-2 text-left sm:min-h-0 text-sm ${danger ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-200'} hover:bg-slate-100 dark:hover:bg-[#4e5058]/30`
  return (
    <>
      <button ref={ref} type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className={`btn-secondary px-2 py-1 text-xs ${className}`}><MoreHorizontal className="h-4 w-4" /></button>
      {open && pos && createPortal(
        <div ref={pop} role="menu" className="fixed z-[80] rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-white/10 dark:bg-[#111214]"
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}>
          {list.map(({ label: l, icon: Icon, onClick, to, title, danger }) => to
            ? <a key={l} role="menuitem" href={to} title={title} className={itemCls(danger)} onClick={(e) => { e.preventDefault(); setOpen(false); onClick?.(to) }}>{Icon && <Icon className="h-4 w-4 shrink-0" />}{l}</a>
            : <button key={l} role="menuitem" type="button" title={title} className={itemCls(danger)} onClick={() => { setOpen(false); onClick() }}>{Icon && <Icon className="h-4 w-4 shrink-0" />}{l}</button>)}
        </div>, document.body)}
    </>
  )
}
