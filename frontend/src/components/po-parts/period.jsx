import { useEffect, useState } from 'react'
import { Field } from '../ui'

export const iso = (d) => d.toISOString().slice(0, 10)

export const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)) }

/** start + n months, the day clamped to the month's length (31 Jan + 1 month -> 28/29 Feb). */
export function addMonths(start, n) {
  const y = start.getUTCFullYear(), m = start.getUTCMonth() + n, day = start.getUTCDate()
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m, Math.min(day, last)))
}

/** End date of a PO that starts on `start` and runs `n` units: 1 Jan + 12 months -> 31 Dec. */
export function periodEnd(start, n, unit) {
  const count = Number(n)
  if (!start || !count || count < 1) return ''
  const s = parseIso(start)
  const next = unit === 'days' ? new Date(s.getTime() + count * 86400000)
    : addMonths(s, unit === 'years' ? count * 12 : count)
  return iso(new Date(next.getTime() - 86400000))
}

/** The duration of an existing period, in whole months when it is, else in days. */
export function periodLength(start, end) {
  if (!start || !end || end < start) return { n: '', unit: 'months' }
  const s = parseIso(start)
  const afterEnd = iso(new Date(parseIso(end).getTime() + 86400000))
  for (let m = 1; m <= 240; m++) {
    const d = iso(addMonths(s, m))
    if (d === afterEnd) return m % 12 === 0 ? { n: String(m / 12), unit: 'years' } : { n: String(m), unit: 'months' }
    if (d > afterEnd) break
  }
  return { n: String(Math.round((parseIso(end) - s) / 86400000) + 1), unit: 'days' }
}

/** Start date, duration and end date: changing the start or the duration sets the end; typing an end updates the duration. */
export function PoPeriodFields({ start, end, errors, onChange }) {
  const [dur, setDur] = useState(() => periodLength(start, end))
  // the form can be filled from elsewhere (a PO file): keep the duration in step with the dates it receives
  useEffect(() => {
    if (!start || !end) return
    if (periodEnd(start, dur.n, dur.unit) !== end) setDur(periodLength(start, end))
  }, [start, end]) // eslint-disable-line react-hooks/exhaustive-deps
  const setStart = (s) => onChange({ startDate: s, endDate: dur.n && s ? periodEnd(s, dur.n, dur.unit) : end })
  const setDuration = (n, unit) => {
    setDur({ n, unit })
    if (start && n) onChange({ startDate: start, endDate: periodEnd(start, n, unit) })
  }
  return (
    <>
      <Field label="Start date" required error={errors.startDate}>
        <input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} />
      </Field>
      <Field label="Duration" hint={start ? 'Sets the end date' : 'Pick the start date first'}>
        <div className="flex gap-2">
          <input type="number" min="1" max="999" className="input w-24" value={dur.n} placeholder="12" aria-label="Duration"
            onChange={(e) => setDuration(e.target.value, dur.unit)} />
          <select className="input flex-1" value={dur.unit} onChange={(e) => setDuration(dur.n, e.target.value)} aria-label="Duration unit">
            <option value="months">months</option><option value="years">years</option><option value="days">days</option>
          </select>
        </div>
      </Field>
      <Field label="End date" required error={errors.endDate} hint="Filled in from the duration; you can still change it">
        <input type="date" className={`input ${errors.endDate ? 'input-error' : ''}`} min={start || undefined} value={end}
          onChange={(e) => { onChange({ startDate: start, endDate: e.target.value }); setDur(periodLength(start, e.target.value)) }} />
      </Field>
    </>
  )
}

/** Number of calendar months a PO spans (first to last month, inclusive) - the budget multiplier. */
export function poMonthsOf(po) {
  if (!po?.startDate || !po?.endDate) return 1
  const [sy, sm] = po.startDate.split('-').map(Number)
  const [ey, em] = po.endDate.split('-').map(Number)
  return Math.max(1, (ey - sy) * 12 + (em - sm) + 1)
}
