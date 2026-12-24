import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react'
import { api, setUnauthorizedHandler } from './api'
import { askFingerprint } from './lib/passkey'
import { applyBrand } from './brand'
import { setFormatDefaults } from './format'

// ------------------------------------------------------------------ toasts
const ToastCtx = createContext(null)

const TOAST_STYLE = {
  success: { icon: CheckCircle2, cls: 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400' },
  error: { icon: XCircle, cls: 'border-rose-500/40 text-rose-600 dark:text-rose-400' },
  warning: { icon: AlertTriangle, cls: 'border-amber-500/40 text-amber-600 dark:text-amber-400' },
  info: { icon: Info, cls: 'border-indigo-500/40 text-indigo-600 dark:text-indigo-400' },
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const idRef = useRef(0)
  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), [])
  const push = useCallback((type, title, message, ms) => {
    const id = ++idRef.current
    setToasts((t) => [...t.slice(-4), { id, type, title, message }])
    setTimeout(() => dismiss(id), ms || (type === 'error' ? 7000 : 5000))
  }, [dismiss])
  const value = useMemo(() => ({
    success: (t, m) => push('success', t, m),
    error: (t, m) => push('error', t, m),
    warning: (t, m) => push('warning', t, m),
    info: (t, m, ms) => push('info', t, m, ms),
  }), [push])

  return (
    <ToastCtx.Provider value={value}>
      {children}
      {/* beside the pop-ups, so that a message is never behind one */}
      {createPortal(<div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-2 print:hidden" aria-live="polite">
        {toasts.map((t) => {
          const { icon: Icon, cls } = TOAST_STYLE[t.type]
          return (
            <div key={t.id} role="status" className={`pointer-events-auto flex items-start gap-3 rounded-xl border bg-white px-4 py-3 shadow-2xl dark:bg-[#111214] ${cls}`}>
              <Icon className="mt-0.5 h-5 w-5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-semibold text-slate-900 dark:text-cyan-100">{t.title}</p>
                {t.message && <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">{t.message}</p>}
              </div>
              <button onClick={() => dismiss(t.id)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200" aria-label="Dismiss">
                <X className="h-4 w-4" />
              </button>
            </div>
          )
        })}
      </div>, document.body)}
    </ToastCtx.Provider>
  )
}

export const useToast = () => useContext(ToastCtx)

// ------------------------------------------------------------------ theme
const ThemeCtx = createContext(null)

export function ThemeProvider({ children }) {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  // a festive look may need dark cards for everyone while it is shown: the person's own choice stays as it is, and is told apart
  // by data-lamp
  const [forced, forceDark] = useState(false)
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark || forced)
    document.documentElement.dataset.lamp = dark ? 'night' : 'day'
  }, [dark, forced])
  // on paper there is no dark look to show: print in the person's own light theme
  useEffect(() => {
    if (!forced || dark) return undefined
    const root = document.documentElement.classList, before = () => root.remove('dark'), after = () => root.add('dark')
    window.addEventListener('beforeprint', before); window.addEventListener('afterprint', after)
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after) }
  }, [dark, forced])
  useEffect(() => {
    try { localStorage.setItem('poms-theme-choice', dark ? 'dark' : 'light') } catch { /* storage unavailable */ }
  }, [dark])
  return <ThemeCtx.Provider value={{ dark, toggle: () => setDark((d) => !d), forceDark }}>{children}</ThemeCtx.Provider>
}

export const useTheme = () => useContext(ThemeCtx)

// ------------------------------------------------------------------ signed-in user
const AuthCtx = createContext(null)

const SIGNED_OUT = { loading: false, user: null, permissions: null }

/**
 * Who is signed in and what they may do: `can.projects`, `can.pos`, `can.employees` (any of `can.emp.add|fill|edit|resign|move`), `can.invoices`, `can.audit`, `can.admin`, `can.del.<area>`.
 * The server enforces the same rules; the UI only hides what the user can't use.
 */
export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, permissions: null })
  const [expired, setExpired] = useState(false)

  const apply = useCallback((me) => {
    setState(me?.authenticated ? { loading: false, user: { ...me.user, avatarId: me.avatarId ?? null }, permissions: me.permissions || [] } : SIGNED_OUT)
  }, [])
  const refresh = useCallback(() => api.get('/api/auth/me').then(apply).catch(() => setState(SIGNED_OUT)), [apply])

  useEffect(() => {
    setUnauthorizedHandler(() => setState((s) => {
      if (s.user) setExpired(true)
      return SIGNED_OUT
    }))
    refresh()
  }, [refresh])

  const login = useCallback(async (username, password) => {
    const me = await api.post('/api/auth/login', { username, password })
    setExpired(false)
    apply(me)
    return me
  }, [apply])

  const fingerprintLogin = useCallback(async () => {
    const me = await api.post('/api/auth/login/passkey', await askFingerprint(await api.post('/api/auth/login/passkey/options')))
    setExpired(false)
    apply(me)
    return me
  }, [apply])

  const demoLogin = useCallback(async (username) => {
    const me = await api.post('/api/auth/demo-login', { username })
    setExpired(false)
    apply(me)
    return me
  }, [apply])

  const logout = useCallback(async () => {
    try { await api.post('/api/auth/logout') } catch { /* already signed out */ }
    setState(SIGNED_OUT)
  }, [])

  // permissions: PROJECTS, POS, EMPLOYEES, INVOICES, DELETE, AUDIT, ADMIN
  const can = useMemo(() => {
    const p = new Set(state.permissions || [])
    const has = (k) => p.has(k)
    // employee changes are five separate permissions; `employees` = any of them
    // each group of profile fields is its own permission; emp.edit = any of them (opens the Edit window)
    const edit = {
      nameId: has('EDIT_NAME_ID'), contacts: has('EDIT_CONTACTS'), hr: has('EDIT_HR'), skills: has('EDIT_SKILLS'),
      salary: has('EDIT_SALARY'), budget: has('EDIT_BUDGET'), team: has('ADMIN') || has('TEAMS'), resign: has('EMPLOYEES_RESIGN'),
    }
    const emp = { add: has('EMPLOYEES_ADD'), fill: has('EMPLOYEES_FILL'), edit: Object.entries(edit).some(([k, v]) => v && k !== 'resign'), resign: has('EMPLOYEES_RESIGN'), move: has('EMPLOYEES_MOVE') }
    // POs and positions, each its own permission; pos = any of them
    const po = { edit: has('PO_EDIT'), lines: has('PO_LINES'), prices: has('PO_PRICES'), positions: has('POSITIONS'), assign: has('POSITION_PO'), spoc: has('SPOC_DIRECTORY') }
    return {
      emp, edit, po, projects: has('PROJECTS'), pos: Object.values(po).some(Boolean), employees: Object.values(emp).some(Boolean), invoices: has('INVOICES'),
      // bulk edit, files on profiles, past PO work, rewards
      bulkEdit: has('BULK_EDIT'), files: has('EMPLOYEE_FILES'), notes: has('EMPLOYEE_NOTES'), pastWork: has('PAST_PO_WORK'), rewards: has('REWARDS_EDIT'),
      delete: has('DELETE'), audit: has('AUDIT'), admin: has('ADMIN'),
      // the Talent Pool: add and assess; accept, reject and discard
      talentEdit: has('ADMIN') || has('TALENT_EDIT'), talentDecide: has('ADMIN') || has('TALENT_DECIDE'),
      // who may see a client; anyone's title / their own
      clientAccess: has('ADMIN') || has('CLIENT_ACCESS'), userTitles: has('ADMIN') || has('USER_TITLES'), ownTitle: has('ADMIN') || has('USER_TITLES') || has('OWN_TITLE'),
      onlyTitles: has('USER_TITLES') && !has('ADMIN'),
      // Excel exports from the Employees / Candidates page (granted in Administration)
      exportExcel: has('ADMIN') || has('EXPORT_EXCEL'),
      // moving the system date from the top bar (granted in Administration)
      simulate: has('ADMIN') || has('SIMULATE_DATE'),
      // setting whom a vacancy replaces / who filled it (granted in Administration)
      vacancyLinks: has('ADMIN') || has('VACANCY_LINKS'),
      // billing a candidate's unit price across several PO lines (granted in Administration)
      costSplit: has('ADMIN') || has('COST_SPLIT'),
      // rates of people who resigned / left a line, and charges on a PO line without a candidate (granted in Administration)
      ratePast: has('ADMIN') || has('RATE_PAST'), lineCharges: has('ADMIN') || has('LINE_CHARGES'),
      // the Resign button on a profile (marks resigned before the last working day is known)
      markResigned: has('ADMIN') || has('MARK_RESIGNED'),
      // candidates' personal documents (ID, passport...): hidden from everyone else (granted in Administration)
      personalDocs: has('ADMIN') || has('PERSONAL_DOCS'),
      blacklist: has('ADMIN') || has('BLACKLIST'),
      approveBlacklist: has('ADMIN') || has('BLACKLIST_APPROVE'),
      // teams on people and positions, a project's SPOC, onboarding before the PO arrives (granted in Administration)
      teams: has('ADMIN') || has('TEAMS'), projectSpoc: has('ADMIN') || has('PROJECT_SPOC'), hireWithoutPo: has('ADMIN') || has('HIRE_WITHOUT_PO'),
      // what the user's role lets them see (administrators see everything): sections, then sensitive fields
      see: Object.fromEntries([
        ['dashboard', 'SEE_DASHBOARD'], ['dashSummary', 'SEE_DASH_SUMMARY'], ['dashProjects', 'SEE_DASH_PROJECTS'], ['dashPos', 'SEE_DASH_POS'], ['projects', 'SEE_PROJECTS'], ['pos', 'SEE_POS'], ['employees', 'SEE_EMPLOYEES'], ['spoc', 'SEE_SPOC'],
        ['talent', 'SEE_TALENT'],
        ['invoices', 'SEE_INVOICES'], ['rewards', 'SEE_REWARDS'], ['reports', 'SEE_REPORTS'], ['contacts', 'SEE_CONTACTS'],
        ['salary', 'SEE_SALARY'], ['budget', 'SEE_POSITION_BUDGET'], ['margins', 'SEE_MARGINS'], ['increases', 'SEE_SALARY_INCREASES'],
        ['netRevenue', 'SEE_NET_REVENUE'], ['netPeople', 'SEE_NET_REVENUE_PEOPLE'],
        // parts of a candidate's profile, and unit prices, each given on its own
        ['unitPrice', 'SEE_UNIT_PRICE'], ['activePo', 'SEE_ACTIVE_PO'], ['poHistory', 'SEE_PO_HISTORY'], ['changeHistory', 'SEE_CHANGE_HISTORY'],
        ['profileUpdates', 'SEE_PROFILE_UPDATES'], ['updateTags', 'SEE_UPDATE_TAGS'],
        // the Files card: whoever may attach files sees them too
        ['files', 'SEE_FILES'],
      ].map(([k, perm]) => [k, has('ADMIN') || has(perm) || (perm === 'SEE_FILES' && has('EMPLOYEE_FILES'))])),
      // deleting needs "Delete Records" plus the permission for that area
      // a PO added by mistake, deleted with everything on it (granted in Administration)
      poDeleteAll: has('ADMIN') || has('PO_DELETE_ALL'),
      // deleting an open or on-hold position for good (granted in Administration)
      deletePositions: has('ADMIN') || has('POSITION_DELETE'),
      del: {
        projects: has('DELETE') && has('PROJECTS'), pos: has('DELETE') && has('PO_EDIT'), lines: has('DELETE') && has('PO_LINES'),
        spocs: has('DELETE') && has('SPOC_DIRECTORY'), employees: has('DELETE') && has('EDIT_NAME_ID'), invoices: has('DELETE') && has('INVOICES'),
        pastWork: has('DELETE') && has('PAST_PO_WORK'), rewards: has('DELETE') && has('REWARDS_EDIT'),
      },
    }
  }, [state.permissions])

  return (
    <AuthCtx.Provider value={{ ...state, can, expired, login, fingerprintLogin, demoLogin, logout, refresh }}>
      {children}
    </AuthCtx.Provider>
  )
}

export const useAuth = () => useContext(AuthCtx)

// ------------------------------------------------------------------ company settings
const SettingsCtx = createContext(null)

/**
 * Company branding and preferences. Before sign-in only the public part (name, logo, colour) is
 * loaded; after sign-in the full settings, which also set the currency and regional format.
 */
export function SettingsProvider({ children }) {
  const { user } = useAuth()
  const [settings, setSettings] = useState(null)

  const apply = useCallback((s) => {
    setSettings((prev) => ({ ...(prev || {}), ...s }))
    applyBrand(s.brandColor)
    setFormatDefaults({ currency: s.currency, locale: s.locale })
    if (s.companyName) document.title = s.companyName
  }, [])

  const reload = useCallback(() => {
    const url = user ? '/api/settings' : '/api/settings/public'
    return api.get(url).then(apply).catch(() => {})
  }, [user, apply])

  useEffect(() => { reload() }, [reload])

  return <SettingsCtx.Provider value={{ settings, reload, apply }}>{children}</SettingsCtx.Provider>
}

export const useSettings = () => useContext(SettingsCtx)

// ------------------------------------------------------------------ system date + data refresh
const SystemCtx = createContext(null)

/**
 * Holds the (possibly simulated) system date and a `version` counter. Pages add `version`
 * to their effect dependencies so they refetch after a date change or any mutation.
 */
export function SystemProvider({ children }) {
  const { user } = useAuth()
  const [date, setDate] = useState(null)
  const [version, setVersion] = useState(0)
  const refresh = useCallback(() => setVersion((v) => v + 1), [])
  const loadDate = useCallback(() => api.get('/api/system/date').then(setDate).catch(() => {}), [])
  useEffect(() => { if (user && !user.mustChangePassword) loadDate() }, [user, loadDate])
  return (
    <SystemCtx.Provider value={{ date, setDate, version, refresh, loadDate }}>
      {children}
    </SystemCtx.Provider>
  )
}

export const useSystem = () => useContext(SystemCtx)
