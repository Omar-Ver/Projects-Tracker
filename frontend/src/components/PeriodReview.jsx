import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarRange, ChevronDown, ChevronRight, X } from 'lucide-react'
import { api, errorText, qs } from '../api'
import { fmtDate, money } from '../format'
import { Spinner } from './ui'

/** The quarters of a year, and "custom": what the dashboard's period picker offers. */
export const QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4']

/** [from, to] (YYYY-MM-DD) for the period kept in the dashboard filters, or null when none is picked (or it is incomplete). */
export function periodRange(f, today) {
  if (!f?.period) return null
  if (f.period === 'custom') return f.periodFrom && f.periodTo && f.periodFrom <= f.periodTo ? [f.periodFrom, f.periodTo] : null
  const q = QUARTERS.indexOf(f.period)
  if (q < 0) return null
  const year = Number(f.periodYear) || Number((today || new Date().toISOString()).slice(0, 4))
  const pad = (n) => String(n).padStart(2, '0')
  const last = new Date(year, q * 3 + 3, 0).getDate()
  return [`${year}-${pad(q * 3 + 1)}-01`, `${year}-${pad(q * 3 + 3)}-${pad(last)}`]
}

export function periodLabel(f, today) {
  const r = periodRange(f, today)
  if (!r) return ''
  if (f.period === 'custom') return `${fmtDate(r[0])} – ${fmtDate(r[1])}`
  return `${f.period} ${r[0].slice(0, 4)}`
}

/** The period picker: a quarter of a year, or any from–to. Lives in the dashboard filters, so saved filters keep it. */
export function PeriodPicker({ filters, onChange, today }) {
  const thisYear = Number((today || new Date().toISOString()).slice(0, 4))
  const years = Array.from({ length: 7 }, (_, i) => thisYear + 1 - i)
  const set = (patch) => onChange({ ...filters, ...patch })
  const chip = (key, label) => (
    <button key={key} type="button" aria-pressed={filters.period === key}
      onClick={() => set(filters.period === key ? { period: '' } : { period: key, ...(key !== 'custom' && !filters.periodYear ? { periodYear: thisYear } : {}) })}
      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${filters.period === key ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`}>
      {label}
    </button>
  )
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"><CalendarRange className="h-4 w-4 text-indigo-500" />Period</span>
      {QUARTERS.map((q) => chip(q, q))}
      {chip('custom', 'Custom dates')}
      {QUARTERS.includes(filters.period) && (
        <select className="input h-8 w-24 py-0 text-xs" value={filters.periodYear || thisYear} onChange={(e) => set({ periodYear: Number(e.target.value) })} aria-label="Year">
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      )}
      {filters.period === 'custom' && <>
        <input type="date" className="input h-8 w-auto py-0 text-xs" value={filters.periodFrom || ''} onChange={(e) => set({ periodFrom: e.target.value })} aria-label="From" />
        <span className="text-xs text-slate-500">to</span>
        <input type="date" className="input h-8 w-auto py-0 text-xs" value={filters.periodTo || ''} min={filters.periodFrom || undefined} onChange={(e) => set({ periodTo: e.target.value })} aria-label="To" />
      </>}
      {filters.period && <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => set({ period: '', periodYear: '', periodFrom: '', periodTo: '' })}><X className="h-3.5 w-3.5" />No period</button>}
    </div>
  )
}

const PEOPLE = [
  ['joined', 'Joined', 'border-emerald-500', 'text-emerald-700 dark:text-emerald-300'],
  ['waitingAtEnd', 'Waiting to join at the end', 'border-sky-500', 'text-sky-700 dark:text-sky-300'],
  ['resigned', 'Resigned', 'border-amber-500', 'text-amber-700 dark:text-amber-300'],
  ['left', 'Left (last working day)', 'border-slate-400', 'text-slate-700 dark:text-slate-200'],
  ['dropped', 'Dropped the offer', 'border-rose-500', 'text-rose-700 dark:text-rose-300'],
]

/**
 * "What happened in this period": the records as they are for the chosen days (the system date is not moved).
 * Each part shows only if the user's role may see that section.
 */
export default function PeriodReview({ from, to, label, projects, version }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [open, setOpen] = useState(null)   // which list is unfolded
  useEffect(() => {
    let cancel = false
    setData(null); setError(null)
    api.get('/api/dashboard/period' + qs({ from, to, project: (projects || []).join(',') }))
      .then((d) => { if (!cancel) setData(d) }).catch((e) => { if (!cancel) setError(errorText(e)) })
    return () => { cancel = true }
  }, [from, to, (projects || []).join(','), version]) // eslint-disable-line react-hooks/exhaustive-deps

  const fold = (key, title, count, tone, body) => (
    <div key={key} className={`rounded-xl border-l-4 bg-slate-50 dark:bg-slate-800/40 ${tone[0]}`}>
      <button type="button" className="flex w-full items-center gap-2 px-3 py-2.5 text-left" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key} disabled={!count}>
        <span className={`text-2xl font-bold tabular-nums ${tone[1]}`}>{count}</span>
        <span className="min-w-0 flex-1 text-sm font-medium text-slate-700 dark:text-slate-200">{title}</span>
        {count > 0 && (open === key ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />)}
      </button>
      {open === key && count > 0 && <ul className="max-h-64 space-y-1 overflow-y-auto border-t border-slate-200 px-3 py-2 text-sm dark:border-slate-700">{body}</ul>}
    </div>
  )

  return (
    <section className="card mb-6 p-5">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><CalendarRange className="h-5 w-5 text-indigo-500" />What happened in {label}</h2>
        <span className="text-xs text-slate-500">{fmtDate(from)} – {fmtDate(to)}{projects?.length ? ` · ${projects.join(', ')}` : ''} · read from the records; the system date is not moved</span>
      </div>
      {error ? <p className="text-sm text-rose-600">{error}</p> : !data ? <div className="flex justify-center py-6"><Spinner /></div> : (
        <div className="space-y-5">
          {data.joined && <>
            <div className="flex flex-wrap gap-6 text-sm">
              <p><span className="text-slate-500">Working on {fmtDate(from)}:</span> <b className="tabular-nums">{data.headcountStart}</b></p>
              <p><span className="text-slate-500">Working on {fmtDate(to)}:</span> <b className="tabular-nums">{data.headcountEnd}</b>
                {data.headcountEnd !== data.headcountStart && <span className={`ml-1.5 text-xs font-semibold ${data.headcountEnd > data.headcountStart ? 'text-emerald-600' : 'text-rose-600'}`}>{data.headcountEnd > data.headcountStart ? '+' : ''}{data.headcountEnd - data.headcountStart}</span>}</p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
              {PEOPLE.map(([k, title, border, text]) => fold(k, title, data[k].length, [border, text], data[k].map((p) => (
                <li key={p.id} className="flex flex-wrap items-baseline gap-x-2">
                  <Link to={`/employees/${p.id}`} className="font-medium text-indigo-600 hover:underline dark:text-cyan-300">{p.name}</Link>
                  <span className="text-xs text-slate-500">{p.date ? fmtDate(p.date) : 'start date to be set'}{p.project ? ` · ${p.project}` : ''}</span>
                </li>
              ))))}
            </div>
          </>}
          {(data.posStarted || data.positionsOpened) && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
              {data.posStarted && fold('posStarted', 'POs started', data.posStarted.length, ['border-indigo-500', 'text-indigo-700 dark:text-indigo-300'], data.posStarted.map((p) => (
                <li key={p.id}><b>{p.poNumber}</b> <span className="text-xs text-slate-500">{fmtDate(p.startDate)}{p.project ? ` · ${p.project}` : ''}</span></li>)))}
              {data.posEnded && fold('posEnded', 'POs ended', data.posEnded.length, ['border-violet-500', 'text-violet-700 dark:text-violet-300'], data.posEnded.map((p) => (
                <li key={p.id}><b>{p.poNumber}</b> <span className="text-xs text-slate-500">{fmtDate(p.endDate)}{p.project ? ` · ${p.project}` : ''}</span></li>)))}
              {data.positionsOpened && fold('opened', 'Positions opened', data.positionsOpened.length, ['border-sky-500', 'text-sky-700 dark:text-sky-300'], data.positionsOpened.map((v) => (
                <li key={v.id}>{v.role} <span className="text-xs text-slate-500">{fmtDate(v.date)}{v.project ? ` · ${v.project}` : ''}</span></li>)))}
              {data.positionsFilled && fold('filled', 'Positions filled', data.positionsFilled.length, ['border-emerald-500', 'text-emerald-700 dark:text-emerald-300'], data.positionsFilled.map((v) => (
                <li key={v.id}>{v.role} <span className="text-xs text-slate-500">by {v.who} · {fmtDate(v.date)}{v.project ? ` · ${v.project}` : ''}</span></li>)))}
              {data.positionsCancelled && fold('cancelled', 'Positions cancelled', data.positionsCancelled.length, ['border-slate-400', 'text-slate-700 dark:text-slate-200'], data.positionsCancelled.map((v) => (
                <li key={v.id}>{v.role} <span className="text-xs text-slate-500">{fmtDate(v.date)}{v.project ? ` · ${v.project}` : ''}</span></li>)))}
            </div>
          )}
          {data.invoiced && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {data.invoiced && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Invoiced for these months</h3>
                  {data.invoiced.length ? (
                    <ul className="space-y-1 text-sm">{data.invoiced.map((a) => (
                      <li key={a.currency} className="flex justify-between gap-3"><span>{a.invoices} invoice{a.invoices === 1 ? '' : 's'}</span><b className="tabular-nums">{money(a.amount, a.currency)}</b></li>))}
                    </ul>
                  ) : <p className="text-sm text-slate-500">No invoices for these months.</p>}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
