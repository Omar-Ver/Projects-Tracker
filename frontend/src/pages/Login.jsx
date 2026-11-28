import { useState } from 'react'
import { LogIn, Moon, Sun, Clock } from 'lucide-react'
import { useAuth, useTheme } from '../context'
import { Field, Spinner } from '../components/ui'
import BrandMark from '../components/BrandMark'

export default function Login() {
  const { login, expired } = useAuth()
  const { dark, toggle } = useTheme()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(username, password)
    } catch (err) {
      setError(err.message)
      setPassword('')
    } finally { setBusy(false) }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <button onClick={toggle} className="btn-secondary fixed right-4 top-4 p-2" aria-label="Toggle theme">
        {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center"><BrandMark size="lg" subtitle="Staffing · POs · Invoicing" /></div>
        <form onSubmit={submit} className="card space-y-4 p-6">
          <div>
            <h1 className="text-lg font-bold">Sign in</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Use the account your administrator gave you.</p>
          </div>
          {expired && !error && (
            <p className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
              <Clock className="h-4 w-4 shrink-0" />Your session ended. Please sign in again.
            </p>
          )}
          {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" role="alert">{error}</p>}
          <Field label="Username">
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
      </div>
    </div>
  )
}
