import { useEffect, useState } from 'react'
import { LogIn, Moon, Sun, Clock, ShieldCheck, FileStack, Users, ScrollText, Zap } from 'lucide-react'
import { api } from '../api'
import { useAuth, useSettings, useTheme } from '../context'
import { Field, Spinner } from '../components/ui'
import BrandMark from '../components/BrandMark'

const FEATURES = [
  { icon: FileStack, text: 'Purchase orders, line items and vacancies in one place' },
  { icon: Users, text: 'Onboarding, re-allocations and resignations with full history' },
  { icon: ScrollText, text: 'Pro-rata monthly invoices, ready to export' },
  { icon: ShieldCheck, text: 'Role-based access and an immutable audit log' },
]

export default function Login() {
  const { login, demoLogin, expired } = useAuth()
  const { settings } = useSettings()
  const { dark, toggle } = useTheme()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [demo, setDemo] = useState([])

  useEffect(() => { api.get('/api/auth/demo-accounts').then(setDemo).catch(() => setDemo([])) }, [])

  const run = async (fn) => {
    setBusy(true)
    setError(null)
    try { await fn() } catch (err) { setError(err.message); setPassword('') } finally { setBusy(false) }
  }
  const submit = (e) => { e.preventDefault(); run(() => login(username, password)) }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Brand panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-indigo-950 p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -left-20 h-96 w-96 rounded-full bg-indigo-300/10 blur-3xl" />
        <BrandMark size="lg" subtitle="Workforce · POs · Invoicing" onDark />
        <div className="relative">
          <h1 className="text-3xl font-bold leading-tight">Staffing, purchase orders<br />and invoicing, under control.</h1>
          <ul className="mt-8 space-y-4">
            {FEATURES.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-slate-300">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-indigo-300"><Icon className="h-4 w-4" /></span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-slate-400">© {new Date().getFullYear()} {settings?.companyName || 'Advansys ESC'}</p>
      </div>

      {/* Sign-in */}
      <div className="flex items-center justify-center px-4 py-10">
        <button onClick={toggle} className="btn-secondary fixed right-4 top-4 p-2" aria-label="Toggle theme">
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
        <div className="w-full max-w-sm">
          <div className="mb-6 flex justify-center lg:hidden"><BrandMark size="lg" subtitle="Workforce · POs · Invoicing" /></div>
          <form onSubmit={submit} className="card space-y-4 p-6">
            <div>
              <h2 className="text-lg font-bold">Sign in</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">Use the account your administrator gave you.</p>
            </div>
            {expired && !error && (
              <p className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                <Clock className="h-4 w-4 shrink-0" />Your session ended. Please sign in again.
              </p>
            )}
            {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" role="alert">{error}</p>}
            <Field label="Username or email">
              <input className="input" autoComplete="username" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} />
            </Field>
            <Field label="Password">
              <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <button className="btn-primary w-full" disabled={busy || !username || !password}>
              {busy ? <Spinner className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}Sign in
            </button>
            <p className="text-center text-xs text-slate-500 dark:text-slate-400">Forgot your password? Ask an administrator to reset it.</p>
          </form>

          {demo.length > 0 && (
            <div className="card mt-4 p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                <Zap className="h-3.5 w-3.5" />Demo mode: one-click sign-in
              </p>
              <div className="mt-3 grid gap-2">
                {demo.map((d) => (
                  <button key={d.username} disabled={busy} onClick={() => run(() => demoLogin(d.username))}
                    className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-left transition hover:border-indigo-400 hover:bg-indigo-50 dark:border-slate-700 dark:hover:bg-indigo-500/10">
                    <span>
                      <span className="block text-sm font-semibold">{d.roleLabel}</span>
                      <span className="block font-mono text-xs text-slate-500">{d.username}</span>
                    </span>
                    <LogIn className="h-4 w-4 text-indigo-500" />
                  </button>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-slate-500">Shown only while the server runs with DEMO_LOGINS=true. Turn it off for real use.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
