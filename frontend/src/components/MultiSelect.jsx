// A drop-down where several options can be ticked, with a search box and Select all / Clear.
// Nothing ticked means "all" (the placeholder, e.g. "All projects").
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { scrolledAway } from './ui'

/**
 * options: [{ value, label }]. value: the ticked values (array). onChange(values).
 * allLabel: shown when nothing is ticked. noun: plural for the count ("3 projects").
 */
export default function MultiSelect({ options, value, onChange, allLabel = 'All', noun = 'selected', icon: Icon, ariaLabel }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    const scroll = () => { if (scrolledAway(box.current)) setOpen(false) }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc)
    window.addEventListener('scroll', scroll, true)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); window.removeEventListener('scroll', scroll, true) }
  }, [open])
  useEffect(() => { if (!open) setQ('') }, [open])

  const chosen = new Set(value.map(String))
  const shown = useMemo(() => options.filter((o) => !q || o.label.toLowerCase().includes(q.toLowerCase())), [options, q])
  const toggle = (v) => onChange(chosen.has(String(v)) ? value.filter((x) => String(x) !== String(v)) : [...value, v])
  const picked = options.filter((o) => chosen.has(String(o.value)))
  const text = picked.length === 0 ? allLabel : picked.length === 1 ? picked[0].label : `${picked.length} ${noun}`

  return (
    <div ref={box} className="relative">
      <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel} onClick={() => setOpen((o) => !o)}
        title={picked.map((o) => o.label).join(', ') || allLabel}
        className={`input flex w-full items-center gap-2 text-left ${picked.length ? 'border-indigo-400 font-medium dark:border-cyan-400/50' : ''}`}>
        {Icon && <Icon className={`h-4 w-4 shrink-0 ${picked.length ? 'text-indigo-500 dark:text-cyan-400' : 'text-slate-400'}`} />}
        <span className="min-w-0 flex-1 truncate">{text}</span>
        {picked.length > 0 && (
          <span role="button" tabIndex={-1} aria-label="Clear" className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-700"
            onClick={(e) => { e.stopPropagation(); onChange([]) }}><X className="h-3.5 w-3.5" /></span>
        )}
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        // under the top bar (z-30), above the rest of the page
        <div className="absolute z-[25] mt-1 w-full min-w-[16rem] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
          {options.length > 6 && (
            <div className="relative border-b border-slate-100 p-2 dark:border-slate-800">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input autoFocus className="input py-1.5 pl-7 text-sm" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}
          <div className="flex gap-3 border-b border-slate-100 px-3 py-1.5 text-xs dark:border-slate-800">
            <button type="button" className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              onClick={() => onChange([...new Set([...value, ...shown.map((o) => o.value)])])}>Select {q ? 'shown' : 'all'}</button>
            <button type="button" className="font-semibold text-slate-500 hover:underline" onClick={() => onChange([])}>Clear</button>
            <span className="ml-auto text-slate-400">{picked.length ? `${picked.length} chosen` : allLabel}</span>
          </div>
          <ul role="listbox" aria-multiselectable="true" className="max-h-64 overflow-y-auto py-1">
            {shown.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No matches</li>}
            {shown.map((o) => {
              const on = chosen.has(String(o.value))
              return (
                <li key={o.value} role="option" aria-selected={on}>
                  <button type="button" onClick={() => toggle(o.value)}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-[#4e5058]/30 ${on ? 'font-medium' : ''}`}>
                    <span className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${on ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 dark:border-slate-600'}`}>
                      {on && <Check className="h-3 w-3" />}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.hint && <span className="shrink-0 text-xs text-slate-400">{o.hint}</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
