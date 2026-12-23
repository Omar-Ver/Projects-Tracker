import { AlertTriangle, FileText } from 'lucide-react'
import { useSettings } from '../context'
import { fmtDate, fmtDateTime, money, monthName, plainAmount } from '../format'
import { Empty } from './ui'

/** What the invoice covers: the one project / PO chosen, else the projects and POs its lines are on. */
function scopeLabel(p) {
  const few = (xs) => (xs.length <= 3 ? xs.join(', ') : `${xs.slice(0, 2).join(', ')} +${xs.length - 2} more`)
  const projects = p.projectName ? [p.projectName] : [...new Set(p.lines.map((l) => l.projectName).filter(Boolean))].sort()
  const pos = p.poNumber ? [p.poNumber] : [...new Set(p.lines.map((l) => l.poNumber).filter(Boolean))].sort()
  if (!projects.length && !pos.length) return 'All projects'
  return [few(projects), pos.length && few(pos)].filter(Boolean).join(' · ')
}

/** "PO 1600000001"; numbers that already start with PO stay as they are. */
const poName = (po) => (/^po\b/i.test(po) ? po : `PO ${po}`)

/** The lines by PO, in the order the POs first appear. */
function byPo(lines) {
  const groups = new Map()
  lines.forEach((l) => groups.set(l.poNumber, [...(groups.get(l.poNumber) || []), l]))
  return [...groups.entries()]
}

const isPart = (l) => l.activeDays < l.totalDays

/**
 * People on the invoice, by the days their lines cover together: someone who moved to another PO, line or rate during
 * the month has two part-month lines but still worked all of it.
 */
export function headcount(lines) {
  const people = new Set(lines.filter((l) => l.kind !== 'CHARGE').map((l) => l.employeeId))
  const days = new Map()
  lines.filter((l) => l.kind !== 'CHARGE' && l.kind !== 'REWARD').forEach((l) => {
    const worked = days.get(l.employeeId) || { set: new Set(), total: l.totalDays }
    const from = isPart(l) ? Number(String(l.periodFrom).slice(8, 10)) : 1
    for (let d = 0; d < l.activeDays; d++) worked.set.add(from + d)
    days.set(l.employeeId, worked)
  })
  const full = [...days.values()].filter((w) => w.set.size >= w.total).length
  return { all: people.size, full, part: days.size - full }
}

const tag = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold'
const amber = 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
const rose = 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
const emerald = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'

/** A date without its year (the invoice month is in the heading). */
const dayOf = (iso) => fmtDate(iso).replace(/,? \d{4}$/, '')

/** Codes such as FRONTEND_CASH_JR may wrap after an underscore. */
const wrapCode = (s) => String(s).split(/(?<=_)/).flatMap((part, i) => (i ? [<wbr key={i} />, part] : [part]))

/** Time worked: just "Full month", or the days with a small bar of where they fall in the month. */
function Worked({ l }) {
  if (l.kind === 'REWARD') return <span className={`${tag} ${emerald}`}>One-time reward</span>
  if (!isPart(l)) return <span className="text-slate-600 dark:text-slate-300">Full month</span>
  const width = Math.min(100, (l.activeDays / l.totalDays) * 100)
  const left = Math.min(100 - width, ((Number(String(l.periodFrom).slice(8, 10)) - 1) / l.totalDays) * 100)
  return (
    <>
      <span className={`${tag} tabular-nums ${amber}`}>{l.activeDays} of {l.totalDays} days</span>
      <span className="mx-auto my-1 block h-1.5 w-24 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-600 print:hidden" aria-hidden="true">
        <span className="block h-full rounded-full bg-amber-600" style={{ width: `${width}%`, marginLeft: `${left}%` }} />
      </span>
      <span className="block text-xs text-slate-500 dark:text-slate-400">{dayOf(l.periodFrom)} to {dayOf(l.periodTo)}</span>
    </>
  )
}

/** One invoice, centred, its lines grouped by PO. The browser's print gives the same page without the check marks. */
export default function InvoiceDocument({ p, title, issuedAt, issues = [] }) {
  const { settings } = useSettings()
  // lines of a PO or line item with something to check (draft only)
  const flagOf = (l) => {
    const hits = issues.filter((i) => i.poNumber === l.poNumber && (!i.lineNumber || i.lineNumber === l.lineNumber))
    if (!hits.length) return null
    return { high: hits.some((i) => i.severity === 'HIGH'), text: hits.map((i) => i.message).join('\n') }
  }
  // one currency: name it once in the headings and keep the cells to plain numbers
  const oneCur = p.currency && p.currency !== 'MIXED'
  const amt = (v, c) => (oneCur && c === p.currency ? plainAmount(v) : money(v, c))
  const groups = byPo(p.lines)
  const people = headcount(p.lines)
  const manyProjects = new Set(p.lines.map((l) => l.projectName).filter(Boolean)).size > 1
  const toCheck = p.lines.filter(flagOf).length
  const facts = [
    [people.all, people.all === 1 ? 'Person' : 'People'],
    [groups.length, groups.length === 1 ? 'PO' : 'POs'],
    [people.full, 'Full month'],
    people.part > 0 && [people.part, 'Part of the month'],
    toCheck > 0 && [toCheck, toCheck === 1 ? 'Line to check' : 'Lines to check', 'print:hidden'],
  ].filter(Boolean)
  const cell = 'block min-w-0 [overflow-wrap:anywhere] sm:table-cell sm:px-1 sm:py-3 lg:px-2 print:table-cell print:px-2 print:py-1.5'
  const head = 'px-2 pb-2 pt-3 text-xs font-semibold text-slate-500 dark:text-slate-400'

  return (
    <div className="card px-4 py-6 text-center sm:px-6 sm:py-8 print:border-0 print:p-0">
      {/* Company letterhead (Settings → Company) */}
      <div className="flex items-center justify-center gap-2.5">
        {settings?.logoDataUrl && <img src={settings.logoDataUrl} alt="" className="h-10 w-10 object-contain" />}
        <p className="text-lg font-bold text-indigo-950 dark:text-white print:text-indigo-950">{settings?.companyName}</p>
      </div>
      {settings?.companyAddress && <p className="mt-1 whitespace-pre-line text-xs text-slate-500">{settings.companyAddress}</p>}

      <p className="mt-5 text-sm font-semibold text-indigo-600 dark:text-indigo-300">{title}</p>
      <h2 className="text-2xl font-bold tracking-tight">{monthName(p.month)} {p.year}</h2>
      <p className="text-sm text-slate-500 dark:text-slate-400">{fmtDate(p.periodStart)} to {fmtDate(p.periodEnd)}, {p.totalDays} days</p>
      {issuedAt && <p className="text-sm text-slate-500 dark:text-slate-400">Issued {fmtDateTime(issuedAt)}</p>}
      <p className="mt-4 break-words text-3xl font-bold tabular-nums tracking-tight sm:text-4xl">{money(p.total, p.currency)}</p>
      <p className="text-sm text-slate-500 dark:text-slate-400">Amount due, {scopeLabel(p)}</p>

      {p.lines.length === 0 ? (
        <Empty icon={FileText} title="Nothing billable">No employees were active on the selected POs during this month.</Empty>
      ) : (
        <>
          <dl className="mt-5 flex flex-wrap justify-center gap-y-3">
            {facts.map(([n, label, extra = '']) => (
              <div key={label} className={`flex flex-col-reverse border-l border-slate-200 px-4 first:border-l-0 sm:px-6 dark:border-slate-700 ${extra}`}>
                <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
                <dd className="text-lg font-bold tabular-nums">{n}</dd>
              </div>
            ))}
          </dl>

          {groups.map(([po, lines]) => {
            const sub = p.subtotals.find((s) => s.poNumber === po)
            const poFlag = issues.some((i) => i.poNumber === po)
            return (
              <section key={po} className="mt-7 print:mt-4" aria-label={poName(po)}>
                <div className="grid items-center gap-x-3 rounded-xl bg-indigo-50 px-4 py-2.5 sm:grid-cols-[1fr_auto_1fr] print:grid-cols-[1fr_auto_1fr] print:break-after-avoid print:border-b print:border-slate-300 dark:bg-indigo-500/15">
                  <p className="min-w-0 truncate text-xs text-slate-600 sm:text-left print:text-left dark:text-slate-300">
                    {manyProjects && lines[0].projectName ? `${lines[0].projectName}, ` : ''}{lines.length} line{lines.length === 1 ? '' : 's'}
                  </p>
                  <h3 className="font-bold">{poFlag && <AlertTriangle className="mr-1.5 inline h-4 w-4 text-rose-600 print:hidden dark:text-rose-400" aria-label="Something to check" />}{poName(po)}</h3>
                  <p className="font-bold tabular-nums sm:text-right print:text-right">{sub && amt(sub.amount, sub.currency)}</p>
                </div>
                {/* phones: each line is a small centred block; the table comes back on wider screens and in print */}
                <table className="block w-full text-sm sm:table sm:table-fixed print:table print:table-fixed">
                  <colgroup className="hidden sm:table-column-group print:table-column-group"><col className="w-[26%]" /><col className="w-[19%]" /><col className="w-[19%]" /><col className="w-[17%]" /><col className="w-[19%]" /></colgroup>
                  <thead className="hidden sm:table-header-group print:table-header-group"><tr>
                    <th className={head}>Employee</th><th className={head}>Line item</th><th className={head}>Worked</th><th className={head}>Monthly rate</th>
                    <th className={head}>Amount{oneCur && ` (${p.currency})`}</th>
                  </tr></thead>
                  <tbody className="block divide-y divide-slate-100 sm:table-row-group print:table-row-group dark:divide-slate-700/60">
                    {lines.map((l, i) => {
                      const flag = flagOf(l)
                      return (
                        <tr key={i} className={`grid grid-cols-2 items-center gap-x-3 gap-y-2 px-1 py-3.5 sm:table-row sm:p-0 print:table-row ${l.adjustment === 'ONE_OFF' ? 'bg-orange-50 dark:bg-orange-500/10' : l.adjustment === 'ONGOING' ? 'bg-violet-50 dark:bg-violet-500/10' : ''}`}>
                          <td className={`${cell} col-span-2`}>
                            <p className="font-semibold">{l.employeeName}</p>
                            <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                              {l.employeeId}
                              {flag && <span title={flag.text} className={`${tag} cursor-help print:hidden ${flag.high ? rose : amber}`}><AlertTriangle className="h-3 w-3" />Check</span>}
                              {l.kind === 'CHARGE' && <span className={`${tag} bg-slate-200 text-slate-700 dark:bg-slate-600 dark:text-slate-100`}>No candidate</span>}
                              {l.adjustment === 'ONE_OFF' && <span className={`${tag} bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300`}>One-off adjustment</span>}
                              {l.adjustment === 'ONGOING' && <span className={`${tag} bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300`}>Ongoing adjustment</span>}
                            </p>
                            {l.note && <p className={`mt-0.5 text-xs ${l.kind === 'REWARD' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>{l.note}</p>}
                          </td>
                          <td className={cell}>
                            <p className="font-semibold">L{l.lineNumber}</p>
                            {l.lineDescription && <p className="text-xs text-slate-500 dark:text-slate-400">{wrapCode(l.lineDescription)}</p>}
                          </td>
                          <td className={cell}><Worked l={l} /></td>
                          <td className={`${cell} whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300`}>
                            {l.kind === 'REWARD' ? <span aria-label="No monthly rate">–</span> : <>{amt(l.monthlyRate, l.currency)}<span className="sm:hidden print:hidden"> a month</span></>}
                          </td>
                          <td className={`${cell} whitespace-nowrap font-bold tabular-nums xl:text-[15px] print:text-[length:inherit]`}>{amt(l.amount, l.currency)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </section>
            )
          })}

          {/* printers drop background colours: on paper the total is dark text in a frame */}
          <div className="mt-7 break-inside-avoid rounded-xl bg-indigo-950 px-4 py-4 text-white print:mt-4 print:border-2 print:border-slate-800 print:bg-white print:text-black">
            <p className="text-sm">Total</p>
            <p className="break-words text-2xl font-bold tabular-nums">{money(p.total, p.currency)}</p>
          </div>
        </>
      )}
      {settings?.invoiceFooter && (
        <p className="mt-6 whitespace-pre-line text-xs text-slate-500 dark:text-slate-400">{settings.invoiceFooter}</p>
      )}
    </div>
  )
}
