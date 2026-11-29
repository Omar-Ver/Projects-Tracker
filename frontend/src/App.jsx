import { useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import {
  LayoutDashboard, FolderKanban, FileStack, Users, FileText, ScrollText, ShieldCheck, Moon, Sun, Menu, X, LogOut, KeyRound, ChevronDown,
  Pin, Gift, ChevronsLeft, Code2, Search, ClipboardList, UserRoundCog, History,
} from 'lucide-react'
import { useAuth, useTheme } from './context'
import SystemDateBar from './components/SystemDateBar'
import { NotificationBell } from './components/ActionCenter'
import BrandMark from './components/BrandMark'
import { ChangePasswordModal, ForcePasswordChange } from './components/ChangePassword'
import { Spinner } from './components/ui'
import CommandPalette from './components/CommandPalette'
import Dashboard from './pages/Dashboard'
import Projects from './pages/Projects'
import PurchaseOrders from './pages/PurchaseOrders'
import Employees from './pages/Employees'
import EmployeeProfile from './pages/EmployeeProfile'
import AddCandidate from './pages/AddCandidate'
import Invoices from './pages/Invoices'
import Rewards from './pages/Rewards'
import Spocs from './pages/Spocs'
import AuditLog from './pages/AuditLog'
import Admin from './pages/Settings'
import Login from './pages/Login'

export const NAV_GROUPS = [
  { label: 'Operations', items: [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/projects', label: 'Projects', icon: FolderKanban },
    { to: '/purchase-orders', label: 'Purchase Orders', icon: ClipboardList },
  ] },
  { label: 'Talent', items: [
    { to: '/spocs', label: 'Project SPOC', icon: UserRoundCog },
    { to: '/employees', label: 'Employees | Candidates', icon: Users },
  ] },
  { label: 'Finance & System', items: [
    { to: '/invoices', label: 'Monthly Invoices', icon: FileText },
    { to: '/rewards', label: 'Rewards', icon: Gift },
    { to: '/audit', label: 'Audit Log', icon: History, needs: 'audit' },
    { to: '/admin', label: 'Admin & Permissions', icon: ShieldCheck, needs: 'admin' },
  ] },
]

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '')

export default function App() {
  const { loading, user } = useAuth()
  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner className="h-6 w-6 text-indigo-500" /></div>
  if (!user) return <Login />
  if (user.mustChangePassword) return <ForcePasswordChange />
  return <Shell />
}

/** Remembered per browser; storage can be unavailable (private mode), so every access is guarded. */
function usePinnedSidebar() {
  const [pinned, setPinned] = useState(() => {
    try { return localStorage.getItem('poms.sidebar.pinned') !== 'false' } catch { return true }
  })
  useEffect(() => {
    try { localStorage.setItem('poms.sidebar.pinned', String(pinned)) } catch { /* not remembered */ }
  }, [pinned])
  return [pinned, setPinned]
}

function Shell() {
  const { dark, toggle } = useTheme()
  const { can } = useAuth()
  const [open, setOpen] = useState(false)          // phone / tablet drawer
  const [pinned, setPinned] = usePinnedSidebar()   // desktop: pinned open, or minimized to icons
  const [peek, setPeek] = useState(false)          // desktop: minimized rail expanded while hovered
  const [paletteOpen, setPaletteOpen] = useState(false)
  const peekTimer = useRef(null)
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => !n.needs || can[n.needs]) })).filter((g) => g.items.length)
  const expanded = pinned || peek                   // desktop only; the drawer is always full width
  const compact = !expanded                         // desktop rail: icons only

  // Ctrl+B (Cmd+B on Mac) minimizes / pins the sidebar; Ctrl+K (Cmd+K) opens the command palette.
  useEffect(() => {
    const onKey = (e) => {
      const key = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && key === 'k') { e.preventDefault(); setPaletteOpen((o) => !o); return }
      if ((e.ctrlKey || e.metaKey) && key === 'b' && !e.target.closest?.('input, textarea, select, [contenteditable]')) {
        e.preventDefault(); setPinned((p) => !p); setPeek(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setPinned])

  const enter = () => { if (!pinned) { clearTimeout(peekTimer.current); peekTimer.current = setTimeout(() => setPeek(true), 150) } }
  const leave = () => { clearTimeout(peekTimer.current); setPeek(false) }
  const togglePin = () => { setPinned((p) => !p); setPeek(false) }
  const iconBtn = 'inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-cyan-400/40 hover:bg-cyan-400/10 hover:text-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-400/50 dark:border-white/[.09] dark:bg-white/[.035] dark:text-slate-400 dark:hover:text-cyan-200'

  return (
    <div className={`relative min-h-screen font-sans antialiased transition-[padding] duration-300 ${pinned ? 'lg:pl-[252px]' : 'lg:pl-[76px]'}`}>
      {/* Sidebar: fixed; minimizing pushes the workspace (padding above) rather than covering it */}
      <aside
        onMouseEnter={enter}
        onMouseLeave={leave}
        className={`fixed inset-y-0 left-0 z-40 flex w-[252px] flex-col border-r border-white/[.08] bg-[#09172a]/95 backdrop-blur-xl transition-[width,transform] duration-300 print:hidden lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        } ${expanded ? 'lg:w-[252px]' : 'lg:w-[76px]'} ${peek && !pinned ? 'lg:shadow-2xl lg:shadow-black/60' : ''}`}
      >
        <div className={`flex h-[68px] shrink-0 items-center border-b border-white/[.08] ${compact ? 'gap-3 px-5 lg:justify-center lg:px-3' : 'gap-3 px-5'}`}>
          <BrandMark subtitle="Workforce · POs · Invoices" onDark compact={compact} />
          <button className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X size={16} />
          </button>
          {expanded && (
            <button onClick={togglePin} className="ml-auto hidden text-slate-500 transition hover:text-cyan-200 lg:block"
              title={pinned ? 'Collapse sidebar (Ctrl+B)' : 'Keep sidebar open (Ctrl+B)'} aria-label={pinned ? 'Collapse sidebar' : 'Keep sidebar open'}>
              <Pin size={15} className={pinned ? '' : 'rotate-45'} />
            </button>
          )}
        </div>

        <nav className="flex-1 space-y-7 overflow-y-auto overflow-x-hidden px-3 py-6" aria-label="Main">
          {groups.map((g) => (
            <div key={g.label}>
              <div className={`mb-2 px-3 text-[9px] font-bold uppercase tracking-[.18em] text-slate-600 ${compact ? 'lg:hidden' : ''}`}>{g.label}</div>
              <div className="space-y-1">
                {g.items.map(({ to, label, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    onClick={() => { setOpen(false); setPeek(false) }}
                    title={compact ? label : undefined}
                    className={({ isActive }) =>
                      `group relative flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[12px] font-medium transition-all duration-200 ${compact ? 'lg:justify-center lg:gap-0 lg:px-0' : ''} ${
                        isActive
                          ? 'border border-cyan-300/10 bg-gradient-to-r from-cyan-400/[.16] to-blue-500/[.07] text-white shadow-[inset_0_0_18px_rgba(14,165,233,.08)]'
                          : 'border border-transparent text-slate-400 hover:bg-white/[.045] hover:text-slate-100'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute bottom-2 left-0 top-2 w-[2px] rounded-full bg-cyan-300 shadow-[0_0_10px_#00b4d8]" />}
                        <Icon size={16} className={`shrink-0 ${isActive ? 'text-cyan-200' : 'text-slate-500 group-hover:text-cyan-200'}`} />
                        <span className={`truncate ${compact ? 'lg:sr-only' : ''}`}>{label}</span>
                        {isActive && <span className={`ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-300 shadow-[0_0_8px_#00b4d8] ${compact ? 'lg:hidden' : ''}`} />}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/[.08] p-3">
          <button onClick={togglePin} className={`mb-2 hidden h-9 w-full items-center rounded-lg text-[11px] text-slate-500 transition hover:bg-white/[.04] hover:text-slate-200 lg:flex ${compact ? 'justify-center' : 'gap-3 px-3'}`}
            title={pinned ? 'Collapse sidebar (Ctrl+B)' : 'Keep sidebar open (Ctrl+B)'}>
            {pinned ? <ChevronsLeft size={14} /> : <Pin size={14} />}
            <span className={compact ? 'sr-only' : ''}>{pinned ? 'Collapse' : 'Keep open'}</span>
          </button>
          <a href="/swagger-ui.html" target="_blank" rel="noreferrer" title="API documentation"
            className={`flex items-center gap-2 px-3 py-2 text-[10px] text-slate-500 underline decoration-slate-700 underline-offset-4 transition hover:text-cyan-200 ${compact ? 'lg:justify-center lg:px-0' : ''}`}>
            <Code2 size={13} className="shrink-0" /><span className={compact ? 'lg:sr-only' : ''}>API Documentation</span>
            <span className={`ml-auto text-[9px] no-underline ${compact ? 'lg:hidden' : ''}`}>↗</span>
          </a>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden" onClick={() => setOpen(false)} />}

      {/* Utility strip */}
      <header className="sticky top-0 z-30 flex min-h-[68px] flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/85 px-4 py-3 backdrop-blur-xl dark:border-white/[.08] dark:bg-[#080f1d]/85 print:hidden sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <button onClick={() => setOpen(true)} className="mr-1 rounded-lg p-2 text-slate-400 hover:bg-white/5 hover:text-white lg:hidden" aria-label="Open menu"><Menu size={17} /></button>
          <SystemDateBar />
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => setPaletteOpen(true)} aria-keyshortcuts="Control+K Meta+K"
            className="hidden h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-[10px] text-slate-500 transition hover:border-cyan-300/30 hover:text-slate-800 dark:border-white/[.09] dark:bg-white/[.035] dark:hover:text-slate-200 xl:flex">
            <Search size={13} /> Search anything <kbd className="ml-3 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[9px] text-slate-500 dark:border-white/10 dark:bg-black/20 dark:text-slate-400">{IS_MAC ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <button className={`${iconBtn} xl:hidden`} onClick={() => setPaletteOpen(true)} aria-label="Search" title="Search"><Search size={16} /></button>
          <NotificationBell />
          <button onClick={toggle} className={`${iconBtn} hidden sm:inline-flex`} title={dark ? 'Switch to light mode' : 'Switch to dark mode'} aria-label="Toggle theme">
            {dark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <UserMenu />
        </div>
      </header>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} groups={groups} />

      <main className="relative mx-auto max-w-[1600px] px-4 py-5 sm:px-6 lg:px-8">
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/purchase-orders" element={<PurchaseOrders />} />
          <Route path="/employees" element={<Employees />} />
          <Route path="/employees/:id" element={<EmployeeProfile />} />
          <Route path="/add" element={can.employees ? <AddCandidate /> : <Navigate to="/employees" replace />} />
          <Route path="/invoices" element={<Invoices />} />
          <Route path="/rewards" element={<Rewards />} />
          <Route path="/spocs" element={<Spocs />} />
          <Route path="/audit" element={can.audit ? <AuditLog /> : <Navigate to="/dashboard" replace />} />
          <Route path="/admin" element={can.admin ? <Admin /> : <Navigate to="/dashboard" replace />} />
          <Route path="/settings" element={<Navigate to="/admin" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
        <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 pb-4 text-[9px] text-slate-500 dark:text-slate-600 print:hidden">
          <span>Advansys ESC · Workforce &amp; Purchase Order Management</span>
          <a href="/swagger-ui.html" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 transition hover:text-cyan-300"><Code2 size={12} /> API documentation <span>↗</span></a>
        </footer>
      </main>
    </div>
  )
}

function UserMenu() {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const [pwOpen, setPwOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const initials = user.fullName.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()
  return (
    <div className="relative" ref={ref}>
      <button className="ml-1 flex items-center gap-2 rounded-xl px-1.5 py-1 transition hover:bg-slate-100 dark:hover:bg-white/[.05]" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <span className="grid h-8 w-8 place-items-center rounded-full border border-cyan-300/15 bg-gradient-to-br from-[#183c60] to-[#10233c] text-[10px] font-bold text-cyan-100">{initials}</span>
        <span className="hidden text-left xl:block">
          <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">{user.fullName}</span>
          <span className="block text-[9px] text-slate-500">{user.roleLabel}</span>
        </span>
        <ChevronDown size={13} className="hidden text-slate-500 xl:block" />
      </button>
      {open && (
        <div className="card absolute right-0 mt-2 w-60 overflow-hidden p-1 shadow-lg" role="menu">
          <div className="px-3 py-2 xl:hidden">
            <p className="text-sm font-semibold">{user.fullName}</p>
            <p className="text-xs text-slate-500">{user.roleLabel}</p>
          </div>
          <p className="px-3 py-1.5 text-xs text-slate-500">Signed in as <span className="font-mono">{user.username}</span></p>
          <button className="btn-ghost w-full justify-start" role="menuitem" onClick={() => { setOpen(false); setPwOpen(true) }}><KeyRound className="h-4 w-4" />Change password</button>
          <button className="btn-ghost w-full justify-start text-rose-600 dark:text-rose-400" role="menuitem" onClick={logout}><LogOut className="h-4 w-4" />Sign out</button>
        </div>
      )}
      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
    </div>
  )
}
