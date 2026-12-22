import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Clock, Eye, EyeOff, Fingerprint, LoaderCircle, Lock, LogIn, Mail, User } from 'lucide-react'

import { fingerprintSupport } from '../../lib/passkey'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const BY = {
  email: { label: 'Email', icon: Mail, placeholder: 'you@company.com', inputMode: 'email', missing: 'Enter your email' },
  username: { label: 'Username', icon: User, placeholder: 'Your username', inputMode: 'text', missing: 'Enter your username' },
}

/**
 * Always opens on Email, which takes an e-mail address only; Username is for the username people pick in their profile.
 * onSubmit(name, password) and onFingerprint() resolve to true when it worked. The fingerprint button shows only where
 * the device and the address allow it.
 */
export default function SignInForm({ busy, error, expired, onSubmit, onFingerprint }) {
  const [by, setBy] = useState('email')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const [caps, setCaps] = useState(false)
  const [help, setHelp] = useState(false)
  const [missing, setMissing] = useState({})
  const [finger, setFinger] = useState(false)
  useEffect(() => { fingerprintSupport().then((s) => setFinger(s === 'yes')) }, [])
  const userRef = useRef(null), passRef = useRef(null)
  const { label, icon: ByIcon, placeholder, inputMode, missing: userMissing } = BY[by]

  const choose = (k) => {
    setBy(k)
    setMissing({})
    userRef.current?.focus()
  }
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    const gaps = { user: !username.trim() ? userMissing : by === 'email' && !EMAIL.test(username.trim()) && 'Enter a full email address. To use a username, choose Username above.', pass: !password && 'Enter your password' }
    setMissing(gaps)
    if (gaps.user || gaps.pass) { (gaps.user ? userRef : passRef).current?.focus(); return }
    if (await onSubmit(username, password) === false) { setPassword(''); passRef.current?.focus() }
  }
  const watchCaps = (e) => setCaps(!!e.getModifierState?.('CapsLock'))

  return (
    <form onSubmit={submit} noValidate>
      <div className={`lgn-tabs ${by === 'username' ? 'lgn-by-name' : ''}`} data-i="item" role="group" aria-label="Sign in with">
        {Object.entries(BY).map(([k, t]) => (
          <button key={k} type="button" aria-pressed={by === k} onClick={() => choose(k)}><t.icon className="lgn-i" />{t.label}</button>
        ))}
        <i />
      </div>

      {expired && !error && <p className="lgn-note lgn-warm" role="status"><Clock className="lgn-i" />Your session ended. Please sign in again.</p>}
      {error && <p className="lgn-note" role="alert"><AlertCircle className="lgn-i" />{error}</p>}

      <div className="lgn-f" data-i="item">
        <label htmlFor="login-user">{label}</label>
        <div className="lgn-box">
          <ByIcon className="lgn-i" />
          <input id="login-user" data-i="first-field" ref={userRef} autoComplete="username" autoCapitalize="none" spellCheck={false} inputMode={inputMode} placeholder={placeholder}
            aria-required="true" aria-invalid={!!missing.user} aria-describedby={missing.user ? 'login-user-error' : undefined}
            value={username} onChange={(e) => { setUsername(e.target.value); setMissing((m) => ({ ...m, user: false })) }} />
        </div>
        {missing.user && <p id="login-user-error" className="lgn-hint">{missing.user}</p>}
      </div>

      <div className="lgn-f" data-i="item">
        <label htmlFor="login-pass">Password</label>
        <div className="lgn-box">
          <Lock className="lgn-i" />
          <input id="login-pass" className="lgn-pw" ref={passRef} type={shown ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password"
            aria-required="true" aria-invalid={!!missing.pass} aria-describedby={[missing.pass && 'login-pass-error', caps && 'login-caps'].filter(Boolean).join(' ') || undefined}
            onKeyDown={watchCaps} onKeyUp={watchCaps} onBlur={() => setCaps(false)}
            value={password} onChange={(e) => { setPassword(e.target.value); setMissing((m) => ({ ...m, pass: false })) }} />
          <button type="button" className="lgn-eye" onClick={() => setShown((s) => !s)} aria-label={shown ? 'Hide password' : 'Show password'} title={shown ? 'Hide password' : 'Show password'}>
            {shown ? <EyeOff className="lgn-i" /> : <Eye className="lgn-i" />}
          </button>
        </div>
        {missing.pass && <p id="login-pass-error" className="lgn-hint">{missing.pass}</p>}
        {caps && <p id="login-caps" className="lgn-hint lgn-caps">Caps Lock is on</p>}
      </div>

      <div data-i="item">
        <button type="submit" className="lgn-go" disabled={busy}>
          {busy ? <LoaderCircle className="lgn-i lgn-spin" /> : <LogIn className="lgn-i" />}<span aria-live="polite">{busy ? 'SIGNING IN…' : 'SIGN IN'}</span>
        </button>
        {finger && (
          <button type="button" className="lgn-finger" disabled={busy} onClick={() => { setMissing({}); onFingerprint() }}><Fingerprint className="lgn-i" />Sign in with fingerprint</button>
        )}
        <button type="button" className="lgn-help" aria-expanded={help} aria-controls="login-help" onClick={() => setHelp((h) => !h)}>Forgot your password?</button>
        <p id="login-help" className="lgn-note lgn-cool" hidden={!help}>Ask an administrator to reset it. They will give you a temporary password.</p>
      </div>
    </form>
  )
}
