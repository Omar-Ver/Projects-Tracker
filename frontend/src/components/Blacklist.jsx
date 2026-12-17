// The blacklist: people who can't be added again or re-hired without an approved request.
// - BlacklistModal: put someone on the blacklist (with the reason)
// - ApprovalRows: requests waiting for a decision, with Approve / Decline (bell and profile)
// - BlacklistedAddDialog: Add candidate matched a blacklisted person's phone / e-mail -> send for approval or cancel
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Ban, ShieldAlert, ShieldCheck, Send, X, Check } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, fmtDateTime } from '../format'
import { Field, Modal } from './ui'
import { NOTIFICATIONS_CHANGED } from './FilledNotices'

const changed = () => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))

/** Put someone on the blacklist. */
export function BlacklistModal({ emp, onClose, onDone }) {
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      await api.put(`/api/employees/${emp.id}/blacklist`, { reason: reason.trim() })
      toast.success('Blacklisted', `${emp.fullName} can't be added again or re-hired without approval.`)
      onDone()
    } catch (e) { toast.error('Could not blacklist', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Blacklist ${emp.fullName}`}
      footer={<>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-danger" disabled={!reason.trim() || busy} onClick={save}><Ban className="h-4 w-4" />Blacklist</button>
      </>}>
      <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-slate-300">
        <li>They can't be re-hired, or added again with the same phone or e-mail, unless someone allowed to approve says yes.</li>
        <li>Anyone who tries is asked to send it for approval instead.</li>
        {emp.status !== 'RESIGNED' && <li>Nothing changes for them now: this applies once they have left.</li>}
      </ul>
      <Field label="Reason" required hint="Seen only by people who blacklist or approve.">
        <textarea className="input min-h-[80px]" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)}
          placeholder="Why can't they come back?" autoFocus />
      </Field>
    </Modal>
  )
}

/** Approve / decline one request (decline needs a reason, which the requester sees). */
function Decide({ a, onDone }) {
  const toast = useToast()
  const { refresh } = useSystem()
  const [mode, setMode] = useState(null)   // 'approve' | 'decline'
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try {
      if (mode === 'approve') {
        await api.post(`/api/rehire-requests/${a.id}/approve`, { note: note.trim() || null })
        toast.success('Approved', `${a.fullName} is back: ${a.summary}`)
      } else {
        await api.post(`/api/rehire-requests/${a.id}/decline`, { note: note.trim() })
        toast.info('Declined', `${a.requestedBy} is told ${a.fullName} won't be added.`)
      }
      setMode(null); changed(); refresh(); onDone?.()
    } catch (e) {
      // e.g. the position was filled meanwhile: the request stays waiting
      toast.error(mode === 'approve' ? 'Could not carry it out' : 'Could not decline', errorText(e))
    } finally { setBusy(false) }
  }
  if (!mode) return (
    <div className="flex gap-2">
      <button className="btn-primary !py-1 text-xs" onClick={() => setMode('approve')}><Check className="h-3.5 w-3.5" />Approve</button>
      <button className="btn-secondary !py-1 text-xs" onClick={() => setMode('decline')}><X className="h-3.5 w-3.5" />Decline</button>
    </div>
  )
  return (
    <div className="mt-2 w-full space-y-2">
      <textarea className="input min-h-[56px] text-sm" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} autoFocus
        placeholder={mode === 'approve' ? 'Note (optional)' : 'Why not? The requester sees this.'} />
      <div className="flex gap-2">
        <button className={mode === 'approve' ? 'btn-primary !py-1 text-xs' : 'btn-danger !py-1 text-xs'} disabled={busy || (mode === 'decline' && !note.trim())} onClick={go}>
          {mode === 'approve' ? 'Approve and re-hire' : 'Decline'}
        </button>
        <button className="btn-secondary !py-1 text-xs" onClick={() => { setMode(null); setNote('') }}>Back</button>
      </div>
    </div>
  )
}

/** Requests waiting for a decision. */
export function ApprovalRows({ items, onOpen, onDone, showWho = true }) {
  const toast = useToast()
  const withdraw = async (a) => {
    try { await api.del(`/api/rehire-requests/${a.id}`); toast.info('Withdrawn', `The request to re-hire ${a.fullName} was taken back.`); changed(); onDone?.() }
    catch (e) { toast.error('Could not withdraw', errorText(e)) }
  }
  return (
    <ul className="divide-y divide-slate-100 rounded-xl border border-amber-200 dark:divide-slate-800 dark:border-amber-500/20">
      {items.map((a) => (
        <li key={a.id} className="flex flex-wrap items-start gap-3 bg-amber-50/50 p-3 dark:bg-amber-500/[.06]">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">{a.source === 'ADD' ? 'Add' : 'Re-hire'}</span>
              {showWho && <Link to={`/employees/${a.employeePk}`} onClick={onOpen} className="font-semibold text-indigo-600 hover:underline dark:text-cyan-300">{a.fullName}</Link>}
              {showWho && <span className="font-mono text-xs text-slate-500">{a.employeeId}</span>}
              <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">Blacklisted</span>
            </p>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{a.summary}</p>
            {a.blacklistReason && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">Blacklisted for: <b>{a.blacklistReason}</b></p>}
            <p className="mt-1 text-xs text-slate-500">asked by {a.requestedBy} · {fmtDateTime(a.requestedAt)}</p>
          </div>
          {a.canDecide && <Decide a={a} onDone={onDone} />}
          {!a.canDecide && a.mine && <button className="btn-secondary !py-1 text-xs" onClick={() => withdraw(a)}>Withdraw</button>}
          {!a.canDecide && !a.mine && <span className="text-xs text-slate-500">Waiting for approval</span>}
        </li>
      ))}
    </ul>
  )
}

/** Bell section: requests waiting for this approver. */
export function ApprovalNotices({ items, onOpen }) {
  if (!items?.length) return null
  return (
    <div className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><ShieldAlert className="h-4 w-4 text-amber-500" />Blacklisted people waiting for your approval ({items.length})</h3>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Someone wants to add or re-hire a blacklisted person. <b>Approve</b> carries out the re-hire straight away;
        <b> Decline</b> needs a reason, which they are told.
      </p>
      <ApprovalRows items={items} onOpen={onOpen} />
    </div>
  )
}

/** The profile's blacklist banner. */
export function BlacklistBanner({ emp, requests, canUnblacklist, onChanged }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const pending = (requests || []).filter((r) => r.status === 'PENDING')
  const remove = async () => {
    setBusy(true)
    try { await api.del(`/api/employees/${emp.id}/blacklist`); toast.success('Taken off the blacklist', `${emp.fullName} can be re-hired again.`); onChanged() }
    catch (e) { toast.error('Could not change it', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <div className="card mb-4 border-rose-200 bg-rose-50/70 p-4 dark:border-rose-500/30 dark:bg-rose-500/[.07]">
      <div className="flex flex-wrap items-start gap-3">
        <Ban className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
        <div className="min-w-0 flex-1 text-sm text-rose-900 dark:text-rose-200">
          <p className="font-semibold">Blacklisted{emp.blacklistedOn && <> on {fmtDate(emp.blacklistedOn)}</>}{emp.blacklistedBy && <> by {emp.blacklistedBy}</>}</p>
          {emp.blacklistReason && <p className="mt-0.5">Reason: <b>{emp.blacklistReason}</b></p>}
          <p className="mt-0.5 text-rose-800/80 dark:text-rose-200/80">They can't be re-hired, or added again with the same phone or e-mail, without an approved request.</p>
        </div>
        {canUnblacklist && <button className="btn-secondary !py-1 text-xs" disabled={busy} onClick={remove}><ShieldCheck className="h-3.5 w-3.5" />Take off the blacklist</button>}
      </div>
      {pending.length > 0 && <div className="mt-3"><ApprovalRows items={pending} showWho={false} onDone={onChanged} /></div>}
    </div>
  )
}

/** Sends a re-hire of a blacklisted person for approval. */
export async function sendForApproval(employeePk, source, rehire, summary) {
  const r = await api.post('/api/rehire-requests', { employeePk, source, rehire, summary })
  changed()
  return r
}

/** Add candidate: the phone / e-mail belongs to a blacklisted person. */
export function BlacklistedAddDialog({ match, onSend, onCancel, busy }) {
  const { can } = useAuth()
  const fields = (match.fields || []).map((f) => (f === 'email' ? 'e-mail' : f)).join(' and ')
  return (
    <Modal open onClose={onCancel} title="Blacklisted candidate"
      footer={match.canRequest ? <>
        <button className="btn-secondary" onClick={onCancel}>Cancel adding</button>
        <button className="btn-primary" disabled={busy} onClick={onSend}><Send className="h-4 w-4" />Send for approval</button>
      </> : <button className="btn-primary" onClick={onCancel}>OK</button>}>
      <div className="flex gap-3">
        <ShieldAlert className="h-8 w-8 shrink-0 text-rose-600" />
        <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
          <p>
            The {fields} belong{(match.fields || []).length > 1 ? '' : 's'} to <Link to={`/employees/${match.employeePk}`} className="font-semibold text-indigo-600 hover:underline dark:text-cyan-300">{match.fullName}</Link>{' '}
            <span className="font-mono text-xs text-slate-500">{match.employeeId}</span>, who is <b className="text-rose-700 dark:text-rose-300">blacklisted</b>.
          </p>
          {match.reason && <p>Reason: <b>{match.reason}</b></p>}
          {match.canRequest ? <>
            <p>This candidate <b>can't be added without approval</b>.</p>
            <p className="text-slate-600 dark:text-slate-400">
              <b>Send for approval</b>: once approved, they are re-hired on their existing profile with the details you entered
              (hire date, title, position, salary); you are told in the bell either way. <b>Cancel adding</b> clears the form.
            </p>
            {!can.emp.add && !can.emp.fill && <p className="text-amber-700">You may not add candidates, so you can't send it.</p>}
          </> : <p>They are still working here ({String(match.status || '').toLowerCase().replace(/_/g, ' ')}), so they can't be added again.</p>}
        </div>
      </div>
    </Modal>
  )
}
