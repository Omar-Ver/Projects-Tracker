import { useState } from 'react'
import { KeyRound, LogOut } from 'lucide-react'
import { api } from '../api'
import { useAuth, useToast } from '../context'
import { Field, Modal, Spinner } from './ui'
import BrandMark from './BrandMark'

function usePasswordForm(onDone) {
  const toast = useToast()
  const { refresh } = useAuth()
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const mismatch = f.confirm && f.newPassword !== f.confirm
  const submit = async (e) => {
    e?.preventDefault()
    if (mismatch) return
    setBusy(true)
    try {
      await api.post('/api/auth/change-password', { currentPassword: f.currentPassword, newPassword: f.newPassword })
      toast.success('Password changed', 'Use your new password next time you sign in.')
      setF({ currentPassword: '', newPassword: '', confirm: '' })
      setErrors({})
      await refresh()
      onDone?.()
    } catch (err) {
      setErrors(err.fieldErrors || {})
      toast.error('Could not change password', Object.values(err.fieldErrors || {})[0] || err.message)
    } finally { setBusy(false) }
  }
  const valid = f.currentPassword && f.newPassword.length >= 8 && f.newPassword === f.confirm
  return { f, set, errors, busy, submit, valid, mismatch }
}

function Fields({ form }) {
  const { f, set, errors, mismatch } = form
  return (
    <div className="space-y-4">
      <Field label="Current password" error={errors.currentPassword}>
        <input type="password" className={`input ${errors.currentPassword ? 'input-error' : ''}`} autoComplete="current-password" value={f.currentPassword} onChange={set('currentPassword')} />
      </Field>
      <Field label="New password" error={errors.newPassword} hint="At least 8 characters, with letters and numbers.">
        <input type="password" className={`input ${errors.newPassword ? 'input-error' : ''}`} autoComplete="new-password" value={f.newPassword} onChange={set('newPassword')} />
      </Field>
      <Field label="Repeat new password" error={mismatch ? 'The passwords don’t match.' : null}>
        <input type="password" className={`input ${mismatch ? 'input-error' : ''}`} autoComplete="new-password" value={f.confirm} onChange={set('confirm')} />
      </Field>
    </div>
  )
}

/** Full-page screen shown after signing in with a temporary password. */
export function ForcePasswordChange() {
  const { user, logout } = useAuth()
  const form = usePasswordForm()
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center"><BrandMark size="lg" /></div>
        <form onSubmit={form.submit} className="card space-y-4 p-6">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold"><KeyRound className="h-5 w-5 text-indigo-500" />Choose a new password</h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Hi {user.fullName}, you signed in with a temporary password. Choose your own to continue.</p>
          </div>
          <Fields form={form} />
          <button className="btn-primary w-full" disabled={form.busy || !form.valid}>{form.busy && <Spinner className="h-4 w-4" />}Save and continue</button>
          <button type="button" className="btn-ghost w-full" onClick={logout}><LogOut className="h-4 w-4" />Sign out</button>
        </form>
      </div>
    </div>
  )
}

/** Self-service password change from the user menu. */
export function ChangePasswordModal({ open, onClose }) {
  const form = usePasswordForm(onClose)
  return (
    <Modal open={open} onClose={onClose} title="Change password"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={form.busy || !form.valid} onClick={form.submit}>Change password</button></>}>
      <Fields form={form} />
    </Modal>
  )
}
