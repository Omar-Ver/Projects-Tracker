import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Search, CornerDownLeft, UserPlus, CalendarClock, Briefcase, Moon, Sun, User, FileStack, ArrowRight } from 'lucide-react'
import { api, qs } from '../api'
import { useAuth, useTheme } from '../context'
import { useDebounced } from './ui'

/**
 * Ctrl+K / ⌘K command palette: jump to a page, run a quick action, or find a person (employee directory search)
 * or a purchase order. Arrow keys move, Enter opens, Esc closes.
 */
export default function CommandPalette({ open, onClose, groups }) {
  const navigate = useNavigate()
  const { can } = useAuth()
  const { dark, toggle } = useTheme()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [people, setPeople] = useState([])
  const [pos, setPos] = useState(null)
  const input = useRef(null)
  const list = useRef(null)
  const dq = useDebounced(q, 200)

  useEffect(() => {
    if (!open) return
    setQ(''); setActive(0); setPeople([])
    api.get('/api/purchase-orders').then(setPos).catch(() => setPos([]))
  }, [open])

  useEffect(() => {
    if (!open || dq.trim().length < 2) { setPeople([]); return }
    let alive = true
    api.get('/api/employees' + qs({ q: dq.trim() })).then((r) => alive && setPeople(r.slice(0, 6))).catch(() => alive && setPeople([]))
    return () => { alive = false }
  }, [dq, open])

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const match = (...xs) => !needle || xs.some((x) => x && String(x).toLowerCase().includes(needle))
    const pages = groups.flatMap((g) => g.items.map((n) => ({ key: 'p' + n.to, section: 'Pages', icon: n.icon, label: n.label, hint: g.label, run: () => navigate(n.to) })))
      .filter((i) => match(i.label, i.hint))
    const actions = [
      can.employees && { key: 'a-add', icon: UserPlus, label: 'Add candidate', run: () => navigate('/add') },
      { key: 'a-ren', icon: CalendarClock, label: 'Upcoming renewals', hint: 'Employees', run: () => navigate('/employees?tab=renewals') },
      { key: 'a-vac', icon: Briefcase, label: 'Vacant positions', hint: 'Employees', run: () => navigate('/employees?tab=vacancies') },
      { key: 'a-theme', icon: dark ? Sun : Moon, label: dark ? 'Switch to light mode' : 'Switch to dark mode', run: toggle },
    ].filter(Boolean).map((a) => ({ ...a, section: 'Actions' })).filter((i) => match(i.label, i.hint))
    const emps = people.map((e) => ({
      key: 'e' + e.id, section: 'People', icon: User, label: e.fullName,
      hint: [e.employeeId, e.role, e.currentPoNumber].filter(Boolean).join(' · '), run: () => navigate(`/employees/${e.id}`),
    }))
    const orders = needle.length >= 2 ? (pos || []).filter((p) => match(p.poNumber, p.projectName)).slice(0, 5).map((p) => ({
      key: 'po' + p.id, section: 'Purchase orders', icon: FileStack, label: p.poNumber, mono: true,
      hint: [p.projectName, p.status].filter(Boolean).join(' · '), run: () => navigate('/purchase-orders' + qs({ po: p.poNumber })),
    })) : []
    // a number is most likely a PO number: list POs first
    return /^\d{4,}$/.test(needle) ? [...orders, ...emps, ...pages, ...actions] : [...emps, ...orders, ...pages, ...actions]
  }, [q, groups, people, pos, can, dark, navigate, toggle])

  useEffect(() => { setActive(0) }, [q])
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null
  const choose = (i) => { const it = items[i]; if (!it) return; onClose(); it.run() }
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active) }
  }

  let lastSection = null
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[12vh] print:hidden" onKeyDown={onKey}>
      <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={onClose} />
      <div className="card relative z-10 w-full max-w-xl overflow-hidden !bg-white dark:!bg-[#0b1424]/95" role="dialog" aria-modal="true" aria-label="Search and commands">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 dark:border-white/[0.08]">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input ref={input} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people, POs, pages or actions…"
            className="h-14 w-full bg-transparent text-[15px] outline-none placeholder:text-slate-500" aria-label="Search"
            role="combobox" aria-expanded="true" aria-controls="cmdk-list" aria-activedescendant={items[active] ? `cmdk-${items[active].key}` : undefined} />
          <kbd className="rounded-md border border-slate-200 px-1.5 py-0.5 font-mono text-[11px] text-slate-500 dark:border-white/10">Esc</kbd>
        </div>
        <ul ref={list} id="cmdk-list" role="listbox" className="max-h-[52vh] overflow-y-auto p-2">
          {items.length === 0 && <li className="px-3 py-8 text-center text-sm text-slate-500">No matches for "{q}"</li>}
          {items.map((it, i) => {
            const header = it.section !== lastSection ? (lastSection = it.section) : null
            const Icon = it.icon
            return (
              <li key={it.key}>
                {header && <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{header}</p>}
                <button id={`cmdk-${it.key}`} data-index={i} role="option" aria-selected={i === active}
                  onMouseMove={() => setActive(i)} onClick={() => choose(i)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${i === active ? 'bg-cyan-500/10 text-slate-900 ring-1 ring-cyan-500/25 dark:text-white' : 'text-slate-600 dark:text-slate-300'}`}>
                  <Icon className={`h-4 w-4 shrink-0 ${i === active ? 'text-cyan-500' : 'text-slate-400'}`} />
                  <span className={`truncate font-medium ${it.mono ? 'font-mono' : ''}`}>{it.label}</span>
                  {it.hint && <span className="ml-auto truncate pl-3 text-xs text-slate-500">{it.hint}</span>}
                  {i === active && (it.hint ? <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-slate-400" /> : <ArrowRight className="ml-auto h-3.5 w-3.5 shrink-0 text-slate-400" />)}
                </button>
              </li>
            )
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-slate-200 px-4 py-2 text-[11px] text-slate-500 dark:border-white/[0.08]">
          <span><kbd className="font-mono">↑ ↓</kbd> move</span><span><kbd className="font-mono">Enter</kbd> open</span><span>Type 2+ letters to search people and POs</span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
