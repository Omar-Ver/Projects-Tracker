import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ChevronLeft, ChevronRight, Target } from 'lucide-react'
import { api, errorText, qs } from '../../api'
import { useAuth, useToast } from '../../context'
import { defaultCurrency, money, plainAmount } from '../../format'
import { Field, Modal, Skeleton } from '../../components/ui'
import { Big, Card, Dot, NET, NO_PO, NoPoTag, REWARD, SALARY, Segmented, bad, compact, link, muted, ok, plural, whole } from './parts'

const pad = (n) => String(n).padStart(2, '0')
/** 'YYYY-MM' moved by a number of months. */
export const shift = (ym, n) => { const t = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}` }
/** year: null leaves the year out. */
const name = (ym, month = 'long', year = 'numeric') => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString('en-US', { month, ...(year ? { year } : {}) })
/** The axis ends on a round number just above the tallest bar. */
export const niceTop = (v) => { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)); return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((k) => k * p >= v) * p }
const change = (now, before) => (before > 0 ? ((now - before) / before) * 100 : null)

/** The year on screen and the one before it (to compare with), kept while the filters stay the same. */
export function useMoney(params, year, version, on) {
  const [store, setStore] = useState({ key: '', y: {} })
  const [error, setError] = useState(null)
  const cache = useRef({ key: '', y: {} })
  const key = JSON.stringify([params, version])
  useEffect(() => {
    if (!on || !year) return undefined
    let off = false
    ;(async () => {
      for (const y of [year, year - 1]) {
        if (cache.current.key === key && cache.current.y[y]) continue
        const d = await api.get('/api/dashboard/money' + qs({ ...params, year: y }))
        if (off) return
        cache.current = { key, y: { ...(cache.current.key === key ? cache.current.y : {}), [y]: d } }
        setStore(cache.current); setError(null)
      }
    })().catch((e) => !off && setError(errorText(e)))
    return () => { off = true }
  }, [key, year, on]) // eslint-disable-line react-hooks/exhaustive-deps
  return { years: store.y, loading: store.key !== key || !store.y[year], error }
}

/** What the card shows: the months of the chosen period, and the same length before it / a year before. */
function months(view, at) {
  const y = at.slice(0, 4), m = Number(at.slice(5, 7))
  if (view === 'm') return [at]
  const first = view === 'q' ? `${y}-${pad(Math.floor((m - 1) / 3) * 3 + 1)}` : `${y}-01`
  return Array.from({ length: view === 'q' ? 3 : 12 }, (_, i) => shift(first, i))
}

export default function RevenueCard({ money: { years, loading, error }, net, view, at, onView, onAt, thisMonth, seesPeople, onChanged, className }) {
  const { can } = useAuth()
  const [picked, setCur] = useState(null)
  const [hover, setHover] = useState(null)
  const [people, setPeople] = useState(false)
  const [target, setTarget] = useState(false)
  const year = Number(at.slice(0, 4)), data = years[year]
  const curs = useMemo(() => {
    const t = {}
    data?.months.forEach((m) => Object.entries(m.revenue).forEach(([c, v]) => { t[c] = (t[c] || 0) + Number(v) }))
    return Object.keys(t).sort((a, b) => t[b] - t[a])
  }, [data])
  // amounts in different currencies are never added: one at a time
  const cur = curs.includes(picked) ? picked : curs[0] ?? defaultCurrency()
  const seesNet = data?.months[0].salaries != null

  const month = (ym) => years[Number(ym.slice(0, 4))]?.months[Number(ym.slice(5, 7)) - 1]
  const fig = (list) => {
    const ms = list.map(month)
    if (ms.some((m) => !m)) return null
    const s = (k) => ms.reduce((t, m) => t + Number(m[k]?.[cur] || 0), 0)
    const rev = s('revenue'), rewards = s('rewards'), sal = s('salaries')
    return { rev, rewards, sal, net: rev - rewards - sal, billed: rev - rewards, noPo: s('waiting'), noPoPeople: Math.max(...ms.map((m) => m.waitingPeople)), planned: ms.filter((m) => m.planned).length,
      proRated: s0(ms, 'proRated'), people: Math.max(...ms.map((m) => m.people)), noSalary: Math.max(...ms.map((m) => m.withoutSalary)) }
  }
  const all = months(view, at)
  // the year counts what has happened; a month or quarter ahead shows what is planned
  const soFar = view === 'y' && all.includes(thisMonth) ? all.filter((m) => m <= thisMonth) : all
  const now = fig(soFar)
  const lastYear = fig(soFar.map((m) => shift(m, -12)))
  const before = view === 'y' ? null : fig(all.map((m) => shift(m, view === 'q' ? -3 : -1)))
  const q = Math.floor((Number(at.slice(5, 7)) - 1) / 3) + 1
  const label = view === 'm' ? name(at) : view === 'q' ? `Q${q} ${year}` : soFar.length < 12 ? `${year} so far` : String(year)
  const beforeLabel = view === 'm' ? name(shift(at, -1), 'short', shift(at, -1).slice(0, 4) === at.slice(0, 4) ? null : 'numeric') : `Q${q === 1 ? `4 ${year - 1}` : q - 1}`
  const lastLabel = view === 'm' ? name(shift(at, -12), 'short') : view === 'q' ? `Q${q} ${year - 1}` : soFar.length < 12 ? `the same months of ${year - 1}` : year - 1
  const goal = Number(data?.targets?.[cur] || 0)
  const step = view === 'm' ? 1 : view === 'q' ? 3 : 12
  const min = Number(thisMonth.slice(0, 4)) - 10, max = Number(thisMonth.slice(0, 4)) + 5
  const can_ = (n) => { const y = Number(shift(at, n).slice(0, 4)); return y >= min && y <= max }
  const ytd = data && fig(data.months.filter((m) => !m.planned).map((m) => m.month))

  const bars = data ? data.months.map((m, i) => {
    const rev = Number(m.revenue[cur] || 0), rewards = seesNet ? Number(m.rewards[cur] || 0) : 0, sal = seesNet ? Number(m.salaries[cur] || 0) : 0
    return { ym: m.month, i, rev, rewards, sal, net: rev - rewards - sal, noPo: Number(m.waiting[cur] || 0), planned: m.planned, last: Number(month(shift(m.month, -12))?.revenue[cur] || 0) }
  }) : []
  const top = niceTop(Math.max(goal, ...bars.map((b) => Math.max(b.rev, b.last))))
  const h = (v) => `${(Math.max(0, v) / top) * 92}%`
  const delta = (v, than) => v != null && (
    <span className="whitespace-nowrap"><b className={v >= 0 ? ok : bad}>{v >= 0 ? '▲' : '▼'} {Math.abs(v).toFixed(1)}%</b> compared with {than}</span>
  )
  const tip = bars[hover]

  return (
    <Card title="Revenue" className={className} action={<>
      {curs.length > 1 && <Segmented label="Currency" options={curs.map((c) => [c, c || defaultCurrency()])} value={cur} onChange={setCur} />}
      <Segmented label="Show by" options={[['m', 'Month'], ['q', 'Quarter'], ['y', 'Year']]} value={view} onChange={onView} />
      <span className="inline-flex items-center gap-0.5">
        <button type="button" className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-surface-raised" aria-label="Earlier" disabled={!can_(-step)} onClick={() => onAt(shift(at, -step))}><ChevronLeft className="h-4 w-4" /></button>
        <span className="min-w-[7.5rem] text-center text-[13.5px] font-semibold" aria-live="polite">{label}</span>
        <button type="button" className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-surface-raised" aria-label="Later" disabled={!can_(step)} onClick={() => onAt(shift(at, step))}><ChevronRight className="h-4 w-4" /></button>
      </span>
    </>}>
      {error && <p className={`mb-3 text-sm ${bad}`}>{error}</p>}
      {!data || !now ? (error ? null : <div className="space-y-4"><Skeleton className="h-9 w-56" /><Skeleton className="h-48 w-full" /></div>) : (
        <div className={`transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <div className="mb-4 flex flex-wrap items-end gap-x-8 gap-y-3">
            <div className="min-w-0">
              <Big value={now.rev} currency={cur} size="text-[29px] sm:text-[34px]" />
              <p className={`mt-1 flex flex-wrap gap-x-3 text-[12.5px] ${muted}`}>
                {before && delta(change(now.rev, before.rev), beforeLabel)}
                {lastYear && delta(change(now.rev, lastYear.rev), lastLabel)}
                {now.planned > 0 && <span>{now.planned === soFar.length ? 'Planned with today\'s people' : `includes ${plural(now.planned, 'planned month')}`}</span>}
                {view === 'm' && <span>{plural(now.people, 'person', 'people')}{now.proRated > 0 ? ` · ${now.proRated} for part of the month` : ''}</span>}
              </p>
              {now.noPo > 0 && (
                <p className="mt-1.5 flex items-start gap-1.5 text-[12.5px]" title="No PO yet (at their temporary unit price) or their PO ended (at its last price). Nothing is invoiced until a PO covers it."><span className="mt-[5px] flex"><Dot tone={NO_PO} /></span>
                  <span>includes <b className="tabular-nums">{whole(now.noPo)}</b> from {plural(now.noPoPeople, 'person', 'people')} with no running PO, not invoiced yet</span></p>)}
            </div>
            {seesNet && <>
              <Figure tone={SALARY} label="Salaries" value={now.sal} cur={cur} />
              <Figure tone={NET} label="Net revenue" value={now.net} cur={cur} pct={now.billed > 0 ? (now.net / now.billed) * 100 : null} />
              {now.rewards > 0 && <Figure tone={REWARD} label="Rewards" value={now.rewards} cur={cur} title="One-time rewards are billed and passed on in full, so they are not part of the net" />}
            </>}
            {goal > 0 && <Figure label="Target" value={goal * soFar.length} cur={cur} pct={(now.rev / (goal * soFar.length)) * 100} pctNote="reached" />}
          </div>

          <div className="grid h-[176px] grid-cols-[38px_1fr]">
            <div className={`relative mb-[22px] text-[11px] tabular-nums ${muted}`} aria-hidden="true">
              {[0, 0.5, 1].map((k) => <span key={k} className="absolute right-2 translate-y-1/2" style={{ bottom: `${k * 92}%` }}>{compact(top * k)}</span>)}
            </div>
            <div className="relative mb-[22px] flex gap-0.5 border-b border-slate-200 dark:border-slate-700" onMouseLeave={() => setHover(null)}>
              {[46, 92].map((b) => <i key={b} aria-hidden="true" className="absolute inset-x-0 border-t border-slate-200/70 dark:border-slate-700/70" style={{ bottom: `${b}%` }} />)}
              {bars.map((b) => {
                const on = all.includes(b.ym), stacked = seesNet && !b.planned && b.net >= 0
                return (
                  <button key={b.ym} type="button" onMouseEnter={() => setHover(b.i)} onFocus={() => setHover(b.i)} onBlur={() => setHover(null)}
                    onClick={() => { onAt(b.ym); if (view === 'y') onView('m') }} aria-current={on && view === 'm' ? 'true' : undefined}
                    aria-label={`${name(b.ym)}: ${b.planned ? 'planned' : 'revenue'} ${money(b.rev, cur)}${b.noPo > 0 ? `, of it with no running PO ${money(b.noPo, cur)}` : ''}${seesNet ? `, salaries ${money(b.sal, cur)}, net ${money(b.net, cur)}` : ''}`}
                    className={`relative flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5 rounded-md ${on ? '' : 'opacity-40 hover:opacity-80'}`}>
                    {b.planned ? <s className="block w-[72%] max-w-[24px] rounded-t border border-dashed border-[#0284c7] bg-[#0284c7]/15 dark:border-[#0ea5e9] dark:bg-[#0ea5e9]/15" style={{ height: h(b.rev), display: b.rev > 0 ? undefined : 'none' }} />
                      : stacked ? <>
                        {b.rewards > 0 && <s className={`block w-[72%] max-w-[24px] rounded-t ${REWARD}`} style={{ height: h(b.rewards) }} />}
                        <s className={`block w-[72%] max-w-[24px] ${b.rewards > 0 ? '' : 'rounded-t'} ${NET}`} style={{ height: h(b.net) }} />
                        <s className={`block w-[72%] max-w-[24px] ${SALARY}`} style={{ height: h(b.sal) }} />
                      </> : <s className={`block w-[72%] max-w-[24px] rounded-t ${NET}`} style={{ height: h(b.rev) }} />}
                    {b.noPo > 0 && <i aria-hidden="true" className={`absolute bottom-0 left-[calc(50%+min(36%,12px)+1px)] w-[3px] rounded-t ${NO_PO}`} style={{ height: h(b.noPo) }} />}
                    {b.last > 0 && <i aria-hidden="true" className="absolute left-1/2 h-[2px] w-[92%] max-w-[32px] -translate-x-1/2 rounded bg-slate-500 dark:bg-slate-300" style={{ bottom: h(b.last) }} />}
                    <em className={`absolute -bottom-[21px] text-[11.5px] not-italic ${on ? 'font-bold' : muted}`}>
                      <span className="sm:hidden">{name(b.ym, 'narrow', null)}</span><span className="hidden sm:inline">{name(b.ym, 'short', null)}</span>
                    </em>
                  </button>
                )
              })}
              {goal > 0 && <i aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-rose-500" style={{ bottom: h(goal) }} />}
              {tip && (
                <div role="status" className={`pointer-events-none absolute bottom-full z-10 mb-1 w-max max-w-[16rem] rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white shadow-xl dark:bg-[#111214] ${tip.i < 3 ? 'left-0' : tip.i > 8 ? 'right-0' : ''}`}
                  style={tip.i >= 3 && tip.i <= 8 ? { left: `${((tip.i + 0.5) / 12) * 100}%`, transform: 'translateX(-50%)' } : undefined}>
                  <p className="font-semibold">{name(tip.ym)}{tip.planned ? ' · planned' : ''}</p>
                  <Tip label={tip.planned ? 'Planned' : 'Revenue'} v={tip.rev} />
                  {tip.noPo > 0 && <Tip label="Of it, no running PO" v={tip.noPo} />}
                  {seesNet && <><Tip label="Salaries" v={tip.sal} /><Tip label="Net" v={tip.net} />{tip.rewards > 0 && <Tip label="Rewards" v={tip.rewards} />}</>}
                  {tip.last > 0 && <Tip label="A year before" v={tip.last} />}
                </div>
              )}
            </div>
          </div>
          {(goal > 0 || bars.some((b) => b.last > 0 || b.noPo > 0) || bars.some((b) => b.planned && b.rev > 0)) && (
            <p className={`mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs ${muted}`}>
              {goal > 0 && <span className="inline-flex items-center gap-1.5"><i className="w-4 border-t-2 border-dashed border-rose-500" />Target {compact(goal)} a month</span>}
              {bars.some((b) => b.last > 0) && <span className="inline-flex items-center gap-1.5"><i className="h-[2px] w-4 rounded bg-slate-500 dark:bg-slate-300" />{year - 1}</span>}
              {bars.some((b) => b.planned && b.rev > 0) && <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm border border-dashed border-[#0284c7] dark:border-[#0ea5e9]" />Planned</span>}
              {bars.some((b) => b.noPo > 0) && <span className="inline-flex items-center gap-1.5"><i className={`h-2.5 w-[3px] rounded-t ${NO_PO}`} />Part of the bar with no running PO</span>}
            </p>
          )}

          {now.noSalary > 0 && seesNet && (
            <p className={`mt-3 flex items-start gap-1.5 text-xs ${muted}`}><AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-500" />
              {now.noSalary} {now.noSalary === 1 ? 'person has' : 'people have'} no salary recorded, so the whole amount counts as net.</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-200 pt-3 dark:border-slate-700/70">
            <span className={`flex-1 whitespace-nowrap text-[12.5px] ${muted}`}>
              {ytd && ytd.rev > 0 && <>{year}{data.months.some((m) => m.planned) ? ' so far' : ''} <b className="tabular-nums text-slate-900 dark:text-white">{cur || defaultCurrency()} {plainAmount(ytd.rev)}</b></>}
            </span>
            {at !== thisMonth && <button type="button" className={link} onClick={() => { onAt(thisMonth); onView('m') }}>This month</button>}
            {data.mayTarget && <button type="button" className={link} onClick={() => setTarget(true)}>{goal > 0 ? 'Change target' : 'Set a target'}</button>}
            {seesPeople && net?.people.length > 0 && <button type="button" className={link} aria-expanded={people} onClick={() => setPeople((p) => !p)}>{people ? 'Hide people' : 'See each person'}</button>}
            {can.see.invoices && <Link to="/invoices" className={link}>Open invoice</Link>}
          </div>
          {people && seesPeople && net && <PeopleTable n={net} />}
        </div>
      )}
      {target && <TargetModal year={year} targets={data.targets} currency={cur || defaultCurrency()} onClose={() => setTarget(false)} onSaved={() => { setTarget(false); onChanged() }} />}
    </Card>
  )
}
const s0 = (ms, k) => ms.reduce((t, m) => t + m[k], 0)
const Tip = ({ label, v }) => <p className="flex justify-between gap-5 tabular-nums"><span className="text-slate-300">{label}</span>{plainAmount(v)}</p>

function Figure({ tone, label, value, cur, pct, pctNote, title }) {
  return (
    <div title={title}>
      <p className={`flex items-center gap-1.5 text-[12.5px] ${muted}`}>{tone ? <Dot tone={tone} /> : <Target className="h-3.5 w-3.5 text-rose-500" />}{label}</p>
      <p className={`text-lg font-bold tabular-nums ${value < 0 ? bad : ''}`} title={money(value, cur)}>{whole(value)}
        {pct != null && <span className={`ml-1.5 text-[12.5px] font-semibold ${muted}`}>{pct.toFixed(1)}%{pctNote ? ` ${pctNote}` : ''}</span>}</p>
    </div>
  )
}

/** Each person of the chosen month: billed, salary for the same days, and what is left. */
function PeopleTable({ n }) {
  const pct = (v) => (v == null ? '—' : `${v}%`)
  // the monthly price or salary, only when it isn't the amount itself (part of a month, extra charges)
  const monthly = (v, amount) => v != null && Number(v) !== Number(amount) && <p className={`text-xs font-normal ${muted}`}>{plainAmount(v)}/mo</p>
  return (
    <div className="mt-3 overflow-x-auto">
      <p className={`mb-1 text-xs ${muted}`}>{name(`${n.year}-${pad(n.month)}`)}, by person{n.totals.length > 1 ? ' · amounts are in each PO\'s own currency' : ''}</p>
      <table className="table-stack min-w-full text-sm">
        <thead><tr>{['Person', 'Days', 'Revenue', 'Salary', 'Net', 'Margin'].map((h, i) => (
          <th key={h} className={`whitespace-nowrap px-3 py-2 text-xs font-semibold ${muted} ${i ? 'text-right' : 'text-left'}`}>{h}</th>))}</tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {n.people.map((p) => {
            const c = 'px-3 py-2 text-right tabular-nums !whitespace-nowrap'
            return (
              <tr key={p.employeeId || p.name}>
                <td className="px-3 py-2"><p className="whitespace-nowrap font-semibold">{p.name}{p.noPo && <span className="ml-1.5"><NoPoTag kind={p.noPo} /></span>}</p><p className={`text-xs ${muted}`}>{[p.employeeId, p.project, p.poNumbers].filter(Boolean).join(' · ')}</p></td>
                <td className={c}>{p.unitPrice == null ? '—' : p.days === p.totalDays ? 'full' : `${p.days} of ${p.totalDays}`}</td>
                <td className={c}>{plainAmount(p.billed)}{monthly(p.unitPrice, p.billed)}</td>
                <td className={c}>{p.salary == null && !Number(p.salaryCost) ? <span className="text-amber-600">not set</span> : <>{Number(p.salaryCost) ? plainAmount(p.salaryCost) : '—'}{monthly(p.salary, p.salaryCost)}</>}</td>
                <td className={`${c} font-semibold ${Number(p.net) < 0 ? bad : ''}`}>{plainAmount(p.net)}</td>
                <td className={`${c} ${Number(p.net) < 0 ? bad : ''}`}>{pct(p.marginPct)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function TargetModal({ year, targets, currency, onClose, onSaved }) {
  const toast = useToast()
  const [cur, setCur] = useState(currency)
  const [value, setValue] = useState(targets?.[currency] ? String(Number(targets[currency])) : '')
  const [busy, setBusy] = useState(false)
  const save = async (monthly) => {
    setBusy(true)
    try { await api.put('/api/dashboard/target', { year, currency: cur, monthly }); toast.success(monthly ? 'Target saved' : 'Target removed', monthly ? `${cur} ${whole(monthly)} a month in ${year}` : undefined); onSaved() }
    catch (e) { toast.error('Could not save the target', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Revenue target for ${year}`} footer={<>
      {Number(targets?.[cur]) > 0 && <button className="btn-ghost mr-auto" disabled={busy} onClick={() => save(null)}>Remove target</button>}
      <button className="btn-secondary" onClick={onClose}>Cancel</button>
      <button className="btn-primary" disabled={busy || !(Number(value) > 0) || !/^[A-Z]{3}$/.test(cur)} onClick={() => save(Number(value))}>Save</button></>}>
      <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
        <Field label="Amount a month"><input autoFocus type="number" min="0" step="0.01" className="input" value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 60000" /></Field>
        <Field label="Currency"><input className="input" maxLength={3} value={cur} onChange={(e) => { const c = e.target.value.toUpperCase(); setCur(c); if (targets?.[c]) setValue(String(Number(targets[c]))) }} /></Field>
      </div>
      <p className={`mt-3 text-sm ${muted}`}>The whole company&apos;s billing. Everyone who sees all clients on the Dashboard sees the line; it is hidden while something is filtered.</p>
    </Modal>
  )
}
