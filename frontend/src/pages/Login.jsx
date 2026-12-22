import { useEffect, useRef, useState } from 'react'
import { RotateCcw, ShieldCheck } from 'lucide-react'
import { api } from '../api'
import { useAuth, useSettings } from '../context'
import { BrandName, Mark, MOTTO } from './login/Brand'
import IntroStage from './login/IntroStage'
import Scene from './login/Scene'
import SignInForm from './login/SignInForm'
import { createIntro } from './login/intro'
import './login/login.css'

const INTRO_KEY = 'poms.intro.played'   // once per browser session
const introPlayed = () => { try { return sessionStorage.getItem(INTRO_KEY) === '1' } catch { return true } }
const markPlayed = () => { try { sessionStorage.setItem(INTRO_KEY, '1') } catch { /* storage unavailable */ } }
const WAIT = 900, WAIT_SERVER = 3000   // ms the opening film waits at most: for picture and fonts; for the company name and logo

export default function Login() {
  const { login, fingerprintLogin, demoLogin, expired } = useAuth()
  const { settings } = useSettings()
  const name = settings?.companyName || 'Advansys ESC'
  const logo = settings?.logoDataUrl || null

  const root = useRef(null), intro = useRef(null), sending = useRef(false)
  // the film plays by itself once per browser session, never after a session timeout; afterwards only on "Replay intro"
  const [auto] = useState(() => !expired && !introPlayed())
  const [sound, setSound] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [demo, setDemo] = useState([])

  useEffect(() => { api.get('/api/auth/demo-accounts').then(setDemo).catch(() => setDemo([])) }, [])

  useEffect(() => {
    const film = createIntro(root.current, { onSound: setSound })
    intro.current = film
    if (!auto) document.getElementById('login-user')?.focus({ preventScroll: true })
    const timer = auto && setTimeout(() => { markPlayed(); film.begin() }, WAIT_SERVER)
    return () => { clearTimeout(timer); film.destroy() }
  }, [auto])
  // sooner once the company name and logo are here (never before: the logo must not change during the film)
  useEffect(() => {
    if (!auto || !settings) return undefined
    let current = true
    const start = () => { markPlayed(); intro.current?.begin() }
    const timer = setTimeout(start, WAIT)
    const images = [...root.current.querySelectorAll('[data-i="earth"], [data-i="reveal"]')].map((i) => i.decode?.())
    Promise.all([...images, document.fonts?.load('700 40px Manrope'), document.fonts?.load('500 14px Inter')])
      .then(() => { if (current) start() }).catch(() => { /* it starts after WAIT */ })
    return () => { current = false; clearTimeout(timer) }
  }, [auto, settings])

  /** false when it failed; the message is shown above the fields. */
  const run = async (fn) => {
    if (sending.current) return undefined
    sending.current = true
    setBusy(true)
    setError(null)
    try { await fn(); return true } catch (err) { setError(err.message); return false } finally { sending.current = false; setBusy(false) }
  }

  return (
    // data-intro is only the starting state: intro.js changes it from here on
    <div ref={root} className="lgn" data-intro={auto ? 'idle' : 'completed'} style={logo ? { '--logo': `url("${logo}")` } : undefined}>
      <Scene logo={logo} />

      <main className="lgn-login" data-i="login">
        <section className="lgn-card" data-i="card" aria-label="Sign in">
          <header className="lgn-brand">
            <div className="lgn-badge"><Mark logo={logo} name={name} data-i="card-logo" /></div>
            <h1 className="lgn-name" data-i="card-name"><BrandName name={name} /></h1>
            <p className="lgn-tag" data-i="item">{MOTTO.join(' · ')}</p>
          </header>

          <SignInForm busy={busy} error={error} expired={expired} onSubmit={(u, p) => run(() => login(u, p))} onFingerprint={() => run(fingerprintLogin)} />

          {demo.length > 0 && (
            <div className="lgn-demo">
              <p>Demo access</p>
              <div>
                {demo.map((d) => (
                  <button key={d.username} type="button" disabled={busy} onClick={() => run(() => demoLogin(d.username))}>{d.roleLabel}<small>{d.username}</small></button>
                ))}
              </div>
              <p className="lgn-why">Shown only while the server runs with DEMO_LOGINS=true. Turn it off for real use.</p>
            </div>
          )}

          <div className="lgn-sec" data-i="item" aria-hidden="true"><ShieldCheck className="lgn-i" /></div>
          <p className="lgn-secmsg" data-i="item">Your information is protected with enterprise-grade security.</p>
        </section>

        <footer className="lgn-foot" data-i="item">
          <span><ShieldCheck className="lgn-i" />Secure sign-in · Role-based access</span>
          <span className="lgn-sep" />
          <span>© {new Date().getFullYear()} {name}</span>
          <span className="lgn-sep" />
          <button type="button" onClick={(e) => intro.current?.play(e.currentTarget)}><RotateCcw className="lgn-i" />Replay intro</button>
        </footer>
      </main>

      <IntroStage name={name} logo={logo} sound={sound} onSound={() => intro.current?.toggleSound()} onStop={() => intro.current?.stop()} onSkip={() => intro.current?.skip()} />
    </div>
  )
}
