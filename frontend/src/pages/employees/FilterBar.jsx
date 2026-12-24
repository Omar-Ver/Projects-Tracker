// The top of the Employees and Opened Positions lists: status tabs with counts, then search, Filters and sort on one line,
// and the filters in use as tags. Everything else a list can be narrowed by lives in the Filters panel.
import { useEffect, useRef, useState } from 'react'
import { FilterX, SlidersHorizontal, X } from 'lucide-react'

/**
 * tabs: [{ key, label, count, dot? }]; statuses: the ticked keys (none = all). total: the count of "All".
 * search / sort / action: what goes on the tools line. searching: something is typed; onReset: clear the search, the status and the filters. active: [{ key, label, value, clear }]. children: the panel's groups.
 */
export function FilterBar({ tabs, total, statuses, onStatuses, search, sort, action, active, onClear, searching, onReset, children }) {
  const all = !statuses.length || statuses.length === tabs.length
  const toggle = (k) => onStatuses(statuses.includes(k) ? statuses.filter((x) => x !== k) : [...statuses, k])
  const tab = (key, label, count, on, onClick, dot) => (
    <button key={key} type="button" aria-pressed={on} onClick={onClick}
      className={`-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 pb-2.5 pt-3 text-sm font-semibold transition ${on
        ? 'border-indigo-600 text-indigo-700 dark:border-cyan-400 dark:text-cyan-300' : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'}`}>
      {dot && <span className={`h-2 w-2 rounded-full ${dot}`} />}{label}
      <span className={`rounded-full px-1.5 text-xs tabular-nums leading-5 ${on ? 'bg-indigo-50 dark:bg-cyan-400/15' : 'bg-slate-100 dark:bg-white/[0.08]'}`}>{count ?? '–'}</span>
    </button>
  )
  return (
    <div className="border-b border-slate-200 dark:border-slate-800">
      <div className="flex">
        <div role="group" aria-label="Status (pick one or several)" title="Pick one or several"
          className="flex min-w-0 flex-1 gap-1 overflow-x-auto border-b border-slate-200 px-3 [scrollbar-width:none] dark:border-slate-800 [&::-webkit-scrollbar]:hidden">
          {tab('', 'All', total, all, () => onStatuses([]))}
          {tabs.map((t) => tab(t.key, t.label, t.count, !all && statuses.includes(t.key), () => toggle(t.key), t.dot))}
        </div>
        {/* here it takes no room from the search box; on a phone only its icon shows */}
        {(searching || !all || active.length > 0) && (
          <div className="flex shrink-0 items-center border-b border-slate-200 pl-1 pr-3 dark:border-slate-800">
            <button type="button" onClick={onReset} aria-label="Clear all" title="Clear the search, the status and all filters"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-semibold text-indigo-600 hover:bg-indigo-50 dark:text-cyan-300 dark:hover:bg-cyan-400/10">
              <FilterX className="h-4 w-4" /><span className="hidden sm:inline">Clear all</span>
            </button>
          </div>
        )}
      </div>
      <div className="relative flex flex-wrap items-center gap-2 p-4 md:flex-nowrap">
        <div className="w-full min-w-0 md:w-auto md:flex-1">{search}</div>
        <FiltersButton active={active} onClear={onClear}>{children}</FiltersButton>
        <div className="min-w-0 flex-1 md:w-52 md:flex-none">{sort}</div>
        {action}
      </div>
      <FilterTags active={active} onClear={onClear} clearLabel="Clear filters" className="-mt-1 px-4 pb-4" />
    </div>
  )
}

/** The Filters button and its panel (placed under the nearest positioned parent; place: where exactly). active: the filters in use; children: the panel's groups. */
export function FiltersButton({ active, onClear, place = 'inset-x-4 -mt-2', children }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const button = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const close = (e) => { if (!box.current?.contains(e.target) && !e.target.closest?.('[role="listbox"]')) setOpen(false) }
    // Esc closes a drop-down inside the panel first, then the panel
    const esc = (e) => { if (e.key === 'Escape' && !document.querySelector('[role="listbox"]')) { setOpen(false); button.current?.focus() } }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div ref={box} className="flex-1 md:flex-none">
      <button ref={button} type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((o) => !o)}
        className={`btn-secondary w-full justify-center whitespace-nowrap ${active.length || open ? '!border-indigo-400 !bg-indigo-50 !text-indigo-700 dark:!border-cyan-400/50 dark:!bg-cyan-400/10 dark:!text-cyan-300' : ''}`}>
        <SlidersHorizontal className="h-4 w-4" />Filters
        {active.length > 0 && <span className="rounded-full bg-indigo-600 px-1.5 text-xs leading-5 text-white">{active.length}</span>}
      </button>
      {open && (
        // under the top bar (z-30), above the rest of the page
        <div role="dialog" aria-label="Filters"
          className={`absolute top-full z-[24] rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-2xl dark:border-slate-700 dark:bg-surface-card md:left-auto md:w-[36rem] ${place}`}>
          <div className="space-y-4 divide-y divide-slate-200 dark:divide-slate-700/70 [&>*+*]:pt-4">{children}</div>
          <div className="mt-4 flex items-center justify-between gap-3">
            <button type="button" disabled={!active.length} onClick={onClear} className="text-sm font-semibold text-indigo-600 hover:underline disabled:opacity-40 disabled:no-underline dark:text-cyan-300">Clear all</button>
            <button type="button" className="btn-primary" onClick={() => { setOpen(false); button.current?.focus() }}>Done</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** The x at the end of a search box (its parent is positioned): empties it and leaves the cursor there. */
export function ClearText({ value, onClear }) {
  if (!value) return null
  return (
    <button type="button" aria-label="Clear the search" title="Clear the search"
      onClick={(e) => { e.currentTarget.parentElement.querySelector('input')?.focus(); onClear() }}
      className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-slate-100">
      <X className="h-4 w-4" />
    </button>
  )
}

/** The filters in use as tags, each removable. */
export function FilterTags({ active, onClear, clearLabel = 'Clear all', className = '' }) {
  if (!active.length) return null
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {active.map((a) => (
        <span key={a.key} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-lg bg-indigo-50 py-1 pl-2.5 pr-1 text-[13px] text-indigo-800 dark:bg-cyan-400/10 dark:text-cyan-200">
          <span className="truncate">{a.label}: <b className="font-semibold">{a.value}</b></span>
          <button type="button" onClick={a.clear} aria-label={`Remove the ${a.label.toLowerCase()} filter`} className="shrink-0 rounded p-1 hover:bg-indigo-100 dark:hover:bg-cyan-400/15"><X className="h-3.5 w-3.5" /></button>
        </span>
      ))}
      <button type="button" onClick={onClear} className="px-1 text-[13px] font-semibold text-indigo-600 hover:underline dark:text-cyan-300">{clearLabel}</button>
    </div>
  )
}

/** A titled group in the panel: its fields two by two. */
export function FilterGroup({ title, children }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  )
}

/** One field with its name above it. */
export function FilterField({ label, children, wide }) {
  return <div className={`min-w-0 ${wide ? 'sm:col-span-2' : ''}`}><p className="mb-1 text-xs text-slate-600 dark:text-slate-300">{label}</p>{children}</div>
}

/** "Developer, Tester" or "Developer +3". */
export const someOf = (list) => (list.length <= 2 ? list.join(', ') : `${list[0]} +${list.length - 1}`)
