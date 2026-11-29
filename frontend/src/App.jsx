import { useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import {
  LayoutDashboard, FolderKanban, FileStack, Users, FileText, ScrollText, ShieldCheck, Moon, Sun, Menu, X, LogOut, KeyRound, ChevronDown,
  Pin, Gift, Contact, ChevronsLeft, ChevronsRight, Code2, Search,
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
    { to: '/purchase-orders', label: 'Purchase Orders', icon: FileStack },
  ] },
  { label: 'Talent', items: [
    { to: '/spocs', label: 'Project SPOC', icon: Contact },
    { to: '/employees', label: 'Employees | Candidates', icon: Users },
  ] },
  { label: 'Finance & System', items: [
    { to: '/invoices', label: 'Monthly Invoices', icon: FileText },
    { to: '/rewards', label: 'Rewards', icon: Gift },
    { to: '/audit', label: 'Audit Log', icon: ScrollText, needs: 'audit' },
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

  return (
    <div className={`min-h-screen transition-[padding] duration-300 ease-out ${pinned ? 'lg:pl-[272px]' : 'lg:pl-[76px]'}`}>
      {/* Sidebar: fixed; minimizing pushes the workspace (padding above) rather than covering it */}
      <aside
        onMouseEnter={enter}
        onMouseLeave={leave}
        className={`fixed inset-y-0 left-0 z-40 flex w-[272px] flex-col border-r border-white/[0.06] bg-[#070f1c] text-slate-300 transition-[transform,width] duration-300 ease-out print:hidden lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        } ${expanded ? 'lg:w-[272px]' : 'lg:w-[76px]'} ${peek && !pinned ? 'lg:shadow-2xl lg:shadow-black/60' : ''}`}
        style={{ backgroundImage: 'radial-gradient(420px 260px at 0% 0%, rgba(0,180,216,0.10), transparent 70%)' }}
      >
        <div className={`flex h-[76px] shrink-0 items-center gap-2 ${compact ? 'px-5 lg:justify-center lg:px-0' : 'px-5'}`}>
          <BrandMark subtitle="Workforce · POs · Invoices" onDark compact={compact} />
          <button className="ml-auto rounded-lg p-1.5 text-slate-300 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X className="h-4 w-4" />
          </button>
          {expanded && (
            <button onClick={togglePin}
              className="ml-auto hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-slate-400 transition hover:border-cyan-500/50 hover:text-cyan-400 lg:flex"
              title={pinned ? 'Collapse sidebar (Ctrl+B)' : 'Keep sidebar open (Ctrl+B)'} aria-label={pinned ? 'Collapse sidebar' : 'Keep sidebar open'}>
              {pinned ? <ChevronsLeft className="h-4 w-4" /> : <Pin className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
        {compact && (
          <button onClick={togglePin} className="mx-auto mb-2 hidden h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-slate-400 transition hover:border-cyan-500/50 hover:text-cyan-400 lg:flex"
            title="Expand sidebar (Ctrl+B)" aria-label="Expand sidebar">
            <ChevronsRight className="h-4 w-4" />
          </button>
        )}
        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3" aria-label="Main">
          {groups.map((g, gi) => (
            <div key={g.label} className={gi ? 'mt-5' : 'mt-2'}>
              <p className={`mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500 ${compact ? 'lg:hidden' : ''}`}>{g.label}</p>
              {compact && gi > 0 && <div className="mx-3 mb-3 hidden border-t border-white/[0.06] lg:block" />}
              <div className="space-y-1">
                {g.items.map(({ to, label, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    onClick={() => { setOpen(false); setPeek(false) }}
                    title={compact ? label : undefined}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition duration-150 ${compact ? 'lg:justify-center lg:px-0' : ''} ${
                        isActive
                          ? 'bg-gradient-to-r from-cyan-500/[0.16] to-cyan-500/[0.04] text-white shadow-[inset_0_0_0_1px_rgba(0,180,216,0.22),0_0_24px_-10px_rgba(0,180,216,0.6)]'
                          : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute -left-3 top-1/2 h-7 w-[3px] -translate-y-1/2 rounded-r-full bg-cyan-500 shadow-[0_0_12px_rgba(0,180,216,0.9)]" />}
                        <Icon className={`h-[19px] w-[19px] shrink-0 transition ${isActive ? 'text-cyan-400' : 'text-slate-500 group-hover:text-slate-300'}`} />
                        <span className={`truncate ${compact ? 'lg:sr-only' : ''}`}>{label}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className={`border-t border-white/[0.06] ${compact ? 'p-4 lg:flex lg:justify-center lg:px-0' : 'p-4'}`}>
          <a className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] font-medium text-cyan-400 transition hover:bg-cyan-500/10 hover:text-cyan-400"
            href="/swagger-ui.html" target="_blank" rel="noreferrer" title="API documentation">
            <Code2 className="h-4 w-4 shrink-0" /><span className={compact ? 'lg:sr-only' : ''}>API Documentation</span>
          </a>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-950/60 backdrop-blur-sm lg:hidden" onClick={() => setOpen(false)} />}

      {/* Top utility bar */}
      <header className="sticky top-0 z-20 flex h-[76px] items-center gap-3 border-b border-slate-200 bg-white/85 px-4 backdrop-blur-xl dark:border-white/[0.06] dark:bg-[#060b14]/70 print:hidden sm:px-6">
        <button className="btn-ghost p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <SystemDateBar />
        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <button onClick={() => setPaletteOpen(true)}
            className="flex h-10 items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-500 transition hover:border-indigo-400 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400 dark:hover:border-cyan-500/40 2xl:w-72"
            aria-label="Search and commands" aria-keyshortcuts="Control+K Meta+K">
            <Search className="h-4 w-4 shrink-0" />
            <span className="hidden 2xl:inline">Search…</span>
            <kbd className="ml-auto hidden rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-500 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-400 2xl:inline">{IS_MAC ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <NotificationBell />
          <button onClick={toggle} className="btn-secondary hidden h-10 w-10 p-0 sm:inline-flex" title={dark ? 'Switch to light mode' : 'Switch to dark mode'} aria-label="Toggle theme">
            {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>
          <UserMenu />
        </div>
      </header>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} groups={groups} />

      <main className="mx-auto max-w-screen-2xl px-4 py-6 sm:px-6 lg:py-8">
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
      <button className="flex items-center gap-2.5 rounded-xl px-1.5 py-1 transition hover:bg-slate-100 dark:hover:bg-white/[0.04]" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#123a63] to-[#0b2340] text-sm font-bold text-white ring-1 ring-cyan-500/30">{initials}</span>
        <span className="hidden text-left leading-tight xl:block">
          <span className="block text-sm font-semibold">{user.fullName}</span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">{user.roleLabel}</span>
        </span>
        <ChevronDown className="hidden h-4 w-4 text-slate-400 xl:block" />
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
