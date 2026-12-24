import { Suspense, useEffect, useRef, useState } from 'react'
import { lazy } from './lib/lazy'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import {
  LayoutDashboard, Building2, FileStack, Users, FileText, ScrollText, ShieldCheck, Moon, Sun, Menu, X, LogOut, KeyRound, ChevronDown, UserRound,
  Pin, Gift, ChevronsLeft, Search, ClipboardList, UserRoundCog, Briefcase, History, UserCog, BarChart3, Orbit,
} from 'lucide-react'
import { useAuth, useTheme } from './context'
import SystemDateBar, { SimulatedBar } from './components/SystemDateBar'
import { NotificationBell } from './components/NotificationBell'
import LwdReminders from './components/LwdReminders'
import HireDateReminders from './components/HireDateReminders'
import { ActingBar } from './components/Delegation'
import BrandMark from './components/BrandMark'
import { Spinner, PageSkeleton } from './components/ui'
import { LooksProvider, LookToggle, useLooks } from './components/festives/looks'
import Login from './pages/Login'

// Each page's code downloads only when it is first opened. After an update the old page files are
// gone, so a tab left open from before reloads once to pick up the new version.
// (see lib/lazy.js)
// pieces of the top bar only needed once opened: downloaded the first time they are used
const CommandPalette = lazy(() => import('./components/CommandPalette'))
const ChangePasswordModal = lazy(() => import('./components/ChangePassword'), 'ChangePasswordModal')
const ForcePasswordChange = lazy(() => import('./components/ChangePassword'), 'ForcePasswordChange')
// the festive looks of the whole system: what is behind the pages, under the top bar and below each page.
// Downloaded only while they are on
const SYSTEM_LOOKS = {
  christmas: {
    Behind: lazy(() => import('./components/festives/WinterNight')),
    Bar: lazy(() => import('./components/festives/WinterNight'), 'StringLights'),
    Foot: lazy(() => import('./components/festives/WinterNight'), 'SnowyFoot'),
  },
  ramadan: {
    Behind: lazy(() => import('./components/festives/Courtyard')),
    Bar: lazy(() => import('./components/festives/Courtyard'), 'Valance'),
    Foot: lazy(() => import('./components/festives/Courtyard'), 'CourtyardFoot'),
  },
  // Halloween has three, and each person picks theirs
  'halloween:grove': {
    Behind: lazy(() => import('./components/festives/halloween/Grove')),
    Bar: lazy(() => import('./components/festives/halloween/Grove'), 'Trim'),
    Foot: lazy(() => import('./components/festives/halloween/Grove'), 'HalloweenFoot'),
  },
  'halloween:road': {
    Behind: lazy(() => import('./components/festives/halloween/Road')),
    Bar: lazy(() => import('./components/festives/halloween/Road'), 'Trim'),
    Foot: lazy(() => import('./components/festives/halloween/Road'), 'HalloweenFoot'),
  },
  'halloween:lake': {
    Behind: lazy(() => import('./components/festives/halloween/Lake')),
    Bar: lazy(() => import('./components/festives/halloween/Lake'), 'Trim'),
    Foot: lazy(() => import('./components/festives/halloween/Lake'), 'HalloweenFoot'),
  },
}
const FestiveGuide = lazy(() => import('./components/festives/FestiveGuide'))   // shown once
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Clients = lazy(() => import('./pages/Clients'))
const ClientPage = lazy(() => import('./pages/ClientPage'))
const PurchaseOrders = lazy(() => import('./pages/PurchaseOrders'))
const Employees = lazy(() => import('./pages/Employees'))
const OpenedPositions = lazy(() => import('./pages/OpenedPositions'))
const TalentPool = lazy(() => import('./pages/TalentPool'))
const EmployeeProfile = lazy(() => import('./pages/EmployeeProfile'))
const AddCandidate = lazy(() => import('./pages/AddCandidate'))
const Invoices = lazy(() => import('./pages/Invoices'))
const Rewards = lazy(() => import('./pages/Rewards'))
const Spocs = lazy(() => import('./pages/Spocs'))
const SpocProfile = lazy(() => import('./pages/SpocProfile'))
const AuditLog = lazy(() => import('./pages/AuditLog'))
const Admin = lazy(() => import('./pages/Settings'))
const Administration = lazy(() => import('./pages/Administration'))
const UserTitles = lazy(() => import('./pages/UserTitles'))
const Reports = lazy(() => import('./pages/Reports'))
const Profile = lazy(() => import('./pages/Profile'))

// `needs`: a key of `can` ('admin', 'audit') or of `can.see` ('see.projects') - the item shows only when it's true.
export const NAV_GROUPS = [
  { label: 'Administration', items: [
    { to: '/administration', label: 'Users & Roles', icon: UserCog, needs: 'admin' },
    { to: '/user-titles', label: 'User titles', icon: UserCog, needs: 'onlyTitles' },   // administrators do it in Users & Roles
    { to: '/admin', label: 'System Settings', icon: ShieldCheck, needs: 'admin' },
  ] },
  { label: 'Overview', items: [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, needs: 'see.dashboard' },
  ] },
  { label: 'Operations', items: [
    { to: '/clients', label: 'Clients', icon: Building2, needs: 'see.projects' },
    { to: '/purchase-orders', label: 'Purchase Orders', icon: ClipboardList, needs: 'see.pos' },
    { to: '/spocs', label: 'Client SPOC', icon: UserRoundCog, needs: 'see.spoc' },
  ] },
  { label: 'Talent', items: [
    { to: '/employees', label: 'Employees', icon: Users, needs: 'see.employees' },
    { to: '/positions', label: 'Opened Positions', icon: Briefcase, needs: 'see.employees' },
    { to: '/talent', label: 'Talent Pool', icon: Orbit, needs: 'see.talent' },
  ] },
  { label: 'Finance & System', items: [
    { to: '/invoices', label: 'Monthly Invoices', icon: FileText, needs: 'see.invoices' },
    { to: '/rewards', label: 'Rewards', icon: Gift, needs: 'see.rewards' },
    { to: '/reports', label: 'Reports', icon: BarChart3, needs: 'see.reports' },
    { to: '/audit', label: 'Audit Log', icon: History, needs: 'audit' },
  ] },
]

/** Does `can` allow this `needs` key ('admin' or 'see.projects')? */
export const allows = (can, needs) => !needs || needs.split('.').reduce((o, k) => (o == null ? o : o[k]), can) === true

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '')

export default function App() {
  const { loading, user } = useAuth()
  if (loading) return <div className="flex min-h-screen items-center justify-center"><Spinner className="h-6 w-6 text-indigo-500" /></div>
  if (!user) return <Login />
  if (user.mustChangePassword) return <Suspense fallback={null}><ForcePasswordChange /></Suspense>
  return <LooksProvider><Shell /></LooksProvider>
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

/** A newly opened page starts at the top (opening a profile from far down the list); Back and Forward keep their place. */
function useScrollTopOnNavigate() {
  const { pathname } = useLocation()
  const type = useNavigationType()
  useEffect(() => { if (type !== 'POP') window.scrollTo(0, 0) }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps
}

function Shell() {
  useScrollTopOnNavigate()
  const { dark, toggle } = useTheme()
  const { can } = useAuth()
  const { pathname } = useLocation()
  const looks = useLooks()
  const look = looks.isOn('system', looks.systemKey) ? SYSTEM_LOOKS[[looks.systemKey, looks.styleOf('system', looks.systemKey)].filter(Boolean).join(':')] : null
  const [night, setNight] = useState(false)   // the look has downloaded and is on
  const scenery = !!look && !['/profile', '/talent'].includes(pathname)   // those two have a design of their own
  const [open, setOpen] = useState(false)          // phone / tablet drawer
  const [pinned, setPinned] = usePinnedSidebar()   // desktop: pinned open, or minimized to icons
  const [peek, setPeek] = useState(false)          // desktop: minimized rail expanded while hovered
  const [paletteOpen, setPaletteOpen] = useState(false)
  const peekTimer = useRef(null)
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => allows(can, n.needs)) })).filter((g) => g.items.length)
  // where to land: the first page in the sidebar they may open (the Dashboard for most people)
  const home = groups.flatMap((g) => g.items).find((n) => !['/administration', '/admin', '/user-titles'].includes(n.to))?.to
    || groups[0]?.items[0]?.to || '/no-access'
  const only = (ok, el) => (ok ? el : <Navigate to={home} replace />)
  const expanded = pinned || peek                   // desktop only; the drawer is always full width
  const compact = !expanded                         // desktop rail: icons only
  // text in the rail: fades out on minimizing, fades in just after the rail starts opening (desktop only)
  const fade = `transition-opacity duration-200 ${compact ? 'lg:pointer-events-none lg:opacity-0' : 'opacity-100 lg:delay-100'}`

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
  const iconBtn = 'inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 transition hover:border-cyan-400/40 hover:bg-cyan-400/10 hover:text-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-400/50 dark:border-white/[.14] dark:bg-white/[.05] dark:text-slate-200 dark:hover:text-cyan-200'

  return (
    <div className={`look-shell relative min-h-screen font-sans antialiased transition-[padding] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] ${pinned ? 'lg:pl-[252px]' : 'lg:pl-[76px]'}`}>
      {look && <Suspense fallback={null}><look.Behind full={scenery} onShown={setNight} /></Suspense>}
      {/* Sidebar: fixed; minimizing pushes the workspace (padding above) rather than covering it.
          Opening / minimizing only animates the width: nothing inside moves (icons keep their place, section titles
          keep their height), the text just fades, so the rail slides open smoothly instead of reflowing. */}
      <aside
        onMouseEnter={enter}
        onMouseLeave={leave}
        className={`fixed inset-y-0 left-0 z-40 flex w-[252px] flex-col overflow-hidden border-r border-slate-200 bg-white dark:border-white/[.08] dark:bg-surface-side transition-[width,transform,box-shadow] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] will-change-[width] print:hidden lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        } ${expanded ? 'lg:w-[252px]' : 'lg:w-[76px]'} ${peek && !pinned ? 'lg:shadow-2xl lg:shadow-black/60' : ''} ${night ? 'dark' : ''}`}
      >
        <div className="flex h-[68px] shrink-0 items-center gap-3 border-b border-slate-200 px-5 dark:border-white/[.08]">
          <BrandMark subtitle="Workforce · POs · Invoices" onDark compact={compact} />
          <button className="ml-auto rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#4e5058]/30 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X size={16} />
          </button>
          <button onClick={togglePin} tabIndex={expanded ? 0 : -1} aria-hidden={!expanded}
            className={`ml-auto hidden shrink-0 rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-cyan-700 dark:text-slate-400 dark:hover:bg-[#4e5058]/30 dark:hover:text-cyan-200 lg:block ${fade}`}
            title={pinned ? 'Collapse sidebar (Ctrl+B)' : 'Keep sidebar open (Ctrl+B)'} aria-label={pinned ? 'Collapse sidebar' : 'Keep sidebar open'}>
            <Pin size={17} className={pinned ? '' : 'rotate-45'} />
          </button>
        </div>

        <nav className="flex-1 space-y-7 overflow-y-auto overflow-x-hidden px-3 py-6" aria-label="Main">
          {groups.map((g) => (
            <div key={g.label}>
              <div className={`mb-2 overflow-hidden whitespace-nowrap px-3 text-xs font-bold uppercase tracking-[.14em] text-slate-500 dark:text-slate-400 ${fade}`}>{g.label}</div>
              <div className="space-y-1">
                {g.items.map(({ to, label, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    onClick={() => { setOpen(false); setPeek(false) }}
                    title={compact ? label : undefined}
                    className={({ isActive }) =>
                      `group relative flex h-11 w-full items-center gap-3 overflow-hidden rounded-xl px-[15px] text-left text-sm font-medium transition-colors duration-200 ${
                        isActive
                          ? 'border border-cyan-200 bg-cyan-50 font-semibold text-cyan-900 dark:border-transparent dark:bg-[#404249] dark:text-white dark:shadow-none'
                          : 'border border-transparent text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-[#35373c] dark:hover:text-white'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute bottom-2 left-0 top-2 w-[2px] rounded-full bg-cyan-500 shadow-[0_0_10px_#00b4d8] dark:bg-white dark:shadow-none" />}
                        <Icon size={19} className={`shrink-0 ${isActive ? 'text-cyan-700 dark:text-white' : 'text-slate-500 group-hover:text-cyan-700 dark:text-slate-400 dark:group-hover:text-slate-100'}`} />
                        <span className={`min-w-0 overflow-hidden whitespace-nowrap ${compact ? '' : 'text-ellipsis'} ${fade}`}>{label}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-200 p-3 dark:border-white/[.08]">
          <button onClick={togglePin} className="mb-2 hidden h-9 w-full items-center gap-3 overflow-hidden rounded-lg px-[19px] text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#4e5058]/30 dark:hover:text-white lg:flex"
            title={pinned ? 'Collapse sidebar (Ctrl+B)' : 'Keep sidebar open (Ctrl+B)'}>
            {pinned ? <ChevronsLeft size={14} className="shrink-0" /> : <Pin size={14} className="shrink-0" />}
            <span className={`whitespace-nowrap ${fade}`}>{pinned ? 'Collapse' : 'Keep open'}</span>
          </button>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden" onClick={() => setOpen(false)} />}

      {/* Utility strip, and under it "Acting for …" while someone uses a delegation (both stay on screen) */}
      <div id="top-bar" className={`sticky top-0 z-30 print:hidden ${night ? 'dark' : ''}`}>
      <header className="flex min-h-[68px] items-center justify-between gap-2 border-b border-slate-200 bg-white/85 px-3 py-3 sm:gap-3 sm:px-4 backdrop-blur-xl dark:border-white/[.08] dark:bg-surface-side/95 print:hidden sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#4e5058]/30 lg:hidden" aria-label="Open menu"><Menu size={20} /></button>
          <SystemDateBar />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          {looks.systemKey && <LookToggle where="system" design={looks.systemKey} className="text-slate-700 dark:text-slate-100" />}
          <button onClick={() => setPaletteOpen(true)} aria-keyshortcuts="Control+K Meta+K"
            className="hidden h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-600 transition hover:border-cyan-300/30 hover:text-slate-800 dark:border-white/[.09] dark:bg-white/[.035] dark:hover:text-slate-200 2xl:flex">
            <Search size={16} /> Search anything <kbd className="ml-3 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-500 dark:border-white/10 dark:bg-black/20 dark:text-slate-400">{IS_MAC ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <button className={`${iconBtn} 2xl:hidden`} onClick={() => setPaletteOpen(true)} aria-label="Search" title="Search"><Search size={18} /></button>
          <NotificationBell />
          <LwdReminders />
          <HireDateReminders />
          <button onClick={toggle} className={`${iconBtn} hidden sm:inline-flex`} title={dark ? 'Switch to light mode' : 'Switch to dark mode'} aria-label="Toggle theme">
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <UserMenu />
        </div>
      </header>
      <SimulatedBar />
      <ActingBar />
      {look && <Suspense fallback={null}><look.Bar /></Suspense>}
      </div>
      {paletteOpen && <Suspense fallback={null}><CommandPalette open onClose={() => setPaletteOpen(false)} groups={groups} /></Suspense>}

      <main className="relative mx-auto max-w-[1600px] px-4 py-5 sm:px-8 lg:px-12 lg:py-8">
        <Suspense fallback={<PageSkeleton />}>
        <Routes>
          <Route path="/" element={<Navigate to={home} replace />} />
          <Route path="/dashboard" element={only(can.see.dashboard, <Dashboard />)} />
          <Route path="/no-access" element={<NoAccess />} />
          <Route path="/clients" element={only(can.see.projects, <Clients />)} />
          <Route path="/clients/:id" element={only(can.see.projects, <ClientPage />)} />
          {/* projects now live inside their client */}
          <Route path="/projects" element={<Navigate to="/clients" replace />} />
          <Route path="/purchase-orders" element={only(can.see.pos, <PurchaseOrders />)} />
          <Route path="/employees" element={only(can.see.employees, <Employees />)} />
          <Route path="/positions" element={only(can.see.employees, <OpenedPositions />)} />
          <Route path="/talent" element={only(can.see.talent, <TalentPool />)} />
          <Route path="/employees/:id" element={only(can.see.employees, <EmployeeProfile />)} />
          <Route path="/add" element={(can.emp.add || can.emp.fill) && can.see.employees ? <AddCandidate /> : <Navigate to="/employees" replace />} />
          <Route path="/invoices" element={only(can.see.invoices, <Invoices />)} />
          <Route path="/rewards" element={only(can.see.rewards, <Rewards />)} />
          <Route path="/spocs" element={only(can.see.spoc, <Spocs />)} />
          <Route path="/spocs/:name" element={only(can.see.spoc, <SpocProfile />)} />
          <Route path="/reports" element={only(can.see.reports, <Reports />)} />
          {/* everyone signed in: their own profile only */}
          <Route path="/profile" element={<Profile />} />
          <Route path="/audit" element={only(can.audit, <AuditLog />)} />
          <Route path="/administration" element={only(can.admin, <Administration />)} />
          <Route path="/user-titles" element={only(can.userTitles, <UserTitles />)} />
          <Route path="/admin" element={only(can.admin, <Admin />)} />
          <Route path="/settings" element={<Navigate to="/admin" replace />} />
          <Route path="*" element={<Navigate to={home} replace />} />
        </Routes>
        </Suspense>
        <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 pb-3 text-xs text-slate-500 dark:text-slate-400 print:hidden">
          <span>Advansys ESC · Workforce &amp; Purchase Order Management</span>
        </footer>
      </main>
      {scenery && <Suspense fallback={null}><look.Foot /></Suspense>}
      {looks.guide && !open && <Suspense fallback={null}><FestiveGuide /></Suspense>}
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
      <button id="user-menu" className="ml-1 flex items-center gap-2 rounded-xl px-1.5 py-1 transition hover:bg-slate-100 dark:hover:bg-[#4e5058]/30" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        {user.avatarId
          ? <img src={`/api/me/images/${user.avatarId}`} alt="" className="h-10 w-10 rounded-full border border-cyan-300/15 object-cover" />
          : <span className="grid h-10 w-10 place-items-center rounded-full border border-cyan-300/15 bg-gradient-to-br from-[#183c60] to-[#10233c] text-sm font-bold text-cyan-50">{initials}</span>}
        <span className="hidden text-left xl:block">
          <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">{user.fullName}</span>
          <span className="block max-w-[14rem] truncate text-xs text-slate-500 dark:text-slate-400">{user.title || user.roleLabel}</span>
        </span>
        <ChevronDown size={13} className="hidden text-slate-500 xl:block" />
      </button>
      {open && (
        <div className="card absolute right-0 mt-2 w-60 overflow-hidden p-1 shadow-lg" role="menu">
          <div className="px-3 py-2 xl:hidden">
            <p className="text-sm font-semibold">{user.fullName}</p>
            <p className="text-xs text-slate-500">{user.title || user.roleLabel}</p>
          </div>
          <p className="px-3 py-1.5 text-xs text-slate-500">Signed in as <span className="font-mono">{user.username}</span></p>
          <Link className="btn-ghost w-full justify-start" role="menuitem" to="/profile" onClick={() => setOpen(false)}><UserRound className="h-4 w-4" />My profile</Link>
          <button className="btn-ghost w-full justify-start" role="menuitem" onClick={() => { setOpen(false); setPwOpen(true) }}><KeyRound className="h-4 w-4" />Change password</button>
          <button className="btn-ghost w-full justify-start text-rose-600 dark:text-rose-400" role="menuitem" onClick={logout}><LogOut className="h-4 w-4" />Sign out</button>
        </div>
      )}
      {pwOpen && <Suspense fallback={null}><ChangePasswordModal open onClose={() => setPwOpen(false)} /></Suspense>}
    </div>
  )
}

/** Signed in, but no section has been switched on for them yet. */
function NoAccess() {
  return (
    <div className="card mx-auto mt-10 max-w-md p-6 text-center">
      <ShieldCheck className="mx-auto h-8 w-8 text-slate-400" />
      <p className="mt-3 font-semibold">No pages are open to you yet</p>
      <p className="mt-1 text-sm text-slate-500">Ask an administrator to give you access to the Dashboard or another section in Users &amp; Roles.</p>
    </div>
  )
}
