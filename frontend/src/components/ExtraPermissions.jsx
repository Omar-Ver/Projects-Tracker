// Permissions given to one person on top of their role. Fuchsia is used for these and nothing else in the app.
import { useState } from 'react'
import { ChevronDown, CirclePlus, X } from 'lucide-react'

export const EXTRA_TEXT = 'text-fuchsia-700 dark:text-fuchsia-300'
const PILL = 'bg-fuchsia-50 text-fuchsia-700 ring-1 ring-inset ring-fuchsia-600/25 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:ring-fuchsia-400/30'

/** "+2 extra permissions", beside someone's role. */
export function ExtraBadge({ count, title, className = '' }) {
  if (!count) return null
  return (
    <span title={title || 'Given to this person on top of their role'} className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${PILL} ${className}`}>
      <CirclePlus className="h-3 w-3" />{count} extra permission{count === 1 ? '' : 's'}
    </span>
  )
}

/** One extra permission by name; onRemove shows an × (while editing). */
export function ExtraChip({ label, onRemove }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ${PILL}`}>
      <CirclePlus className="h-3 w-3 shrink-0" />{label}
      {onRemove && <button type="button" onClick={onRemove} className="-mr-1 rounded p-0.5 hover:bg-fuchsia-100 dark:hover:bg-fuchsia-500/20" aria-label={`Remove ${label}`}><X className="h-3 w-3" /></button>}
    </span>
  )
}

/** Edit user: the extras as chips, and (opened) the permissions the role doesn't give, to tick. children = the picker. */
export function ExtraEditor({ items, onRemove, error, children }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="rounded-xl border border-fuchsia-200 p-3 dark:border-fuchsia-400/25">
      <div className="flex flex-wrap items-center gap-2">
        <p className={`text-sm font-semibold ${EXTRA_TEXT}`}>Extra permissions</p>
        <p className="min-w-0 flex-1 text-xs text-slate-500">Only for this person, on top of their role</p>
        <button type="button" className={`inline-flex min-h-[2rem] items-center gap-1 text-xs font-semibold hover:underline ${EXTRA_TEXT}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Hide the list' : 'Add or change'}<ChevronDown className={`h-3.5 w-3.5 transition ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {items.map((p) => <ExtraChip key={p.key} label={p.label} onRemove={() => onRemove(p.key)} />)}
        {!items.length && <span className="text-xs text-slate-500">None: they have exactly what their role gives.</span>}
      </div>
      {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
      {open && <div className="mt-3 border-t border-fuchsia-100 pt-3 dark:border-fuchsia-400/15">{children}</div>}
    </section>
  )
}
