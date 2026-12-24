import { SENIORITY_LEVELS } from '../../components/Seniority'
import { updateBody } from '../../components/employeeUpdate'
import { useState } from 'react'
import { CalendarDays, Clock, Plus, UserRound, X } from 'lucide-react'
import { api, errorText } from '../../api'
import { useToast } from '../../context'
import { fmtDate } from '../../format'
import { UpdatedTag } from '../../components/FieldUpdates'
import PhoneInput from '../../components/PhoneInput'
import { phoneProblem } from '../../lib/phone'

/** Days from today as words: "today", "in 12 days", "3 months ago". */
export function fromToday(d, today) {
  if (!d || !today) return null
  const days = Math.round((new Date(d) - new Date(today)) / 86400000)
  if (days === 0) return 'today'
  const n = Math.abs(days)
  const amount = n < 45 ? `${n} day${n === 1 ? '' : 's'}` : n < 548 ? `${Math.round(n / 30.4)} months` : `${(n / 365).toFixed(1).replace(/\.0$/, '')} years`
  return days > 0 ? `in ${amount}` : `${amount} ago`
}

/** One line of the Key dates card: marker, label over value, and when it was last changed at the right edge. */
function KeyRow({ marker, label, u, line, children }) {
  return (
    <li className="relative flex items-center gap-3 py-2.5">
      {/* joins the dates into one timeline */}
      {line && <span className="absolute left-[9px] top-1/2 h-full w-0.5 bg-slate-100 dark:bg-slate-800" aria-hidden />}
      <span className="relative grid h-5 w-5 shrink-0 place-items-center" aria-hidden>{marker}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1 basis-40"><p className="label mb-0.5">{label}</p>{children}</div>
        {u && <UpdatedTag u={u} />}
      </div>
    </li>
  )
}

/**
 * Every date of the person on one timeline, earliest first: hired, contract end, resignation handed in, last working day.
 * Dates still ahead are drawn hollow. Notice period and recruiter follow in the same list.
 */
export function KeyDates({ emp, upd, today, quick, quickSaved }) {
  const items = [
    { key: 'hire', label: emp.exitType === 'DROPPED' ? 'Was to join' : 'Hired', date: emp.hireDate, u: upd.hireDate, tone: 'bg-emerald-500 ring-emerald-100 dark:ring-emerald-500/20' },
    { key: 'contract', label: 'Contract end', date: emp.contractEndDate, u: upd.contractEndDate, tone: 'bg-indigo-500 ring-indigo-100 dark:ring-indigo-500/20',
      add: !emp.contractEndDate && quick && <QuickAdd emp={emp} field="contractEndDate" label="contract end" type="date" onSaved={quickSaved} />,
      missing: !emp.contractEndDate && 'Not set' },
    (emp.resignedOn || emp.resignationReason) && { key: 'resigned', label: emp.exitType === 'DROPPED' ? 'Dropped the offer' : 'Resignation handed in', date: emp.resignedOn, detail: emp.resignationReason,
      u: [upd.resignedOn, upd.resignationReason].filter(Boolean).sort((a, b) => b.at.localeCompare(a.at))[0], tone: 'bg-amber-500 ring-amber-100 dark:ring-amber-500/20',
      missing: !emp.resignedOn && 'Date not recorded' },
    emp.lastWorkingDay && { key: 'lwd', label: 'Last working day', date: emp.lastWorkingDay, u: upd.lastWorkingDay, tone: 'bg-rose-500 ring-rose-100 dark:ring-rose-500/20' },
  ].filter(Boolean)
  // dated first, in order; then the ones without a date
  const order = { hire: 0, contract: 1, resigned: 2, lwd: 3 }
  items.sort((a, b) => (a.date && b.date ? a.date.localeCompare(b.date) || order[a.key] - order[b.key] : a.date ? -1 : b.date ? 1 : order[a.key] - order[b.key]))
  const notice = /^\d+$/.test(emp.noticePeriod || '') ? `${emp.noticePeriod} days` : emp.noticePeriod
  return (
    <section className="card p-5">
      <h2 className="mb-2 flex items-center gap-2 font-semibold"><CalendarDays className="h-4 w-4 text-indigo-500" />Key dates</h2>
      <ol>
        {items.map((it, i) => {
          const ahead = it.date && today && it.date > today
          return (
            <KeyRow key={it.key} label={it.label} u={it.u} line={i < items.length - 1}
              marker={<span className={`h-3 w-3 rounded-full ring-4 ${ahead || !it.date ? 'border-2 border-slate-300 bg-white ring-transparent dark:border-slate-600 dark:bg-slate-900' : it.tone}`} />}>
              {it.add || (
                <p className="text-sm">
                  {it.date ? <><span className="font-semibold">{fmtDate(it.date)}</span> <span className="whitespace-nowrap text-xs text-slate-500">· {fromToday(it.date, today)}</span></> : <span className="text-slate-500">{it.missing}</span>}
                </p>
              )}
              {it.detail && <p className="mt-0.5 text-xs text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">Reason: {it.detail}</p>}
            </KeyRow>
          )
        })}
      </ol>
      {(emp.noticePeriod || emp.recruiter || quick) && (
        <ul className="mt-1.5 border-t border-slate-100 pt-1.5 dark:border-slate-800">
          {(emp.noticePeriod || quick) && (
            <KeyRow label="Notice period" u={upd.noticePeriod} marker={<Clock className="h-4 w-4 text-slate-400" />}>
              {emp.noticePeriod ? <p className="text-sm font-semibold">{notice}</p>
                : <QuickAdd emp={emp} field="noticePeriod" label="notice period" placeholder="e.g. 30 (days) or 1 month" onSaved={quickSaved} />}
            </KeyRow>
          )}
          {(emp.recruiter || quick) && (
            <KeyRow label="Recruiter" u={upd.recruiter} marker={<UserRound className="h-4 w-4 text-slate-400" />}>
              {emp.recruiter ? <p className="text-sm font-semibold [overflow-wrap:anywhere]">{emp.recruiter}</p>
                : <QuickAdd emp={emp} field="recruiter" label="recruiter" onSaved={quickSaved} />}
            </KeyRow>
          )}
        </ul>
      )}
    </section>
  )
}

export function Info({ label, value, icon: Icon, strong, updated, add }) {
  return (
    <div className="min-w-0">
      <p className="label flex flex-wrap items-center gap-x-2 gap-y-1">{label}{updated && <UpdatedTag u={updated} className="ml-auto" />}</p>
      {add || <p className={`flex items-start gap-1.5 text-sm [overflow-wrap:anywhere] ${strong ? 'font-semibold' : ''}`}>{Icon && <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />}{value}</p>}
    </div>
  )
}

/** A position filled before the hiring date was known: set it here (they go on the PO line from that day). */
export function HireDatePendingBanner({ emp, canSet, onSet }) {
  const toast = useToast()
  const [day, setDay] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const res = await api.put(`/api/employees/${emp.id}/hire-date`, { hireDate: day })
      const a = res.currentAssignment
      toast.success('Hiring date set', `${fmtDate(day)}${a ? ` · on PO ${a.poNumber} line ${a.lineNumber} from ${fmtDate(a.startDate)}` : ''}`)
      onSet()
    } catch (e) { toast.error('Could not set it', Object.values(e.fieldErrors || {})[0] || errorText(e)) } finally { setBusy(false) }
  }
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300/70 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
      <Clock className="h-5 w-5 shrink-0" />
      <p className="min-w-0 flex-1">The <b>hiring date isn't set</b> yet. {emp.fullName.split(' ')[0]} holds the position, but goes on the PO line (and is billed) only from that date.{emp.systemEmployeeId ? ' Their Employee ID is temporary too.' : ''}</p>
      {canSet && <div className="flex items-end gap-2">
        <input type="date" className="input py-1.5" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Hiring date" />
        <button className="btn-primary whitespace-nowrap" disabled={!day || busy} onClick={save}>Set hiring date</button>
      </div>}
    </div>
  )
}

/** The update the Edit window sends, built from the profile as it is with only the given fields changed. */
export const NUMERIC = ['monthlySalary', 'positionBudget', 'experienceYears']

/**
 * A "+" next to an empty profile field: opens a small box right there to fill just that field, saved like the Edit
 * window (same checks, recorded in the profile's history). Enter saves, Esc cancels.
 */
/** button: what the closed button says. request: save it some other way than the profile update (e.g. the work e-mail's own endpoint); gets the value. */
export function QuickAdd({ emp, field, label, type = 'text', placeholder, onSaved, request, button = 'Add' }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const close = () => { setOpen(false); setValue(''); setError(null) }
  const save = async () => {
    const raw = value.trim()
    if (!raw) { setError('Enter a value, or press Esc'); return }
    const val = NUMERIC.includes(field) ? Number(raw) : raw
    if (NUMERIC.includes(field) && (Number.isNaN(val) || val < 0)) { setError('Enter a positive number'); return }
    if (type === 'tel' && phoneProblem(val)) { setError(phoneProblem(val)); return }
    setSaving(true)
    try {
      const d = request ? await request(val) : await api.put(`/api/employees/${emp.id}`, updateBody(emp, { [field]: val }))
      toast.success(`${label.charAt(0).toUpperCase()}${label.slice(1)} added`, emp.employeeId)
      close(); onSaved(d)
    } catch (e) {
      setError((e.fieldErrors && (e.fieldErrors[field] || Object.values(e.fieldErrors)[0])) || errorText(e))
    } finally { setSaving(false) }
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} title={`Add ${label}`} aria-label={`Add ${label}`}
        className="mt-0.5 inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-500 transition hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-600 dark:border-slate-600 dark:text-slate-400 dark:hover:border-indigo-400 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300">
        <Plus className="h-3.5 w-3.5" />{button}
      </button>
    )
  }
  return (
    <div className="mt-1 w-full">
      <div className={`flex items-center gap-1.5 ${type === 'tel' ? 'flex-wrap' : ''}`}>
        {type === 'tel' ? <PhoneInput autoFocus className="input h-8 min-w-[11rem] flex-1 text-sm" label={label} value={value} disabled={saving} invalid={error} onChange={(x) => { setValue(x); setError(null) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save() } if (e.key === 'Escape') { e.preventDefault(); close() } }} />
        : <input autoFocus type={type} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 'any' : undefined}
          className={`input h-8 min-w-0 flex-1 px-2 py-1 text-sm ${error ? 'input-error' : ''}`} value={value} placeholder={placeholder} disabled={saving}
          onChange={(e) => { setValue(e.target.value); setError(null) }} aria-label={label}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save() } if (e.key === 'Escape') { e.preventDefault(); close() } }} />}
        <button type="button" className="btn-primary h-8 shrink-0 px-2.5 py-0 text-xs" onClick={save} disabled={saving}>{saving ? '…' : 'Save'}</button>
        <button type="button" className="btn-secondary h-8 shrink-0 px-2 py-0 text-xs" onClick={close} disabled={saving} aria-label="Cancel"><X className="h-3.5 w-3.5" /></button>
      </div>
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </div>
  )
}

/**
 * Seniority right on the profile: a dropdown (Junior, Mid, Senior, Custom…). A level saves as soon as it is picked;
 * "Custom…" opens a box to type your own level, saved with the Save button or Enter.
 */
export function SeniorityPicker({ emp, onSaved, pill = false }) {
  const toast = useToast()
  const current = emp.seniority || ''
  const known = SENIORITY_LEVELS.includes(current)
  const [custom, setCustom] = useState(!!current && !known)
  const [text, setText] = useState(known ? '' : current)
  const [saving, setSaving] = useState(false)
  const save = async (value) => {
    const v = (value || '').trim()
    if (v === current) return
    setSaving(true)
    try {
      const d = await api.put(`/api/employees/${emp.id}`, updateBody(emp, { seniority: v }))
      toast.success(v ? `Seniority set to ${v}` : 'Seniority cleared', emp.employeeId)
      onSaved(d)
    } catch (e) { toast.error('Could not save the seniority', errorText(e)) } finally { setSaving(false) }
  }
  const pick = (e) => {
    const v = e.target.value
    if (v === '__custom__') { setCustom(true); setText(known ? '' : current); return }
    setCustom(false); save(v)
  }
  return (
    <div className={`flex max-w-full items-center gap-1.5 ${pill ? 'flex-wrap' : 'mt-0.5'}`}>
      <select className={pill ? 'input h-8 !w-auto max-w-full !rounded-full !border-transparent !bg-indigo-50 py-0 pl-3.5 text-[13px] font-semibold !text-indigo-700 dark:!bg-cyan-400/10 dark:!text-cyan-300 [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#1e1f22] dark:[&>option]:text-slate-200' : `input h-8 px-2 py-1 text-sm ${custom ? 'w-32 shrink-0' : 'w-full max-w-[12rem]'}`} disabled={saving} aria-label="Seniority"
        value={custom ? '__custom__' : known ? current : ''} onChange={pick}>
        <option value="">Not set</option>
        {SENIORITY_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
        <option value="__custom__">Custom…</option>
      </select>
      {custom && <>
        <input autoFocus className="input h-8 min-w-0 flex-1 px-2 py-1 text-sm" maxLength={50} placeholder="Type the level, e.g. Lead" value={text} disabled={saving}
          aria-label="Custom seniority" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (text.trim()) save(text) } }} />
        <button type="button" className="btn-primary h-8 shrink-0 px-2.5 py-0 text-xs" disabled={saving || !text.trim() || text.trim() === current} onClick={() => save(text)}>Save</button>
      </>}
    </div>
  )
}
