// Vacancy pop-ups: cancelling one (a reason is required) and setting who it replaces / who filled it.
import { useEffect, useMemo, useState } from 'react'
import { Ban, Check, Link2, Pause, Search, X } from 'lucide-react'
import { api, errorText } from '../api'
import { useSystem, useToast } from '../context'
import { fmtDate, posId } from '../format'
import { ConfirmDialog, Field, Modal, Spinner } from './ui'

const where = (v) => v.poMissing ? `${v.projectName || 'no project'} (no PO yet)` : `${v.poNumber} line ${v.lineNumber}`
const QUICK_REASONS = ['Client cancelled the position', 'Budget or headcount cut', 'The leaver is staying', 'Filled through another vacancy', 'Opened by mistake']

/** Cancel an open vacancy; the reason is kept on it and in the history. vacancy: { id, role, poNumber, lineNumber, projectName, poMissing } */
export function CancelVacancyModal({ vacancy, onClose, onDone }) {
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (!reason.trim()) { setError('Give the reason for cancelling.'); return }
    setBusy(true); setError('')
    try {
      await api.post(`/api/vacancies/${vacancy.id}/cancel`, { reason: reason.trim() })
      toast.success('Vacancy cancelled', `${posId(vacancy.id)} on ${where(vacancy)}`)
      onDone()
    } catch (e) { setError(e.fieldErrors?.reason || ''); toast.error('Could not cancel', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Cancel vacancy ${posId(vacancy.id)}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Keep it open</button>
        <button className="btn-danger inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50" disabled={busy || !reason.trim()} onClick={save}>
          {busy ? <Spinner className="h-4 w-4" /> : <Ban className="h-4 w-4" />}Cancel vacancy</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400"><b>{vacancy.role}</b> on {where(vacancy)}{vacancy.vacatedByName ? <>, replacing <b>{vacancy.vacatedByName}</b></> : null}.
          {!vacancy.poMissing && ' The slot is released.'}</p>
        <Field label="Reason for cancelling" required error={error}>
          <textarea className="input min-h-[88px]" maxLength={500} autoFocus value={reason} onChange={(e) => { setReason(e.target.value); setError('') }}
            placeholder="Why is this position no longer needed?" />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_REASONS.map((r) => (
            <button key={r} type="button" onClick={() => { setReason(r); setError('') }}
              className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700">{r}</button>
          ))}
        </div>
        <p className="text-xs text-slate-500">The reason is saved on the vacancy and in the history.</p>
      </div>
    </Modal>
  )
}

/** Delete an open or on-hold position for good (its own permission: can.deletePositions). vacancy null = closed. */
export function DeleteVacancyDialog({ vacancy, onClose }) {
  const toast = useToast()
  const { refresh } = useSystem()
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      await api.del(`/api/vacancies/${vacancy.id}`)
      toast.success('Position deleted', `${vacancy.role} · ${posId(vacancy.id)}`)
      onClose(); refresh()
    } catch (e) { toast.error('Could not delete the position', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <ConfirmDialog open={!!vacancy} onClose={onClose} onConfirm={run} busy={busy} title={`Delete position ${posId(vacancy?.id)}?`} confirmLabel="Delete position">
      {vacancy && <>
        <p><b>{vacancy.role}</b> on {where(vacancy)}{vacancy.vacatedByName ? <>, replacing <b>{vacancy.vacatedByName}</b></> : null}, is removed for good.
          {!vacancy.poMissing && ' Its slot on the line is released.'} This can't be undone.</p>
        <p>To keep it in the list with a reason, use <b>Cancel vacancy</b> on the Opened Positions page instead.</p>
      </>}
    </ConfirmDialog>
  )
}

const HOLD_REASONS = ['Client paused hiring', 'Waiting for budget approval', 'Project on hold', 'Role being redefined']

/** Put an open vacancy on hold (the reason is optional); it keeps its slot but can't be filled until resumed. */
export function HoldVacancyModal({ vacancy, onClose, onDone }) {
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      await api.post(`/api/vacancies/${vacancy.id}/hold`, { reason: reason.trim() || null })
      toast.success('Vacancy on hold', `${posId(vacancy.id)} on ${where(vacancy)}`)
      onDone()
    } catch (e) { toast.error('Could not put it on hold', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Put vacancy ${posId(vacancy.id)} on hold`}
      footer={<><button className="btn-secondary" onClick={onClose}>Keep it open</button>
        <button className="btn-primary" disabled={busy} onClick={save}>
          {busy ? <Spinner className="h-4 w-4" /> : <Pause className="h-4 w-4" />}Put on hold</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400"><b>{vacancy.role}</b> on {where(vacancy)}{vacancy.vacatedByName ? <>, replacing <b>{vacancy.vacatedByName}</b></> : null}.
          {' '}It keeps its slot on the line but can't be filled until you resume it. The days on hold are counted separately from the days open.</p>
        <Field label="Reason (optional)">
          <textarea className="input min-h-[72px]" maxLength={500} autoFocus value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="Why is recruiting paused?" />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {HOLD_REASONS.map((r) => (
            <button key={r} type="button" onClick={() => setReason(r)}
              className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700">{r}</button>
          ))}
        </div>
      </div>
    </Modal>
  )
}

/**
 * Who the vacancy replaces and who filled it. Filling it closes it and links both people in their replacement
 * history; clearing who filled it opens it again.
 */
export function VacancyLinksModal({ vacancy, onClose, onDone }) {
  const toast = useToast()
  const [people, setPeople] = useState(null)
  const [leaver, setLeaver] = useState(null)
  const [filler, setFiller] = useState(null)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.get('/api/employees').then((list) => {
      setPeople(list)
      setLeaver(list.find((p) => p.employeeId === vacancy.vacatedByEmployeeId) || null)
      setFiller(list.find((p) => p.employeeId === vacancy.filledByEmployeeId) || null)
    }).catch(() => setPeople([]))
  }, [vacancy.vacatedByEmployeeId, vacancy.filledByEmployeeId])
  const changed = people && ((leaver?.employeeId || null) !== (vacancy.vacatedByEmployeeId || null) || (filler?.employeeId || null) !== (vacancy.filledByEmployeeId || null))
  const save = async () => {
    setBusy(true); setErrors({})
    try {
      const r = await api.put(`/api/vacancies/${vacancy.id}/links`, { vacatedByEmployeeId: leaver?.id ?? null, filledByEmployeeId: filler?.id ?? null })
      toast.success('Vacancy updated', `${posId(vacancy.id)}: ${r.status === 'FILLED' ? `filled by ${r.filledByName}` : 'open'}${r.vacatedByName ? `, replacing ${r.vacatedByName}` : ''}`)
      onDone()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not update', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Replacing / filled by · vacancy ${posId(vacancy.id)}`} width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!changed || busy} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}Save</button></>}>
      {!people ? <div className="flex justify-center p-6"><Spinner /></div> : (
        <div className="space-y-5 text-sm">
          <p className="text-slate-600 dark:text-slate-400"><b>{vacancy.role}</b> on {where(vacancy)}. Choosing who filled it closes the vacancy, and both
            people's profiles show who replaced whom. Clearing it opens the vacancy again.</p>
          <PersonPick label="Replacing (the person who left)" value={leaver} onChange={setLeaver} people={people} exclude={filler?.id}
            error={errors.vacatedByEmployeeId} hint="Who this position replaces, if anyone." />
          <PersonPick label="Filled by" value={filler} onChange={setFiller} people={people} exclude={leaver?.id}
            error={errors.filledByEmployeeId} hint="Who took the position. Leave empty while it's still open." />
        </div>
      )}
    </Modal>
  )
}

function PersonPick({ label, value, onChange, people, exclude, error, hint }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return people.filter((p) => p.id !== exclude && (!n || [p.fullName, p.employeeId, p.role, p.projectName].some((v) => v && v.toLowerCase().includes(n)))).slice(0, 100)
  }, [people, q, exclude])
  return (
    <div>
      <p className="label">{label}</p>
      {value && !open ? (
        <div className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 dark:border-indigo-400/30 dark:bg-indigo-500/10">
          <Check className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-300" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{value.fullName} <span className="font-mono text-xs font-normal">{value.employeeId}</span></span>
            <span className="block text-xs text-slate-500">{personLine(value)}</span>
          </span>
          <button type="button" className="btn-ghost shrink-0 px-2 py-1 text-xs" onClick={() => setOpen(true)}>Change</button>
          <button type="button" className="btn-ghost shrink-0 px-2 py-1 text-xs" onClick={() => onChange(null)} aria-label={`Clear ${label}`}><X className="h-3.5 w-3.5" /></button>
        </div>
      ) : !open ? (
        <button type="button" className="w-full rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-left text-slate-500 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700"
          onClick={() => setOpen(true)}>Nobody · choose a person…</button>
      ) : (
        <div className="rounded-xl border border-slate-200 p-2 dark:border-slate-700">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" autoFocus placeholder="Search name, HR code, role or project…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {shown.map((p) => (
              <li key={p.id}>
                <button type="button" className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-indigo-50 dark:hover:bg-[#4e5058]/30"
                  onClick={() => { onChange(p); setOpen(false); setQ('') }}>
                  <span className="w-20 shrink-0 font-mono text-xs font-semibold">{p.employeeId}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.fullName}</span>
                    <span className="block truncate text-xs text-slate-500">{personLine(p)}</span></span>
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="p-3 text-center text-slate-500">Nobody matches.</li>}
          </ul>
          <button type="button" className="mt-1 text-xs font-semibold text-slate-500 hover:underline" onClick={() => { setOpen(false); setQ('') }}>Close</button>
        </div>
      )}
      {error ? <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p> : hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

const personLine = (p) => [p.role, p.status && p.status.charAt(0) + p.status.slice(1).toLowerCase() + (p.lastWorkingDay ? `, last day ${fmtDate(p.lastWorkingDay)}` : ''),
  p.currentPoNumber && `${p.currentPoNumber} L${p.currentLineNumber}`, p.projectName].filter(Boolean).join(' · ')
