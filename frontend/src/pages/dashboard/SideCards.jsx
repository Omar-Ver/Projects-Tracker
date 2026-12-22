// The Dashboard's smaller cards: PO budget (with run-out dates), Team (with empty seats), Margin and Coming up.
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Briefcase, CalendarPlus, FileClock, LogOut, User } from 'lucide-react'
import { useAuth } from '../../context'
import { fmtDate, money } from '../../format'
import { Modal, Skeleton } from '../../components/ui'
import { downloadIcs } from './calendar'
import { Big, Card, Dot, FREE, Meter, NET, PLANNED, amounts, bad, daysBetween, inDays, link, muted, ok, plural, sumBy, warn, whole } from './parts'

const wait = <div className="space-y-3"><Skeleton className="h-8 w-44" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-3/4" /></div>
const rowCls = '-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg p-2 text-left'
const hover = 'hover:bg-slate-100 dark:hover:bg-surface-raised'
const kv = 'flex items-center gap-2 text-sm'

/** Where a PO's money ends: said the same way on the card, in the tables and in the list. */
export function runOutText(r) {
  if (!r) return null
  if (!r.lastsUntil) return Number(r.monthlySpend) > 0 ? 'Lasts to the PO end' : 'Nothing billed now'
  return r.beforeEnd ? `Money lasts until about ${fmtDate(r.lastsUntil)}` : 'Lasts to the PO end'
}

export function BudgetCard({ data, runOuts, cur, className }) {
  const [open, setOpen] = useState(false)
  const m = data?.totals?.metrics
  const closed = data?.purchaseOrders.filter((p) => p.status === 'CLOSED').length
  const early = (runOuts || []).filter((r) => r.beforeEnd)
  const afterPlan = Number(m?.remainingAfterPlan)
  return (
    <Card title="PO budget" className={className}>
      {!m ? wait : <>
        <Big value={m.remaining} currency={cur} />
        <p className={`mt-1 text-[12.5px] ${muted}`}>{Number(m.remaining) < 0 ? 'more billed than' : 'left of'} <span title={money(m.totalValue, cur)}>{whole(m.totalValue)}</span>{closed > 0 ? ` · ${plural(closed, 'closed PO')} not counted as left` : ''}</p>
        <Meter m={m} />
        <ul className="grid gap-2.5">
          <li className={kv}><Dot tone={NET} /><span className="flex-1">Used so far</span><b className="tabular-nums" title={money(m.utilized, cur)}>{whole(m.utilized)}</b></li>
          <li className={kv}><Dot tone={PLANNED} /><span className="flex-1">Planned to PO end</span><b className="tabular-nums">{whole(Number(m.committed) - Number(m.utilized))}</b></li>
          <li className={kv}><Dot tone={FREE} /><span className="flex-1">Free after plan</span><b className={`tabular-nums ${afterPlan < 0 ? bad : ok}`} title={money(m.remainingAfterPlan, cur)}>{whole(m.remainingAfterPlan)}</b></li>
        </ul>
        <p className={`mt-4 border-t border-slate-200 pt-3 text-[12.5px] dark:border-slate-700/70 ${muted}`}>
          {m.utilizationPct}% used. Committed in total (used + planned): <b className="tabular-nums text-slate-900 dark:text-white" title={money(m.committed, cur)}>{whole(m.committed)}</b>
        </p>
        {runOuts?.length > 0 && (
          <p className="mt-2 text-[12.5px]">
            {early.length ? <span className={bad}><b>{early[0].poNumber}</b> runs out around {fmtDate(early[0].lastsUntil)}, before it ends{early.length > 1 ? `, and ${early.length - 1} more` : ''}. </span>
              : <span className={muted}>At today&apos;s spending every PO lasts to its end. </span>}
            <button type="button" className={`${link} !text-[12.5px]`} onClick={() => setOpen(true)}>See dates</button>
          </p>
        )}
      </>}
      {open && <RunOutModal list={runOuts} onClose={() => setOpen(false)} />}
    </Card>
  )
}

function RunOutModal({ list, onClose }) {
  const { can } = useAuth()
  return (
    <Modal open onClose={onClose} title="When will the money run out?" width="max-w-3xl" footer={<button className="btn-primary" onClick={onClose}>Done</button>}>
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">What is left on each PO, divided by what its people and charges are billed a month today. It changes when people join, leave or change price.</p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {list.map((r) => {
          const line = r.lineLastsUntil && r.lineLastsUntil < r.endDate
          return (
            <li key={r.poId} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 p-3 text-sm">
              <span className="min-w-[12rem] flex-1">
                {can.see.pos ? <Link className="font-semibold hover:underline" to={`/purchase-orders?po=${encodeURIComponent(r.poNumber)}`}>{r.poNumber}</Link> : <b>{r.poNumber}</b>}
                <span className={`block text-xs ${muted}`}>{r.projectName} · ends {fmtDate(r.endDate)}</span>
              </span>
              <span className={`tabular-nums ${muted}`}>{r.currency} {whole(r.left)} left · {whole(r.monthlySpend)} a month</span>
              <span className={`w-full sm:w-64 sm:text-right ${r.beforeEnd ? `font-semibold ${bad}` : ''}`}>{runOutText(r)}
                {line && <span className={`block text-xs font-normal ${warn}`}>Line {r.lineNumber} first, around {fmtDate(r.lineLastsUntil)}</span>}</span>
            </li>
          )
        })}
      </ul>
    </Modal>
  )
}

export function TeamCard({ data, seats, className }) {
  const { can } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const m = data?.totals?.metrics, w = data?.totals?.waiting
  const noPo = w ? w.active + w.resigning + w.poEnded : 0
  // the Employees list keeps its status tabs for the visit: open it on the one clicked
  const people = (status) => { try { sessionStorage.setItem('kept:emp.statuses', JSON.stringify([status])) } catch { /* just not preset */ } navigate('/employees') }
  const row = (Icon, tone, n, title, sub, onClick) => {
    const body = <>
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 dark:bg-surface-raised ${tone}`}><Icon className="h-4 w-4" /></span>
      <span className="min-w-0 flex-1"><b className="block text-sm">{title}</b><span className={`block text-[12.5px] ${muted}`}>{sub}</span></span>
      <span className="text-xl font-bold tabular-nums">{n}</span></>
    return onClick ? <button type="button" className={`${rowCls} ${hover}`} onClick={onClick}>{body}</button> : <div className={rowCls}>{body}</div>
  }
  const missed = sumBy((seats || []).filter((s) => Number(s.missed) > 0), (s) => s.currency, (s) => s.missed)
  return (
    <Card title="Team" className={className}>
      {!m ? wait : <>
        {row(User, ok, m.activeEmployees + w.active, 'Active', 'Hired and working', can.see.employees && (() => people('HIRED')))}
        {row(LogOut, warn, m.resigningEmployees + w.resigning, 'Resigning', 'Last working day set', can.see.employees && (() => people('RESIGNING')))}
        {noPo > 0 && <div className="rounded-lg border border-dashed border-amber-500/70 px-2 [&>*]:mx-0 [&>*]:w-full [&>*]:px-0">{row(FileClock, warn, noPo, 'Of them, no running PO', [w.active + w.resigning > 0 && `${w.active + w.resigning} no PO yet`, w.poEnded > 0 && `${w.poEnded} PO ended`, w.withoutPrice > 0 && `${w.withoutPrice} without a price`].filter(Boolean).join(' · '))}</div>}
        {row(Briefcase, 'text-sky-700 dark:text-sky-400', m.openVacancies, 'Open positions', data.totals.openWithoutPo ? `${data.totals.openWithoutPo} without a PO yet` : 'Waiting to be filled', seats?.length > 0 && (() => setOpen(true)))}
        {seats?.length > 0 && Object.keys(missed).length > 0 && (
          <p className={`mt-2 border-t border-slate-200 pt-3 text-[12.5px] dark:border-slate-700/70 ${muted}`}>
            Empty seats could have billed <b className="tabular-nums text-slate-900 dark:text-white">{amounts(missed)}</b> so far. <button type="button" className={`${link} !text-[12.5px]`} onClick={() => setOpen(true)}>See each one</button>
          </p>
        )}
      </>}
      {open && <SeatsModal seats={seats} missed={missed} onClose={() => setOpen(false)} />}
    </Card>
  )
}

function SeatsModal({ seats, missed, onClose }) {
  const { can } = useAuth()
  const total = amounts(missed)
  return (
    <Modal open onClose={onClose} title={`Open positions (${seats.length})`} width="max-w-3xl"
      footer={<>{can.see.employees && <Link to="/positions" className="btn-secondary">Open the positions page</Link>}<button className="btn-primary" onClick={onClose}>Done</button></>}>
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">Days since each position could start, and what it could have billed at its price since then{total ? <>: <b>{total}</b> in total</> : ''}.</p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {seats.map((s) => (
          <li key={s.vacancyId} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 p-3 text-sm">
            <span className="min-w-[12rem] flex-1"><b>{s.role}</b>
              <span className={`block text-xs ${muted}`}>{[s.projectName, s.poNumber ? `${s.poNumber} line ${s.lineNumber}` : 'no PO yet', s.monthlyRate != null && `${whole(s.monthlyRate)} a month`].filter(Boolean).join(' · ')}</span></span>
            <span className="tabular-nums">{s.since == null ? <span className={muted}>Waits for the leaver&apos;s last day</span> : s.days > 0 ? plural(s.days, 'day') : <span className={muted}>Starts {fmtDate(s.since)}</span>}</span>
            <b className="w-32 text-right tabular-nums">{Number(s.missed) > 0 ? `${s.currency || ''} ${whole(s.missed)}` : '—'}</b>
          </li>
        ))}
      </ul>
    </Modal>
  )
}

/** Billed minus salaries over the POs' whole period: earned so far, and where it lands with the people on them. */
export function MarginCard({ period, className }) {
  const missing = period?.reduce((t, p) => t + p.withoutSalary, 0)
  return (
    <Card title="Margin over the whole PO period" className={className}>
      {!period ? wait : period.length === 0 ? <p className={`text-sm ${muted}`}>Nothing billed on these POs yet.</p> : period.map((p) => {
        const share = Number(p.projectedMargin) > 0 ? Math.min(100, Math.max(0, (Number(p.marginToDate) / Number(p.projectedMargin)) * 100)) : 0
        return (
          <div key={p.currency} className="mb-4 last:mb-0">
            <Big value={p.marginToDate} currency={p.currency} size={period.length > 1 ? 'text-xl' : 'text-[28px]'} />
            <p className={`mt-1 text-[12.5px] ${muted}`}>earned so far{p.marginPctToDate != null ? ` · ${p.marginPctToDate}% of billed` : ''}</p>
            <div className="my-4 flex h-2.5 gap-0.5 overflow-hidden rounded-[5px]" role="img" aria-label={`${Math.round(share)}% of the expected margin earned`}>
              {share > 0 && <i className={`block min-w-[2px] ${NET}`} style={{ width: `${share}%` }} />}<i className={`block flex-1 ${FREE}`} />
            </div>
            <ul className="grid gap-2.5">
              <li className={kv}><span className="flex-1">Expected by {p.to ? fmtDate(p.to) : 'the PO end'}</span><b className={`tabular-nums ${Number(p.projectedMargin) < 0 ? bad : ''}`} title={money(p.projectedMargin, p.currency)}>{whole(p.projectedMargin)}</b></li>
              {p.projectedPct != null && <li className={kv}><span className="flex-1">Expected margin</span><b className="tabular-nums">{p.projectedPct}%</b></li>}
            </ul>
          </div>
        )
      })}
      {missing > 0 && <p className={`mt-3 text-xs ${warn}`}>{plural(missing, 'person', 'people')} without a salary recorded.</p>}
    </Card>
  )
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DateTile = ({ d }) => (
  <span className={`w-[46px] shrink-0 rounded-lg bg-slate-100 py-1 text-center text-[11px] leading-tight dark:bg-surface-raised ${muted}`}>
    {MONTHS[Number(d.slice(5, 7)) - 1]}<b className="block text-sm text-slate-900 dark:text-white">{Number(d.slice(8))}</b>{d.slice(0, 4)}
  </span>
)

export function UpcomingCard({ list, today, className }) {
  const { can } = useAuth()
  const [all, setAll] = useState(false)
  const [cal, setCal] = useState(false)
  const opens = (x) => (x.link.startsWith('/employees') ? can.see.employees : can.see.pos)
  return (
    <Card title="Coming up" className={className} action={list?.length > 0 && <>
      {list.length > 3 && <button type="button" className={link} onClick={() => setAll((a) => !a)}>{all ? 'Show less' : `See all ${list.length}`}</button>}
      <button type="button" className={`inline-flex items-center gap-1 ${link}`} onClick={() => setCal(true)}><CalendarPlus className="h-4 w-4" />Add to calendar</button>
    </>}>
      {!list ? wait : list.length === 0 ? <p className={`text-sm ${muted}`}>No dates ahead for this selection.</p> : (
        <ul className={all ? '-mr-2 max-h-80 overflow-y-auto pr-2' : ''}>
          {(all ? list : list.slice(0, 3)).map((x) => {
            const body = <><DateTile d={x.date} /><span className="min-w-0 flex-1"><b className="block text-sm">{x.title}</b><span className={`block text-[12.5px] ${muted}`}>{[x.detail, inDays(daysBetween(today, x.date))].filter(Boolean).join(' · ')}</span></span></>
            return <li key={x.key}>{opens(x) ? <Link to={x.link} className={`${rowCls} ${hover} !no-underline`}>{body}</Link> : <div className={rowCls}>{body}</div>}</li>
          })}
        </ul>
      )}
      {cal && <CalendarModal list={list} onClose={() => setCal(false)} />}
    </Card>
  )
}

const KINDS = { PO_END: 'PO end dates', LEAVING: 'Last working days', CONTRACT_END: 'Contract renewals', JOINING: 'Joining dates' }
function CalendarModal({ list, onClose }) {
  const [on, setOn] = useState(() => new Set(list.map((x) => x.key)))
  const kinds = Object.keys(KINDS).filter((k) => list.some((x) => x.kind === k))
  const flip = (keys) => setOn((s) => { const n = new Set(s), all = keys.every((k) => n.has(k)); keys.forEach((k) => (all ? n.delete(k) : n.add(k))); return n })
  const picked = list.filter((x) => on.has(x.key))
  return (
    <Modal open onClose={onClose} title="Add dates to your calendar" footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={!picked.length} onClick={() => { downloadIcs(picked); onClose() }}>Download {plural(picked.length, 'date')}</button></>}>
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">Downloads a calendar file. Open it and Outlook adds the dates as all-day events, with a reminder a week before.</p>
      {kinds.map((k) => {
        const items = list.filter((x) => x.kind === k), keys = items.map((x) => x.key)
        return (
          <fieldset key={k} className="mb-4 last:mb-0">
            <label className="flex cursor-pointer items-center gap-2.5 py-1 text-sm font-semibold"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={keys.every((x) => on.has(x))} onChange={() => flip(keys)} />{KINDS[k]} ({items.length})</label>
            <div className="ml-6 max-h-44 overflow-y-auto">
              {items.map((x) => (
                <label key={x.key} className="flex cursor-pointer items-center gap-2.5 py-1 text-sm">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-indigo-600" checked={on.has(x.key)} onChange={() => flip([x.key])} />
                  <span className="min-w-0 flex-1 truncate">{x.title}</span><span className={`shrink-0 text-xs tabular-nums ${muted}`}>{fmtDate(x.date)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )
      })}
    </Modal>
  )
}
