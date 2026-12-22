// Small pieces shared by the Dashboard's cards.
import { compactNumber, defaultCurrency, money, plainAmount } from '../../format'

/** Chart colours (checked for colour-blind safety on both themes). Text never wears them: a mark beside it does. */
export const NET = 'bg-[#0284c7] dark:bg-[#0ea5e9]'
export const SALARY = 'bg-[#7c3aed] dark:bg-[#8b5cf6]'
export const PLANNED = 'bg-[#0284c7]/40 dark:bg-[#0ea5e9]/40'
export const FREE = 'bg-slate-200 dark:bg-slate-700'
export const REWARD = 'bg-slate-400 dark:bg-slate-500'
/** Work by people with no running PO: counted, but not invoiced yet. */
export const NO_PO = 'bg-[#d97706]'

export const muted = 'text-slate-500 dark:text-slate-400'
export const link = 'text-[13px] font-semibold text-indigo-600 hover:underline dark:text-cyan-300'
export const bad = 'text-rose-600 dark:text-rose-400'
export const ok = 'text-emerald-700 dark:text-emerald-400'
export const warn = 'text-amber-700 dark:text-amber-400'
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** Whole amount without decimals: tables and side figures; the exact one is on hover. */
export const whole = (v) => Math.round(Number(v ?? 0)).toLocaleString('en-US')

/** The mark people without a running PO wear everywhere: no PO yet (WAITING), or their PO ended. */
export const NoPoTag = ({ kind, children }) => (
  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-dashed border-amber-500/70 bg-amber-50 px-1.5 py-px text-[11.5px] font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
    {children || (kind === 'PO_ENDED' ? 'PO ended' : 'No PO yet')}</span>
)

export function Card({ title, action, children, className = '' }) {
  return (
    <section className={`card min-w-0 p-5 ${className}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="min-w-[6rem] flex-1 text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Segmented({ options, value, onChange, label }) {
  return (
    <span role="group" aria-label={label} className="inline-flex rounded-xl bg-slate-100 p-[3px] dark:bg-surface-raised">
      {options.map(([k, text]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
          className={`rounded-lg px-3 py-1 text-[13px] font-semibold transition ${value === k ? 'bg-white text-slate-900 shadow-sm dark:bg-surface-card dark:text-white' : `${muted} hover:text-slate-800 dark:hover:text-slate-100`}`}>{text}</button>
      ))}
    </span>
  )
}

export const Dot = ({ tone }) => <i aria-hidden="true" className={`inline-block h-[9px] w-[9px] shrink-0 rounded-[3px] ${tone}`} />

/** A headline amount: its currency small before it. */
export function Big({ value, currency, size = 'text-[28px]' }) {
  return (
    <p className={`break-words font-bold leading-tight tracking-tight tabular-nums ${size} ${Number(value) < 0 ? bad : ''}`} title={money(value, currency)}>
      <span className={`mr-1.5 text-[13px] font-semibold tracking-normal ${muted}`}>{currency || defaultCurrency()}</span>{plainAmount(value)}
    </p>
  )
}

/** used / planned / free, as one bar. When more is planned than there is, the whole bar is what is planned. */
export function Meter({ m, className = 'my-4 h-3.5 rounded-[7px]' }) {
  const used = Math.max(0, Number(m.utilized)), planned = Math.max(0, Number(m.committed) - Number(m.utilized))
  const of = Math.max(Number(m.totalValue), used + planned) || 1
  return (
    <div className={`flex gap-0.5 overflow-hidden ${className}`} role="img" aria-label={`${m.utilizationPct}% used, ${Math.round((planned / of) * 100)}% planned`}>
      {used > 0 && <i className={`block min-w-[2px] ${NET}`} style={{ width: `${(used / of) * 100}%` }} />}
      {planned > 0 && <i className={`block min-w-[2px] ${PLANNED}`} style={{ width: `${(planned / of) * 100}%` }} />}
      <i className={`block flex-1 ${FREE}`} />
    </div>
  )
}

/** {currency: amount} as text, never added together. */
export const amounts = (m) => Object.entries(m || {}).filter(([, v]) => Number(v)).map(([c, v]) => `${c || defaultCurrency()} ${whole(v)}`).join(' + ')
export const compact = (v) => compactNumber(v)
export const sumBy = (list, cur, val) => list.reduce((o, x) => { const c = cur(x) || defaultCurrency(); o[c] = (o[c] || 0) + Number(val(x) || 0); return o }, {})

/** Days from one date to another (YYYY-MM-DD). */
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
export const inDays = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 0 ? `in ${n} days` : n === -1 ? 'yesterday' : `${-n} days ago`)
