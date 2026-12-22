import { useState } from 'react'
import { LogOut, CalendarX2, UserX } from 'lucide-react'
import { api } from '../../api'
import { useToast } from '../../context'
import { fmtDate, money } from '../../format'
import { ConfirmDialog, Field, Modal } from '../../components/ui'

export const DROP_REASONS = ['Accepted another offer', 'Counter-offer from current employer', 'Salary expectations', 'Personal reasons', 'Relocation', 'No longer responding']

/** A candidate waiting to join who turned the offer down: Dropped, with the reason; their position opens again. */
export function DropModal({ emp, onClose, onDone }) {
  const toast = useToast()
  const cur = emp.currentAssignment
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try { onDone(await api.post(`/api/employees/${emp.id}/drop`, { reason: reason.trim() })) }
    catch (e) { toast.error('Could not mark as dropped', Object.values(e.fieldErrors || {})[0] || e.message) }
    finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`${emp.fullName} dropped the offer`}
      footer={<>
        <button className="btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="btn-danger" disabled={busy || !reason.trim()} onClick={save} title={!reason.trim() ? 'Give the reason' : undefined}>
          <UserX className="h-4 w-4" />Mark as dropped</button>
      </>}>
      <div className="space-y-4 text-sm">
        <ul className="list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-400">
          <li>Their status becomes <b>Dropped</b>; the profile is kept read-only, like a resigned person's.</li>
          <li>Their start on {cur ? <b>{cur.poNumber} / line {cur.lineNumber}</b> : 'the PO line'} ({fmtDate(emp.hireDate)}) is removed, so nothing is billed for them.</li>
          <li>Their position opens again on <b>Opened Positions</b>, now replacing {emp.fullName}.</li>
        </ul>
        <Field label="Reason" hint="Required">
          <textarea className="input" rows={2} maxLength={500} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why didn't they join?" />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {DROP_REASONS.map((r) => (
            <button key={r} type="button" onClick={() => setReason(r)}
              className={`rounded-full px-2.5 py-1 text-xs ring-1 ${reason === r ? 'bg-indigo-600 text-white ring-indigo-600' : 'text-slate-600 ring-slate-200 hover:bg-slate-100 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800'}`}>{r}</button>
          ))}
        </div>
      </div>
    </Modal>
  )
}

/** The Resign button: marks someone as resigned, with or without their last working day. */
export function ResignModal({ emp, canSetDate, onClose, onDone }) {
  const toast = useToast()
  const cur = emp.currentAssignment
  const [reason, setReason] = useState(emp.resignationReason || '')
  const [day, setDay] = useState('')
  const [replace, setReplace] = useState(null)   // must be answered: open a vacancy to replace them?
  const [dup, setDup] = useState(null)           // the line already has an open vacancy: confirm another
  const [busy, setBusy] = useState(false)
  const save = async (allowDuplicateVacancy = false) => {
    setBusy(true)
    try {
      const res = await api.put(`/api/employees/${emp.id}/resign`, { reason: reason.trim() || null, requireReplacement: replace, allowDuplicateVacancy })
      let messages = res.messages || []
      if (day) {   // the date is known: set it now (the replacement decision above is kept)
        try {
          const set = await api.put(`/api/employees/${emp.id}/last-working-day`, { lastWorkingDay: day, requireReplacement: null })
          messages = [...messages.slice(0, 1), ...(set.messages || [])]
        } catch (e) {
          toast.error('Marked as resigned, but the last working day was not saved', Object.values(e.fieldErrors || {})[0] || e.message)
        }
      }
      onDone(messages, !!day, replace === true)
    } catch (e) {
      if (e.fieldErrors?.duplicateVacancy) { setDup(e.fieldErrors.duplicateVacancy); return }
      toast.error('Could not mark as resigned', Object.values(e.fieldErrors || {})[0] || e.message)
    } finally { setBusy(false) }
  }
  const choice = (value, label, hint) => (
    <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 ${replace === value ? 'border-indigo-400 bg-indigo-50 dark:border-indigo-500/60 dark:bg-indigo-500/10' : 'border-slate-200 dark:border-slate-700'}`}>
      <input type="radio" name="replace" className="mt-0.5" checked={replace === value} onChange={() => setReplace(value)} />
      <span><b>{label}</b><span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span></span>
    </label>
  )
  return (
    <>
      <Modal open={!dup} onClose={onClose} title={`Mark ${emp.fullName} as resigned`}
        footer={<>
          <button className="btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy || replace === null} onClick={() => save()}
            title={replace === null ? 'Answer whether a replacement is needed' : undefined}><LogOut className="h-4 w-4" />Resign</button>
        </>}>
        <div className="space-y-4 text-sm">
          <p className="text-slate-600 dark:text-slate-400">
            They move to <b>Resigning</b> and stay on their PO line, billed as usual, until their last working day.
          </p>
          <Field label="Reason (optional)">
            <textarea className="input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {canSetDate && (
            <Field label="Last working day (if known)">
              <input type="date" className="input" min={emp.hireDate} value={day} onChange={(e) => setDay(e.target.value)} />
            </Field>
          )}
          <div>
            <p className="label">Create a vacant position to replace them?</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {choice(true, 'Yes, open a vacancy', cur
                ? `On ${cur.poNumber}, line ${cur.lineNumber} at ${money(cur.monthlyRate, cur.currency)}/mo, available from the day after the last working day${day ? ` (${fmtDate(day)})` : ' once it is set'}.`
                : 'They have no active PO line, so no vacancy can be opened.')}
              {choice(false, 'No replacement', 'The PO slot is released after the last working day.')}
            </div>
            <p className="mt-1 text-xs text-slate-500">If the resignation is undone, a vacancy opened here is removed.</p>
          </div>
          {!day && (
            <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <CalendarX2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>No last working day yet: the profile will show it as missing, and people who get the
                “Resigned without a last working day” notification will be reminded until it is set.</span>
            </p>
          )}
        </div>
      </Modal>
      <ConfirmDialog open={!!dup} onClose={() => setDup(null)} onConfirm={() => { setDup(null); save(true) }} busy={busy} danger={false}
        title="This line already has an open vacancy" confirmLabel="Open another vacancy">
        <p>{dup}</p>
        <p className="text-xs">If the existing vacancy is already meant to replace {emp.fullName}, cancel this and choose <b>No replacement</b>.</p>
      </ConfirmDialog>
    </>
  )
}
