import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Command, X, ChevronRight, UserPlus, CalendarClock, Briefcase, Moon, Sun, User, FileStack, Play } from 'lucide-react'
import { api, qs } from '../api'
import { useAuth, useSystem, useTheme, useToast } from '../context'
import { matchesPosId, posId } from '../format'
import { useDebounced } from './ui'

/**
 * Ctrl+K / ⌘K command palette: jump to a page, run a quick action, or find a person (employee directory search)
 * or a purchase order. Arrow keys move, Enter opens, Esc closes.
 */
export default function CommandPalette({ open, onClose, groups }) {
  const navigate = useNavigate()
  const { can } = useAuth()
  const { dark, toggle } = useTheme()
  const { date, refresh } = useSystem()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [people, setPeople] = useState([])
  const [pos, setPos] = useState(null)
  const [positions, setPositions] = useState([])
  const input = useRef(null)
  const list = useRef(null)
  const dq = useDebounced(q, 200)

  useEffect(() => {
    if (!open) return
    setQ(''); setActive(0); setPeople([])
    api.get('/api/purchase-orders').then(setPos).catch(() => setPos([]))
    api.get('/api/vacancies').then(setPositions).catch(() => setPositions([]))
  }, [open])

  useEffect(() => {
    if (!open || dq.trim().length < 2) { setPeople([]); return }
    const stop = new AbortController()   // typing on: the earlier search is stopped
    api.get('/api/employees' + qs({ q: dq.trim() }), { signal: stop.signal }).then((r) => setPeople(r.slice(0, 6))).catch(() => setPeople([]))
    return () => stop.abort()
  }, [dq, open])

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const match = (...xs) => !needle || xs.some((x) => x && String(x).toLowerCase().includes(needle))
    const pages = groups.flatMap((g) => g.items.map((n) => ({ key: 'p' + n.to, section: 'Pages', icon: n.icon, label: n.label, hint: g.label, run: () => navigate(n.to) })))
      .filter((i) => match(i.label, i.hint))
    const actions = [
      (can.emp.add || can.emp.fill) && { key: 'a-add', icon: UserPlus, label: 'Add candidate', run: () => navigate('/add') },
      { key: 'a-ren', icon: CalendarClock, label: 'Upcoming renewals', hint: 'Employees', run: () => navigate('/employees?tab=renewals') },
      { key: 'a-vac', icon: Briefcase, label: 'Opened positions', hint: 'Talent', run: () => navigate('/positions') },
      can.admin && date?.simulationAllowed && !date.simulated && { key: 'a-job', icon: Play, label: 'Run simulation job', run: async () => {
        try {
          const r = await api.post('/api/system/lifecycle/run')
          if (r.messages.length) r.messages.forEach((m) => toast.info('Status transition', m))
          else toast.success('Simulation job completed', 'No employees were due for a status change.')
          refresh()
        } catch (e) { toast.error('Job failed', e.message) }
      } },
      { key: 'a-theme', icon: dark ? Sun : Moon, label: dark ? 'Switch to light mode' : 'Switch to dark mode', run: toggle },
    ].filter(Boolean).map((a) => ({ ...a, section: 'Quick actions' })).filter((i) => match(i.label, i.hint))
    const emps = people.map((e) => ({
      key: 'e' + e.id, section: 'People', icon: User, label: e.fullName,
      hint: [e.employeeId, e.role, e.currentPoNumber].filter(Boolean).join(' · '), run: () => navigate(`/employees/${e.id}`),
    }))
    const orders = needle.length >= 2 ? (pos || []).filter((p) => match(p.poNumber, p.projectName)).slice(0, 5).map((p) => ({
      key: 'po' + p.id, section: 'Purchase orders', icon: FileStack, label: p.poNumber, mono: true,
      hint: [p.projectName, p.status].filter(Boolean).join(' · '), run: () => navigate('/purchase-orders' + qs({ po: p.poNumber })),
    })) : []
    // a position by its ID (POS-0063, #63)
    const slots = /^(#|pos[\s-]*)\d/.test(needle) ? positions.filter((v) => matchesPosId(v.id, needle)).slice(0, 5).map((v) => ({
      key: 'v' + v.id, section: 'Positions', icon: Briefcase, label: posId(v.id), mono: true,
      hint: [v.role, v.projectName, v.status.toLowerCase().replace('_', ' ')].filter(Boolean).join(' · '), run: () => navigate('/positions' + qs({ position: posId(v.id) })),
    })) : []
    // a number is most likely a PO number: list POs first
    return /^\d{4,}$/.test(needle) ? [...orders, ...emps, ...pages, ...actions] : [...slots, ...emps, ...orders, ...pages, ...actions]
  }, [q, groups, people, pos, positions, can, dark, navigate, toggle, date, refresh, toast])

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
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/60 px-4 pt-[16vh] backdrop-blur-sm print:hidden" onClick={onClose} onKeyDown={onKey}>
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#111214]" onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label="Search and commands">
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-4 dark:border-white/10">
          <Command size={16} className="shrink-0 text-cyan-500 dark:text-cyan-300" />
          <input ref={input} autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages, people, projects, or actions…"
            className="flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-500 dark:text-white" aria-label="Search"
            role="combobox" aria-expanded="true" aria-controls="cmdk-list" aria-activedescendant={items[active] ? `cmdk-${items[active].key}` : undefined} />
          <button onClick={onClose} className="text-slate-500 hover:text-slate-900 dark:hover:text-white" aria-label="Close"><X size={16} /></button>
        </div>
        <ul ref={list} id="cmdk-list" role="listbox" className="max-h-[52vh] overflow-y-auto p-3">
          {items.length === 0 && <li className="px-3 py-8 text-center text-[13px] text-slate-500">No matches for "{q}"</li>}
          {items.map((it, i) => {
            const header = it.section !== lastSection ? (lastSection = it.section) : null
            const Icon = it.icon
            return (
              <li key={it.key}>
                {header && <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-600">{header}</div>}
                <button id={`cmdk-${it.key}`} data-index={i} role="option" aria-selected={i === active}
                  onMouseMove={() => setActive(i)} onClick={() => choose(i)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] transition ${i === active ? 'bg-cyan-400/10 text-cyan-800 dark:text-cyan-100' : 'text-slate-600 dark:text-slate-300'}`}>
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-cyan-600 dark:bg-white/[.05] dark:text-cyan-200"><Icon size={15} /></span>
                  <span className={`truncate ${it.mono ? 'font-mono' : ''}`}>{it.label}</span>
                  {it.hint && <span className="ml-auto truncate pl-3 text-xs text-slate-500">{it.hint}</span>}
                  <ChevronRight size={15} className={`shrink-0 text-slate-400 dark:text-slate-600 ${it.hint ? '' : 'ml-auto'}`} />
                </button>
              </li>
            )
          })}
        </ul>
        <div className="flex items-center gap-4 border-t border-slate-200 px-4 py-2 text-[11px] text-slate-500 dark:border-white/10">
          <span><kbd className="font-mono">↑ ↓</kbd> move</span><span><kbd className="font-mono">Enter</kbd> open</span><span><kbd className="font-mono">Esc</kbd> close</span><span className="ml-auto">Type 2+ letters to search people and POs</span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
