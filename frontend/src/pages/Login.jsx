import { useEffect, useRef, useState } from 'react'
import { Clock, Eye, EyeOff, LogIn, ShieldCheck, Zap, AlertCircle, RotateCcw } from 'lucide-react'
import { api } from '../api'
import { useAuth, useSettings } from '../context'
import { Spinner } from '../components/ui'
import BrandIntro from '../components/BrandIntro'

const INTRO_KEY = 'poms.intro.played'   // once per browser session
const reducedMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false } }
const introPlayed = () => { try { return sessionStorage.getItem(INTRO_KEY) === '1' } catch { return true } }
const markPlayed = () => { try { sessionStorage.setItem(INTRO_KEY, '1') } catch { /* storage unavailable */ } }

export default function Login() {
  const { login, demoLogin, expired } = useAuth()
  const { settings } = useSettings()
  const name = settings?.companyName || 'Advansys ESC'
  const logo = settings?.logoDataUrl || null

  // the intro plays once per session; never after a session timeout or with reduced motion
  const [intro, setIntro] = useState(() => !expired && !reducedMotion() && !introPlayed())
  const [staged, setStaged] = useState(!intro)       // sign-in screen visible (and its entrance animation running)
  useEffect(() => { if (intro) markPlayed() }, [intro])

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [demo, setDemo] = useState([])
  const userInput = useRef(null)

  useEffect(() => { api.get('/api/auth/demo-accounts').then(setDemo).catch(() => setDemo([])) }, [])
  useEffect(() => { if (staged) setTimeout(() => userInput.current?.focus(), 350) }, [staged])

  const run = async (fn) => {
    setBusy(true)
    setError(null)
    try { await fn() } catch (err) { setError(err.message); setPassword('') } finally { setBusy(false) }
  }
  const submit = (e) => { e.preventDefault(); run(() => login(username, password)) }
  const replay = () => { setStaged(false); setIntro(true) }

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#060b14] font-sans text-slate-100 antialiased">
      {intro && <BrandIntro name={name} logo={logo} onLeave={() => setStaged(true)} onDone={() => setIntro(false)} />}

      <div className={`login-root ${staged ? 'login-stage' : 'opacity-0'}`}>
        <Backdrop />

        <main className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4 py-10">
          <div className="login-card relative w-full max-w-[440px] overflow-hidden rounded-[28px] border border-white/10 bg-[linear-gradient(180deg,rgba(15,23,42,0.80),rgba(8,14,28,0.86))] px-6 pb-8 pt-10 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.75)] backdrop-blur-xl sm:px-10">
            <span className="pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/60 to-transparent" />

            {/* brand */}
            <div className="login-item flex flex-col items-center text-center" style={{ animationDelay: '0.25s' }}>
              <div className="relative grid h-24 w-24 place-items-center">
                <span className="login-halo pointer-events-none absolute -inset-8 rounded-full bg-[radial-gradient(circle,rgba(0,180,216,0.35),rgba(14,165,233,0.1)_45%,transparent_70%)]" />
                {logo
                  ? <img src={logo} alt={`${name} logo`} className="relative h-24 w-24 rounded-2xl border border-white/10 object-cover shadow-[0_0_40px_-6px_rgba(0,180,216,0.55)]" />
                  : <span className="relative grid h-24 w-24 place-items-center rounded-2xl border border-cyan-300/30 bg-gradient-to-br from-cyan-400/20 to-blue-500/10 text-4xl font-black text-cyan-200">{name.charAt(0)}</span>}
              </div>
              <h1 className="mt-6 text-[26px] font-semibold tracking-tight text-white">{name}</h1>
              <p className="mt-2 whitespace-nowrap font-mono text-[9px] uppercase tracking-[0.28em] text-cyan-300/70 sm:text-[10px] sm:tracking-[0.32em]">Precision · Intelligence · Engineering</p>
            </div>

            <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
              {expired && !error && (
                <p className="login-item flex items-center gap-2 rounded-xl border border-amber-400/20 bg-amber-400/10 px-3.5 py-3 text-[12px] text-amber-200" style={{ animationDelay: '0.35s' }}>
                  <Clock size={15} className="shrink-0" />Your session ended. Please sign in again.
                </p>
              )}
              {error && (
                <p className="flex items-start gap-2 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-3 text-[12px] text-rose-200" role="alert">
                  <AlertCircle size={15} className="mt-px shrink-0" />{error}
                </p>
              )}

              <div className="login-item" style={{ animationDelay: '0.4s' }}>
                <label htmlFor="login-user" className="mb-2 block font-mono text-[10px] uppercase tracking-[0.28em] text-slate-400">Username or email</label>
                <input id="login-user" ref={userInput} className={FIELD} autoComplete="username" placeholder="you@company.com"
                  value={username} onChange={(e) => setUsername(e.target.value)} />
              </div>

              <div className="login-item" style={{ animationDelay: '0.5s' }}>
                <label htmlFor="login-pass" className="mb-2 block font-mono text-[10px] uppercase tracking-[0.28em] text-slate-400">Password</label>
                <div className="relative">
                  <input id="login-pass" className={`${FIELD} pr-12`} type={showPw ? 'text' : 'password'} autoComplete="current-password" placeholder="••••••••"
                    value={password} onChange={(e) => setPassword(e.target.value)} />
                  <button type="button" onClick={() => setShowPw((s) => !s)} aria-pressed={showPw} aria-label={showPw ? 'Hide password' : 'Show password'}
                    title={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-slate-500 transition hover:bg-white/[.05] hover:text-cyan-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/50">
                    {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <div className="login-item pt-1" style={{ animationDelay: '0.6s' }}>
                <button type="submit" disabled={busy || !username || !password}
                  className="group relative flex h-12 w-full items-center justify-center gap-2.5 overflow-hidden rounded-xl bg-gradient-to-r from-[#00b4d8] to-[#0ea5e9] font-mono text-[13px] font-bold uppercase tracking-[0.3em] text-[#03111c] shadow-[0_10px_30px_-8px_rgba(14,165,233,0.6)] transition hover:brightness-110 focus:outline-none focus-visible:ring-4 focus-visible:ring-cyan-400/30 disabled:cursor-not-allowed disabled:opacity-50">
                  <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 skew-x-[-18deg] bg-white/30 opacity-0 transition-all duration-700 group-hover:left-[120%] group-hover:opacity-100 group-disabled:hidden" />
                  {busy ? <Spinner className="h-4 w-4" /> : <LogIn size={16} />}Sign in
                </button>
                <p className="mt-4 text-center text-[11px] text-slate-500">Forgot your password? Ask an administrator to reset it.</p>
              </div>
            </form>

            {demo.length > 0 && (
              <div className="login-item mt-6" style={{ animationDelay: '0.7s' }}>
                <div className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.3em] text-slate-600">
                  <span className="h-px flex-1 bg-white/10" />or<span className="h-px flex-1 bg-white/10" />
                </div>
                <p className="mt-4 flex items-center justify-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.25em] text-emerald-300/90">
                  <Zap size={12} />Demo access
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {demo.map((d) => (
                    <button key={d.username} disabled={busy} onClick={() => run(() => demoLogin(d.username))}
                      className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/25 bg-emerald-400/[.06] px-3 py-2.5 text-left transition hover:border-emerald-300/50 hover:bg-emerald-400/[.12] disabled:opacity-50">
                      <span className="min-w-0">
                        <span className="block truncate text-[12px] font-semibold text-emerald-100">{d.roleLabel}</span>
                        <span className="block truncate font-mono text-[10px] text-emerald-300/60">{d.username}</span>
                      </span>
                      <LogIn size={14} className="shrink-0 text-emerald-300" />
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-center text-[10px] text-slate-600">Shown only while the server runs with DEMO_LOGINS=true. Turn it off for real use.</p>
              </div>
            )}
          </div>

          <div className="login-item mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[10px] text-slate-600" style={{ animationDelay: '0.85s' }}>
            <span className="inline-flex items-center gap-1.5"><ShieldCheck size={12} />Secure sign-in · role-based access</span>
            <span>© {new Date().getFullYear()} {name}</span>
            {!reducedMotion() && (
              <button onClick={replay} className="inline-flex items-center gap-1 text-slate-500 underline-offset-4 transition hover:text-cyan-300 hover:underline">
                <RotateCcw size={11} />Replay intro
              </button>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}

const FIELD = 'h-12 w-full rounded-xl border border-white/10 bg-[#0b1424]/80 px-4 text-[14px] text-slate-100 outline-none transition placeholder:text-slate-600 hover:border-white/20 focus:border-cyan-400/60 focus:ring-4 focus:ring-cyan-400/10'

/** Midnight backdrop: ambient light, a faint dot grid and flowing light streaks, with gentle pointer parallax. */
function Backdrop() {
  const ref = useRef(null)
  useEffect(() => {
    if (reducedMotion() || !window.matchMedia('(pointer: fine)').matches) return
    let raf = 0
    const move = (e) => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const x = (e.clientX / window.innerWidth - 0.5) * 2, y = (e.clientY / window.innerHeight - 0.5) * 2
        ref.current?.style.setProperty('--px', x.toFixed(3)); ref.current?.style.setProperty('--py', y.toFixed(3))
      })
    }
    window.addEventListener('pointermove', move)
    return () => { window.removeEventListener('pointermove', move); cancelAnimationFrame(raf) }
  }, [])
  const layer = (depth) => ({ transform: `translate3d(calc(var(--px, 0) * ${depth}px), calc(var(--py, 0) * ${depth}px), 0)`, transition: 'transform 0.6s cubic-bezier(0.22,1,0.36,1)' })
  // two bundles of curves crossing in an X, like flowing fibre-optic light
  const bundleA = Array.from({ length: 9 }, (_, i) => `M-100 ${780 + i * 14} C 450 ${640 + i * 10}, 700 ${420 - i * 6}, 1700 ${60 + i * 16}`)
  const bundleB = Array.from({ length: 9 }, (_, i) => `M-100 ${90 + i * 16} C 520 ${210 + i * 8}, 900 ${470 + i * 6}, 1700 ${820 + i * 12}`)
  return (
    <div ref={ref} className="login-bg pointer-events-none absolute inset-0" aria-hidden="true">
      <div className="absolute inset-0" style={layer(-8)}>
        <div className="absolute -left-40 -top-40 h-[640px] w-[640px] rounded-full bg-[radial-gradient(circle,rgba(14,165,233,0.16),transparent_65%)]" />
        <div className="absolute -bottom-56 -right-40 h-[720px] w-[720px] rounded-full bg-[radial-gradient(circle,rgba(0,180,216,0.12),transparent_65%)]" />
        <div className="absolute left-1/2 top-1/2 h-[520px] w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(0,180,216,0.10),transparent_70%)]" />
      </div>
      <div className="absolute inset-0 opacity-40 [background:radial-gradient(rgba(148,163,184,0.13)_0.65px,transparent_0.65px)_0_0/18px_18px]" />
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" style={layer(14)}>
        <defs>
          <linearGradient id="lg-a" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#00b4d8" /><stop offset="0.6" stopColor="#22d3ee" /><stop offset="1" stopColor="#34d399" /></linearGradient>
          <linearGradient id="lg-b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0ea5e9" /><stop offset="1" stopColor="#22d3ee" /></linearGradient>
          <filter id="lg-glow" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.4" /></filter>
        </defs>
        {[['lg-a', bundleA], ['lg-b', bundleB]].map(([grad, paths]) => (
          <g key={grad}>
            {paths.map((d, i) => <path key={'base' + i} d={d} fill="none" stroke={`url(#${grad})`} strokeWidth={i % 3 ? 0.6 : 1} opacity="0.07" />)}
            <g filter="url(#lg-glow)" opacity="0.5">
              {paths.map((d, i) => (
                <path key={'flow' + i} d={d} pathLength="1" fill="none" stroke={`url(#${grad})`} strokeWidth={i % 3 ? 1.2 : 2}
                  className={`streak ${i % 2 ? 'streak-slow' : ''}`} style={{ animationDelay: `${-i * 1.3}s` }} />
              ))}
            </g>
          </g>
        ))}
      </svg>
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_35%,rgba(6,11,20,0.75)_100%)]" />
    </div>
  )
}
