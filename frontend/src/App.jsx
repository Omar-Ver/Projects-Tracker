import { useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import {
  LayoutDashboard, FolderKanban, FileStack, Users, FileText, ScrollText, ShieldCheck, Moon, Sun, Menu, X, LogOut, KeyRound, ChevronDown,
} from 'lucide-react'
import { useAuth, useTheme } from './context'
import SystemDateBar from './components/SystemDateBar'
import { NotificationBell } from './components/ActionCenter'
import BrandMark from './components/BrandMark'
import { ChangePasswordModal, ForcePasswordChange } from './components/ChangePassword'
import { Spinner } from './components/ui'
import Dashboard from './pages/Dashboard'
import Projects from './pages/Projects'
import PurchaseOrders from './pages/PurchaseOrders'
import Employees from './pages/Employees'
import EmployeeProfile from './pages/EmployeeProfile'
import AddCandidate from './pages/AddCandidate'
import Invoices from './pages/Invoices'
import AuditLog from './pages/AuditLog'
import Admin from './pages/Settings'
import Login from './pages/Login'

const NAV = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/purchase-orders', label: 'Purchase Orders', icon: FileStack },
  { to: '/employees', label: 'Employees | Candidates', icon: Users },
  { to: '/invoices', label: 'Monthly Invoices', icon: FileText },
  { to: '/audit', label: 'Audit Log', icon: ScrollText, needs: 'audit' },
  { to: '/admin', label: 'Admin & Permissions', icon: ShieldCheck, needs: 'admin' },
]

export default function App() {
  const { loading, user } = useAuth()
  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner className="h-6 w-6 text-indigo-500" /></div>
  if (!user) return <Login />
  if (user.mustChangePassword) return <ForcePasswordChange />
  return <Shell />
}

function Shell() {
  const { dark, toggle } = useTheme()
  const { can } = useAuth()
  const [open, setOpen] = useState(false)
  const nav = NAV.filter((n) => !n.needs || can[n.needs])

  return (
    <div className="min-h-screen lg:pl-64">
      {/* Sidebar: brand navy */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-indigo-950 text-slate-300 transition-transform print:hidden lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center gap-2 border-b border-white/10 px-5">
          <BrandMark subtitle="Workforce · POs · Invoicing" onDark />
          <button className="ml-auto rounded-lg p-1.5 text-slate-300 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {nav.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? 'border-l-[3px] border-indigo-400 bg-white/10 pl-[9px] text-white'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`
              }
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-white/10 p-4 text-xs text-slate-400">
          <a className="underline hover:text-white" href="/swagger-ui.html" target="_blank" rel="noreferrer">API documentation</a>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden" onClick={() => setOpen(false)} />}

      {/* Top bar */}
      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80 print:hidden sm:px-6">
        <button className="btn-ghost p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <SystemDateBar />
        <div className="ml-auto flex items-center gap-2">
          <NotificationBell />
          <button onClick={toggle} className="btn-secondary p-2" title={dark ? 'Switch to light mode' : 'Switch to dark mode'} aria-label="Toggle theme">
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <UserMenu />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/purchase-orders" element={<PurchaseOrders />} />
          <Route path="/employees" element={<Employees />} />
          <Route path="/employees/:id" element={<EmployeeProfile />} />
          <Route path="/add" element={can.employees ? <AddCandidate /> : <Navigate to="/employees" replace />} />
          <Route path="/invoices" element={<Invoices />} />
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
      <button className="flex items-center gap-2 rounded-xl px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-950 text-xs font-bold text-white">{initials}</span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block text-sm font-semibold">{user.fullName}</span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">{user.roleLabel}</span>
        </span>
        <ChevronDown className="hidden h-4 w-4 text-slate-400 md:block" />
      </button>
      {open && (
        <div className="card absolute right-0 mt-2 w-60 overflow-hidden p-1 shadow-lg" role="menu">
          <div className="px-3 py-2 md:hidden">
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
