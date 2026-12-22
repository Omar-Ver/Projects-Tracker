// On My profile: a username of your own to sign in with instead of your e-mail, and fingerprint sign-in for this device.
import { useEffect, useState } from 'react'
import { AtSign, Fingerprint, Trash2 } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useToast } from '../context'
import { fmtDateTime } from '../format'
import { addFingerprint, fingerprintSupport } from '../lib/passkey'
import { ConfirmDialog, Field, Modal } from './ui'

const WHY_NOT = {
  address: "Your browser allows fingerprints only when the app is opened at http://localhost, or at an https:// address with a name instead of numbers.",
  device: "No fingerprint is set up on this device. In Windows, set it up under Settings › Accounts › Sign-in options, then come back.",
}

export default function SignInOptions({ profile, onProfile, surface, festive, muted }) {
  const toast = useToast()
  const { refresh } = useAuth()
  const [naming, setNaming] = useState(false)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState(null)
  const [busy, setBusy] = useState(false)
  const [devices, setDevices] = useState([])
  const [support, setSupport] = useState(null)
  const load = () => api.get('/api/me/passkeys').then(setDevices).catch(() => {})
  useEffect(() => { load(); fingerprintSupport().then(setSupport) }, [])

  const remove = async () => {
    setBusy(true)
    try { await api.del(`/api/me/passkeys/${removing.id}`); toast.success('Fingerprint sign-in removed', removing.label); setRemoving(null); load() }
    catch (e) { toast.error('Could not remove it', errorText(e)) } finally { setBusy(false) }
  }
  const line = festive ? 'border-white/10' : 'border-slate-200 dark:border-slate-800'
  const icon = `mt-0.5 h-5 w-5 shrink-0 ${festive ? 'text-amber-200' : 'text-cyan-700 dark:text-cyan-300'}`

  return (
    <section className={`${surface} p-4 sm:p-5`}>
      <h2 className={`font-semibold ${festive ? 'font-serif text-lg text-white' : ''}`}>Signing in</h2>
      <div className="mt-3 flex flex-wrap items-start gap-3">
        <AtSign className={icon} />
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-sm font-medium">{profile.loginName ? <>Username <span className="font-mono">{profile.loginName}</span></> : 'No username yet'}</p>
          <p className={`text-xs ${muted}`}>{profile.loginName ? 'Use it' : 'Choose one to use'} under Username on the sign-in page. <span className="[overflow-wrap:anywhere]">{profile.username}</span> keeps working too.</p>
        </div>
        <button className="btn-secondary" onClick={() => setNaming(true)}>{profile.loginName ? 'Change' : 'Choose a username'}</button>
      </div>
      <div className={`mt-4 flex flex-wrap items-start gap-3 border-t pt-4 ${line}`}>
        <Fingerprint className={icon} />
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-sm font-medium">Fingerprint</p>
          <p className={`text-xs ${muted}`}>{support && support !== 'yes' ? WHY_NOT[support] : 'Sign in by touching the reader of this device. Your fingerprint never leaves it.'}</p>
          {devices.length > 0 && (
            <ul className="mt-2 space-y-1.5">
              {devices.map((d) => (
                <li key={d.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0"><span className="font-medium">{d.label}</span> <span className={`text-xs ${muted}`}>added {fmtDateTime(d.createdAt)}{d.lastUsedAt ? ` · last used ${fmtDateTime(d.lastUsedAt)}` : ' · not used yet'}</span></span>
                  <button className="shrink-0 rounded p-1.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10" onClick={() => setRemoving(d)} aria-label={`Remove ${d.label}`} title="Remove"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button className="btn-secondary" disabled={support !== 'yes'} onClick={() => setAdding(true)}>Add this device</button>
      </div>
      {naming && <UsernameModal profile={profile} onClose={() => setNaming(false)} onSaved={(p) => { onProfile(p); setNaming(false); refresh() }} />}
      {adding && <AddFingerprintModal onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load() }} />}
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} onConfirm={remove} busy={busy} title="Remove fingerprint sign-in?" confirmLabel="Remove">
        {removing?.label} can no longer sign you in with a fingerprint. Your password still works, and you can add the device again.
      </ConfirmDialog>
    </section>
  )
}

function UsernameModal({ profile, onClose, onSaved }) {
  const toast = useToast()
  const [name, setName] = useState(profile.loginName || '')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const save = async (value) => {
    setBusy(true); setError(null)
    try {
      const p = await api.put('/api/me/username', { loginName: value })
      toast.success(value ? 'Username saved' : 'Username removed', value ? `You can now sign in as ${p.loginName}.` : undefined)
      onSaved(p)
    } catch (e) { setError(e.fieldErrors?.loginName || errorText(e)) } finally { setBusy(false) }
  }
  const ready = name.trim() && name.trim().toLowerCase() !== profile.loginName
  return (
    <Modal open onClose={onClose} title="Your username"
      footer={<>
        {profile.loginName && <button className="btn-ghost mr-auto text-rose-600 dark:text-rose-400" disabled={busy} onClick={() => save('')}>Remove username</button>}
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!ready || busy} onClick={() => save(name.trim())}>{busy ? 'Saving…' : 'Save username'}</button>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); if (ready && !busy) save(name.trim()) }}>
        <Field label="Username" required error={error} hint="3 to 30 letters, digits, dots, dashes or underscores. Capitals don't matter.">
          <input className="input sm:w-72" value={name} maxLength={30} autoFocus autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={(e) => { setName(e.target.value); setError(null) }} />
        </Field>
      </form>
    </Modal>
  )
}

function AddFingerprintModal({ onClose, onAdded }) {
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const add = async (e) => {
    e?.preventDefault()
    if (!password || busy) return
    setBusy(true); setError(null)
    try {
      const d = await api.post('/api/me/passkeys', await addFingerprint(await api.post('/api/me/passkeys/options', { password })))
      toast.success('Fingerprint added', `${d.label}: choose "Sign in with fingerprint" next time.`)
      onAdded()
    } catch (err) { setError(err.fieldErrors?.password || errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Add this device's fingerprint"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!password || busy} onClick={add}><Fingerprint className="h-4 w-4" />{busy ? 'Follow your device…' : 'Continue'}</button></>}>
      <form className="space-y-3" onSubmit={add}>
        <Field label="Your password" required error={error} hint="To be sure it's you. Your device then asks for your finger.">
          <input type="password" className="input sm:w-72" value={password} autoFocus autoComplete="current-password" onChange={(e) => { setPassword(e.target.value); setError(null) }} />
        </Field>
        <p className="text-sm text-slate-600 dark:text-slate-400">Anyone whose finger, face or PIN unlocks this device can then sign in as you here. Don't add a shared computer.</p>
      </form>
    </Modal>
  )
}
