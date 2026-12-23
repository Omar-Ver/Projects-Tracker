// The centred look shared by Issued invoices, Rewards and Client SPOC (the same as the invoice itself):
// a total with a few facts under it, then groups with a tinted heading and centred rows.
import { money, plainAmount } from '../format'

/** Totals per currency of a list: [['EGP', 120], …]. */
export function sumBy(list, amount, currency = (x) => x.currency) {
  const t = new Map()
  list.forEach((x) => t.set(currency(x), (t.get(currency(x)) || 0) + Number(amount(x) || 0)))
  return [...t.entries()]
}
/** "EGP 120.00 + USD 5.00"; plain numbers when `plain` names the only currency (it is then in the heading). */
export const sumText = (sums, plain) => (sums.length ? sums.map(([c, v]) => (plain && c === plain ? plainAmount(v) : money(v, c))).join(' + ') : '0')

/** The total of what is shown, large, with facts: [[value, label], …]. */
export function Summary({ value, label, facts }) {
  return (
    <section className="card px-4 py-5 text-center sm:px-6" aria-label="Summary">
      <p className="break-words text-2xl font-bold tabular-nums tracking-tight sm:text-3xl">{value}</p>
      <p className="text-sm text-slate-500 dark:text-slate-400" role="status">{label}</p>
      <Facts facts={facts} className="mt-3.5" />
    </section>
  )
}

export function Facts({ facts, className = '' }) {
  return (
    <dl className={`flex flex-wrap justify-center gap-y-3 ${className}`}>
      {facts.filter(Boolean).map(([n, label]) => (
        <div key={label} className="flex flex-col-reverse border-l border-slate-200 px-4 first:border-l-0 sm:px-6 dark:border-slate-700">
          <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
          <dd className="text-lg font-bold tabular-nums">{n}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Heading of a group: a count on the left, its name in the middle, its total on the right. */
export function GroupHead({ left, title, right }) {
  return (
    <div className="grid items-center gap-x-3 rounded-xl bg-indigo-50 px-4 py-2.5 text-center sm:grid-cols-[1fr_auto_1fr] dark:bg-indigo-500/15">
      <p className="min-w-0 text-xs text-slate-600 sm:text-left dark:text-slate-300">{left}</p>
      <h2 className="font-bold">{title}</h2>
      <p className="font-bold tabular-nums sm:text-right">{right}</p>
    </div>
  )
}

/** Phones: each row is a small centred two-column block; the table comes back on wider screens. */
export const ledger = {
  table: 'block w-full text-center text-sm md:table md:table-fixed',
  cols: 'hidden md:table-column-group',
  head: 'hidden md:table-header-group',
  th: 'px-2 pb-2 pt-3 text-xs font-semibold text-slate-500 dark:text-slate-400',
  body: 'block divide-y divide-slate-100 md:table-row-group dark:divide-slate-700/60',
  row: 'grid grid-cols-2 items-center gap-x-3 gap-y-2 px-1 py-3.5 transition-colors md:table-row md:p-0',
  td: 'block min-w-0 [overflow-wrap:anywhere] md:table-cell md:px-2 md:py-3',
  sub: 'text-xs text-slate-500 dark:text-slate-400',
  tag: 'inline-block max-w-full rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
}
