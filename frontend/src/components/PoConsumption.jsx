// A PO's budget consumption for executives: headline figures, budget used vs time elapsed, a cumulative chart
// against the PO value, consumption per month, and who / which lines used it. Printable.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Printer, CheckCircle2, AlertTriangle, TrendingUp, TrendingDown, ChevronRight } from 'lucide-react'
import { api, errorText } from '../api'
import { fmtDate, money, plainAmount } from '../format'
import { Modal, Spinner } from './ui'
import ReportChart from './ReportChart'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const label = (ym) => { const [y, m] = ym.split('-'); return `${MONTHS[Number(m) - 1]} ${y.slice(2)}` }
const short = (v) => { const a = Math.abs(v); return a >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : String(Math.round(v)) }

const VERDICTS = {
  ON_TRACK: { text: 'On track', note: 'Spending is in line with the time elapsed and the plan fits the budget.', icon: CheckCircle2, tone: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-500/10 dark:text-emerald-300' },
  UNDER_USED: { text: 'Under-used', note: 'Much less of the budget is used than the time elapsed: there is room for more people.', icon: TrendingDown, tone: 'text-sky-700 bg-sky-50 dark:bg-sky-500/10 dark:text-sky-300' },
  AHEAD: { text: 'Spending ahead of time', note: 'More of the budget is used than the time elapsed; the plan still fits.', icon: TrendingUp, tone: 'text-amber-800 bg-amber-50 dark:bg-amber-500/10 dark:text-amber-200' },
  RUNS_OUT_EARLY: { text: 'Budget runs out early', note: 'At the current monthly cost the budget ends before the PO does.', icon: AlertTriangle, tone: 'text-rose-700 bg-rose-50 dark:bg-rose-500/10 dark:text-rose-300' },
  OVER: { text: 'Over budget by the end', note: 'Current people and open vacancies, billed until the PO ends, cost more than the PO value.', icon: AlertTriangle, tone: 'text-rose-700 bg-rose-50 dark:bg-rose-500/10 dark:text-rose-300' },
}

export default function PoConsumption({ poId, onClose }) {
  const [c, setC] = useState(null)
  const [error, setError] = useState(null)
  const body = useRef(null)
  useEffect(() => { api.get(`/api/purchase-orders/${poId}/consumption`).then(setC).catch((e) => setError(errorText(e))) }, [poId])

  // print just this summary in a clean window (save as PDF from there)
  const print = () => {
    const w = window.open('', '_blank')
    if (!w) return
    const styles = [...document.querySelectorAll('link[rel=stylesheet], style')].map((n) => n.outerHTML).join('')
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${c.poNumber} consumption</title>${styles}</head><body class="bg-white p-6 text-slate-900">${body.current.outerHTML}</body></html>`)
    w.document.close()
    setTimeout(() => w.print(), 400)
  }
  const title = c ? `${c.poNumber} · budget consumption` : 'Budget consumption'
  return (
    <Modal open onClose={onClose} title={title} width="max-w-6xl"
      footer={<>{c && <button className="btn-secondary" onClick={print}><Printer className="h-4 w-4" />Print / PDF</button>}<button className="btn-primary" onClick={onClose}>Close</button></>}>
      {error && <p className="text-sm text-rose-600">{error}</p>}
      {!c && !error && <div className="flex justify-center p-12"><Spinner /></div>}
      {c && <div ref={body}><Summary c={c} /></div>}
    </Modal>
  )
}

function Summary({ c }) {
  const cur = c.currency
  const v = VERDICTS[c.verdict] || VERDICTS.ON_TRACK
  const Icon = v.icon
  const cats = c.months.map((m) => label(m.month))
  const hasInvoices = c.invoiced != null
  const monthly = [
    { key: 'consumed', label: 'Consumed', values: c.months.map((m) => Number(m.consumed)) },
    { key: 'planned', label: 'Planned', values: c.months.map((m) => Number(m.planned)) },
    ...(hasInvoices ? [{ key: 'invoiced', label: 'Invoiced', values: c.months.map((m) => Number(m.invoiced)) }] : []),
  ]
  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600 dark:text-slate-400">{c.project} · {fmtDate(c.startDate)} → {fmtDate(c.endDate)} · {c.status.toLowerCase()} · as of {fmtDate(c.asOf)}</p>

      {/* headline */}
      <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 sm:gap-3 lg:grid-cols-5">
        <Tile label="PO value" value={money(c.value, cur)} />
        <Tile label="Consumed to date" value={money(c.consumed, cur)} sub={`${c.pctUsed}% of the value`} />
        {c.status === 'CLOSED'
          ? <Tile label="Unused (PO closed)" value={money(c.remaining, cur)} sub="not counted as remaining" />
          : <Tile label="Remaining now" value={money(c.remaining, cur)} danger={Number(c.remaining) < 0} />}
        <Tile label="Projected at PO end" value={money(c.projectedTotal, cur)} sub={`${Number(c.projectedLeft) >= 0 ? 'leaves' : 'over by'} ${money(Math.abs(Number(c.projectedLeft)), cur)}`} danger={Number(c.projectedLeft) < 0} />
        <Tile label="Monthly cost now" value={money(c.monthlyRunRate, cur)} sub={c.runsOutOn ? `budget runs out ${fmtDate(c.runsOutOn)}` : 'people on it today'} danger={!!c.runsOutOn} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
          <p className="mb-3 text-sm font-semibold">Budget used vs time elapsed</p>
          <Meter label="Budget used" pct={c.pctUsed} text={`${c.pctUsed}% · ${money(c.consumed, cur)} of ${money(c.value, cur)}`} />
          <Meter label="Time elapsed" pct={c.pctTimeElapsed} text={`${c.pctTimeElapsed}% · month ${c.monthsElapsed} of ${c.monthsTotal}`} muted />
          {hasInvoices && <p className="mt-2 text-xs text-slate-500">Invoiced so far: <b className="text-slate-700 dark:text-slate-200">{money(c.invoiced, cur)}</b> ({Number(c.value) ? ((Number(c.invoiced) / Number(c.value)) * 100).toFixed(1) : 0}% of the value)</p>}
        </div>
        <div className={`flex items-start gap-3 rounded-xl p-4 ${v.tone}`}>
          <Icon className="mt-0.5 h-5 w-5 shrink-0" />
          <div><p className="font-semibold">{v.text}</p><p className="mt-1 text-xs opacity-90">{v.note}</p></div>
        </div>
      </div>

      {/* cumulative */}
      <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <p className="text-sm font-semibold">Cumulative consumption against the PO value</p>
        <p className="mb-3 text-xs text-slate-500">Solid: consumed so far. Second line: where it lands if current people and open vacancies are billed to the PO end.</p>
        <BurnUp months={c.months} value={Number(c.value)} cur={cur} />
      </div>

      {/* per month */}
      <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <p className="mb-3 text-sm font-semibold">Per month</p>
        <ReportChart kind="columns" title="Consumption per month" categories={cats} series={monthly} format={(x) => money(x, cur)} shortFormat={short} />
        <div className="mt-4 max-h-80 overflow-auto print:max-h-none print:overflow-visible">
          <table className="min-w-full text-sm">
            <thead className="sticky top-0 bg-white dark:bg-surface-card"><tr>
              {['Month', 'People', 'Consumed', 'Planned', ...(hasInvoices ? ['Invoiced'] : []), 'Cumulative', '% of value'].map((h, i) => <th key={h} className={`th whitespace-nowrap ${i ? 'text-right' : ''}`}>{h}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {c.months.map((m) => (
                <tr key={m.month} className={m.past ? '' : 'text-slate-500'}>
                  <td className="whitespace-nowrap px-4 py-1.5">{label(m.month)}{!m.past && <span className="ml-1 text-xs">(plan)</span>}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{m.headcount}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{plainAmount(m.consumed)}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{Number(m.planned) ? plainAmount(m.planned) : '—'}</td>
                  {hasInvoices && <td className="px-4 py-1.5 text-right tabular-nums">{Number(m.invoiced) ? plainAmount(m.invoiced) : '—'}</td>}
                  <td className="px-4 py-1.5 text-right font-medium tabular-nums">{plainAmount(m.cumulative)}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{m.cumulativePct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <LineMonths c={c} />

      <div className="space-y-4">
        <div className="overflow-x-auto rounded-xl border border-slate-200 p-4 dark:border-slate-800">
          <p className="mb-2 text-sm font-semibold">By line</p>
          <table className="min-w-full text-sm">
            <thead><tr><th className="th">Line</th><th className="th text-right">Value</th><th className="th text-right">Consumed</th><th className="th text-right">Left now</th><th className="th">Used</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {c.lines.map((l) => (
                <tr key={l.lineNumber}>
                  <td className="px-4 py-1.5"><b>{l.lineNumber}</b> <span className="text-xs text-slate-500">{l.description} · {l.people} {l.people === 1 ? 'person' : 'people'}</span></td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{plainAmount(l.value)}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums">{plainAmount(l.consumed)}</td>
                  <td className={`px-4 py-1.5 text-right tabular-nums ${Number(l.remaining) < 0 ? 'text-rose-600' : ''}`}>{plainAmount(l.remaining)}</td>
                  <td className="w-32 px-4 py-1.5"><Bar pct={l.pctUsed} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PeopleSection c={c} />
      </div>
      <p className="text-xs text-slate-500">Consumed = day-based cost of the people on the PO's lines up to today (the same proration as invoices), plus one-time rewards in their billing month. Planned = the rest of their time to their last day or the PO end, plus open vacancies from when they are available.</p>
    </div>
  )
}

function Tile({ label, value, sub, danger }) {
  return (
    <div className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`mt-0.5 text-sm font-bold tabular-nums sm:text-lg ${danger ? 'text-rose-600' : ''}`}>{value}</p>
      {sub && <p className={`text-xs ${danger ? 'text-rose-600' : 'text-slate-500'}`}>{sub}</p>}
    </div>
  )
}

function Meter({ label, pct, text, muted }) {
  return (
    <div className="mb-3 viz-root">
      <div className="mb-1 flex justify-between text-xs"><span className="font-medium">{label}</span><span className="tabular-nums text-slate-500">{text}</span></div>
      <svg width="100%" height="12" aria-label={`${label} ${pct}%`} role="img">
        <rect x="0" y="0" width="100%" height="12" rx="4" fill="var(--viz-grid)" />
        <rect x="0" y="0" width={`${Math.max(0, Math.min(100, pct))}%`} height="12" rx="4" fill={muted ? 'var(--viz-muted)' : 'var(--series-1)'} />
      </svg>
    </div>
  )
}

function Bar({ pct }) {
  return (
    <div className="viz-root flex items-center gap-2">
      <svg width="100%" height="8" aria-hidden="true"><rect width="100%" height="8" rx="4" fill="var(--viz-grid)" /><rect width={`${Math.max(0, Math.min(100, pct))}%`} height="8" rx="4" fill="var(--series-1)" /></svg>
      <span className="w-12 text-right text-xs tabular-nums text-slate-500">{pct}%</span>
    </div>
  )
}

/** Cumulative consumed (to date) and projected (to the PO end) against the PO value, one money axis. */
function BurnUp({ months, value, cur }) {
  const ref = useRef(null)
  const [w, setW] = useState(700)
  const [tip, setTip] = useState(null)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(220, Math.floor(e.contentRect.width))))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  const narrow = w < 420
  const H = narrow ? 220 : 260, P = { t: 14, r: narrow ? 52 : 64, b: 30, l: narrow ? 44 : 60 }
  const pts = useMemo(() => {
    let cons = 0
    return months.map((m) => { cons += Number(m.consumed); return { m: m.month, actual: m.past ? cons : null, total: Number(m.cumulative) } })
  }, [months])
  const max = Math.max(value, ...pts.map((p) => p.total), 1) * 1.08
  const n = pts.length, iw = w - P.l - P.r, ih = H - P.t - P.b
  const x = (i) => P.l + (n === 1 ? iw / 2 : (iw * i) / (n - 1))
  const y = (v) => P.t + ih - (v / max) * ih
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max)
  const lastActual = pts.map((p, i) => (p.actual != null ? i : -1)).filter((i) => i >= 0).pop()
  const every = Math.max(1, Math.ceil(n / Math.floor(iw / 60)))
  const move = (ev) => {
    const b = ev.currentTarget.getBoundingClientRect()
    const px = ((ev.clientX - b.left) / b.width) * w
    setTip(Math.max(0, Math.min(n - 1, Math.round(((px - P.l) / iw) * (n - 1)))))
  }
  return (
    <div className="viz-root relative" ref={ref}>
      <ul className="mb-2 flex flex-wrap gap-4 text-xs" style={{ color: 'var(--viz-ink-2)' }}>
        <li className="flex items-center gap-1.5"><svg width="16" height="8"><line x1="0" y1="4" x2="16" y2="4" stroke="var(--series-1)" strokeWidth="2" /></svg>Consumed so far</li>
        <li className="flex items-center gap-1.5"><svg width="16" height="8"><line x1="0" y1="4" x2="16" y2="4" stroke="var(--series-2)" strokeWidth="2" /></svg>Projected to PO end</li>
        <li className="flex items-center gap-1.5"><svg width="16" height="8"><line x1="0" y1="4" x2="16" y2="4" stroke="var(--viz-ink-2)" strokeWidth="1" /></svg>PO value</li>
      </ul>
      <svg width={w} height={H} onPointerMove={move} onPointerLeave={() => setTip(null)} role="img" aria-label="Cumulative consumption against the PO value">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={P.l} x2={w - P.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--viz-axis)' : 'var(--viz-grid)'} />
            <text x={P.l - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--viz-muted)">{short(t)}</text>
          </g>
        ))}
        {pts.map((p, i) => (n - 1 - i) % every === 0 && <text key={p.m} x={x(i)} y={H - 10} textAnchor="middle" fontSize="11" fill="var(--viz-muted)">{label(p.m)}</text>)}
        <line x1={P.l} x2={w - P.r} y1={y(value)} y2={y(value)} stroke="var(--viz-ink-2)" strokeWidth="1" />
        <text x={w - P.r + 6} y={y(value)} dy="0.32em" fontSize="11" fill="var(--viz-ink-2)">PO value</text>
        {lastActual != null && lastActual < n - 1 && (
          <polyline fill="none" stroke="var(--series-2)" strokeWidth="2" strokeLinejoin="round"
            points={pts.slice(lastActual).map((p, k) => `${x(lastActual + k)},${y(p.total)}`).join(' ')} />
        )}
        {lastActual == null && <polyline fill="none" stroke="var(--series-2)" strokeWidth="2" points={pts.map((p, i) => `${x(i)},${y(p.total)}`).join(' ')} />}
        {lastActual != null && (
          <polyline fill="none" stroke="var(--series-1)" strokeWidth="2" strokeLinejoin="round"
            points={pts.slice(0, lastActual + 1).map((p, i) => `${x(i)},${y(p.actual)}`).join(' ')} />
        )}
        {lastActual != null && <circle cx={x(lastActual)} cy={y(pts[lastActual].actual)} r="4" fill="var(--series-1)" stroke="var(--viz-surface)" strokeWidth="2" />}
        <circle cx={x(n - 1)} cy={y(pts[n - 1].total)} r="4" fill="var(--series-2)" stroke="var(--viz-surface)" strokeWidth="2" />
        {tip != null && <line x1={x(tip)} x2={x(tip)} y1={P.t} y2={P.t + ih} stroke="var(--viz-axis)" />}
      </svg>
      {tip != null && (
        <div className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-white/10 dark:bg-surface-card"
          style={{ left: Math.max(90, Math.min(w - 90, x(tip))), top: 24 }}>
          <p className="mb-1 font-medium" style={{ color: 'var(--viz-ink-2)' }}>{label(pts[tip].m)}</p>
          {pts[tip].actual != null && <p><b className="tabular-nums" style={{ color: 'var(--viz-ink)' }}>{money(pts[tip].actual, cur)}</b> <span style={{ color: 'var(--viz-ink-2)' }}>consumed</span></p>}
          <p><b className="tabular-nums" style={{ color: 'var(--viz-ink)' }}>{money(pts[tip].total, cur)}</b> <span style={{ color: 'var(--viz-ink-2)' }}>with plan</span></p>
          <p style={{ color: 'var(--viz-muted)' }}>{((pts[tip].total / value) * 100 || 0).toFixed(1)}% of the PO value</p>
        </div>
      )}
    </div>
  )
}

/**
 * Each line's consumption month by month: lines down the side, months across (as in the PO's month table).
 * Past months show what was consumed; months still to come show what is planned, in grey. Totals on both edges.
 */
function LineMonths({ c }) {
  const [show, setShow] = useState('both') // 'both' | 'consumed'
  const [hideEmpty, setHideEmpty] = useState(true)
  const lines = c.lines.filter((l) => l.months?.length)
  const amount = (m) => Number(m.consumed) + (show === 'both' ? Number(m.planned) : 0)
  // months where no line has anything are left out unless asked for (long POs stay readable)
  const cols = c.months.map((m, i) => ({ ...m, i })).filter((m) => !hideEmpty || lines.some((l) => amount(l.months[m.i]) !== 0))
  if (!lines.length) return null
  const lineTotal = (l) => cols.reduce((s, m) => s + amount(l.months[m.i]), 0)
  const monthTotal = (m) => lines.reduce((s, l) => s + amount(l.months[m.i]), 0)
  const cell = (v) => (v ? plainAmount(v) : '—')
  return (
    <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-sm font-semibold">Each line per month</p>
        <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800" role="group" aria-label="Amounts shown">
          {[['both', 'Consumed + planned'], ['consumed', 'Consumed only']].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setShow(k)} aria-pressed={show === k}
              className={`rounded-md px-2.5 py-1 font-semibold ${show === k ? 'bg-white shadow-sm dark:bg-slate-700' : 'text-slate-500'}`}>{l}</button>
          ))}
        </div>
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
          <input type="checkbox" className="h-3.5 w-3.5 accent-indigo-600" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} />
          Hide months with nothing
        </label>
        <span className="text-xs text-slate-500 sm:ml-auto">{c.currency} · grey = planned (still to come)</span>
      </div>
      <div className="max-h-[28rem] overflow-auto print:max-h-none print:overflow-visible">
        <table className="min-w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-10 bg-white dark:bg-surface-card"><tr>
            <th className="th sticky left-0 z-10 min-w-[12rem] bg-white dark:bg-surface-card">Line</th>
            {cols.map((m) => <th key={m.month} className={`th whitespace-nowrap text-right ${m.past ? '' : 'text-slate-400'}`}>{label(m.month)}</th>)}
            <th className="th whitespace-nowrap text-right">Total</th>
          </tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.lineNumber} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="sticky left-0 border-b border-slate-100 bg-white px-4 py-1.5 dark:border-slate-800 dark:bg-surface-card">
                  <b>{l.lineNumber}</b> <span className="text-xs text-slate-500 [overflow-wrap:anywhere]">{l.description}</span>
                </td>
                {cols.map((m) => {
                  const lm = l.months[m.i]
                  const v = amount(lm)
                  const planned = show === 'both' && Number(lm.planned) > 0 && Number(lm.consumed) === 0
                  return (
                    <td key={m.month} className={`whitespace-nowrap border-b border-slate-100 px-4 py-1.5 text-right tabular-nums dark:border-slate-800 ${planned ? 'text-slate-400' : ''}`}
                      title={`${label(m.month)} · line ${l.lineNumber}: consumed ${plainAmount(lm.consumed)}${Number(lm.planned) ? `, planned ${plainAmount(lm.planned)}` : ''}`}>
                      {cell(v)}
                    </td>
                  )
                })}
                <td className="whitespace-nowrap border-b border-slate-100 px-4 py-1.5 text-right font-semibold tabular-nums dark:border-slate-800">{plainAmount(lineTotal(l))}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="sticky bottom-0 bg-slate-100 font-semibold dark:bg-slate-900"><tr>
            <td className="sticky left-0 bg-slate-100 px-4 py-1.5 dark:bg-slate-900">All lines</td>
            {cols.map((m) => <td key={m.month} className="whitespace-nowrap px-4 py-1.5 text-right tabular-nums">{cell(monthTotal(m))}</td>)}
            <td className="whitespace-nowrap px-4 py-1.5 text-right tabular-nums">{plainAmount(lines.reduce((s, l) => s + lineTotal(l), 0))}</td>
          </tr></tfoot>
        </table>
      </div>
    </div>
  )
}

/** One entry per person: their rows on this PO (a rate change or a cost split makes several) put together, months merged. */
function groupPeople(rows) {
  const by = new Map()
  for (const p of rows) {
    const g = by.get(p.employeePk) || { ...p, lines: [], months: new Map(), consumed: 0, planned: 0, current: false }
    if (!g.lines.includes(p.lineNumber)) g.lines.push(p.lineNumber)
    g.from = !g.from || p.from < g.from ? p.from : g.from
    g.to = !g.to || (p.to && p.to > g.to) ? p.to : g.to
    g.current = g.current || p.current
    g.consumed += Number(p.consumed); g.planned += Number(p.planned)
    for (const m of p.months || []) {
      const x = g.months.get(m.month) || { month: m.month, daysConsumed: 0, daysPlanned: 0, daysInMonth: m.daysInMonth, rates: [], consumed: 0, planned: 0 }
      x.daysConsumed += m.daysConsumed; x.daysPlanned += m.daysPlanned
      x.consumed += Number(m.consumed); x.planned += Number(m.planned)
      for (const r of m.rates || []) if (!x.rates.some((y) => Number(y) === Number(r))) x.rates.push(r)
      g.months.set(m.month, x)
    }
    by.set(p.employeePk, g)
  }
  return [...by.values()].map((g) => {
    const months = [...g.months.values()].sort((a, b) => a.month.localeCompare(b.month))
    const used = months.filter((m) => m.daysConsumed > 0)
    return {
      ...g, months,
      // months consumed, counting part months by their days (e.g. 15 of 30 days = 0.5)
      monthsUsed: used.reduce((s, m) => s + Math.min(m.daysConsumed, m.daysInMonth) / m.daysInMonth, 0),
      full: used.filter((m) => m.daysConsumed >= m.daysInMonth).length,
      partial: used.filter((m) => m.daysConsumed < m.daysInMonth).length,
      monthsPlanned: months.reduce((s, m) => s + Math.min(m.daysPlanned, m.daysInMonth) / m.daysInMonth, 0),
    }
  })
}

const fmtMonths = (n) => (Math.round(n * 10) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 })
const rateText = (rates) => (rates.length ? rates.map((r) => plainAmount(r)).join(' → ') : '—')

/**
 * Who used the PO: every person (no inner scroll, so a print / PDF has all of them), how many months they consumed,
 * and, opened per person or for everyone, each month with its days on the PO, monthly rate and amount.
 */
function PeopleSection({ c }) {
  const people = useMemo(() => groupPeople(c.people), [c.people])
  const [open, setOpen] = useState([])           // employeePk of the people opened
  const [all, setAll] = useState(false)
  const isOpen = (p) => all || open.includes(p.employeePk)
  const toggle = (p) => setOpen((o) => (o.includes(p.employeePk) ? o.filter((x) => x !== p.employeePk) : [...o, p.employeePk]))
  return (
    <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-sm font-semibold">By person <span className="font-normal text-slate-500">({people.length})</span></p>
        {people.length > 0 && (
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 print:hidden dark:text-slate-300">
            <input type="checkbox" className="h-3.5 w-3.5 accent-indigo-600" checked={all} onChange={(e) => setAll(e.target.checked)} />
            Show months & rates for everyone
          </label>
        )}
        {people.length > 0 && <p className="text-xs text-slate-500 sm:ml-auto">Consumed {plainAmount(people.reduce((s, p) => s + p.consumed, 0))} · still planned {plainAmount(people.reduce((s, p) => s + p.planned, 0))} · {c.currency}</p>}
      </div>
      <table className="w-full table-fixed text-sm">
        <colgroup><col /><col className="w-20" /><col className="w-48" /><col className="w-28" /><col className="w-32" /><col className="w-32" /></colgroup>
        <thead><tr>
          <th className="th">Person</th><th className="th">Line</th><th className="th">On the PO</th>
          <th className="th text-right" title="Months they were billed on this PO up to today; part months count by their days">Months used</th>
          <th className="th text-right">Consumed</th><th className="th text-right">Still planned</th>
        </tr></thead>
        {people.map((p) => (
          <tbody key={p.employeePk} className="border-t border-slate-100 dark:border-slate-800">
            <tr className="cursor-pointer align-top hover:bg-slate-50 dark:hover:bg-slate-800/40" onClick={() => toggle(p)}
              aria-expanded={isOpen(p)} title="Show each month with its days and rate">
              <td className="px-4 py-2">
                <p className="flex items-center gap-1 font-semibold">
                  <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform print:hidden ${isOpen(p) ? 'rotate-90' : ''}`} />
                  <span className="truncate" title={p.name}>{p.name}</span>
                </p>
                <p className="pl-[18px] font-mono text-xs text-slate-500">{p.employeeId}</p>
              </td>
              <td className="px-4 py-2 tabular-nums [overflow-wrap:anywhere]">{p.lines.join(', ')}</td>
              <td className="px-4 py-2 text-xs text-slate-600 dark:text-slate-400">
                <span className="whitespace-nowrap">{fmtDate(p.from)}</span> → <span className="whitespace-nowrap">{p.current
                  ? <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">now</span>
                  : fmtDate(p.to)}</span>
              </td>
              <td className="px-4 py-2 text-right tabular-nums">
                <p className="font-semibold">{fmtMonths(p.monthsUsed)}</p>
                <p className="text-[11px] text-slate-500">{p.full} full{p.partial ? ` + ${p.partial} part` : ''}</p>
              </td>
              <td className="px-4 py-2 text-right tabular-nums">{plainAmount(p.consumed)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{p.planned ? plainAmount(p.planned) : '—'}</td>
            </tr>
            {isOpen(p) && (
              <tr>
                <td colSpan={6} className="bg-slate-50/70 px-4 pb-3 pt-1 dark:bg-slate-900/40">
                  <table className="w-full text-xs">
                    <thead><tr className="text-slate-500">
                      <th className="py-1 pr-3 text-left font-medium">Month</th>
                      <th className="py-1 pr-3 text-right font-medium">Days on the PO</th>
                      <th className="py-1 pr-3 text-right font-medium">Monthly rate</th>
                      <th className="py-1 pr-3 text-right font-medium">Consumed</th>
                      <th className="py-1 text-right font-medium">Planned</th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                      {p.months.map((m) => {
                        const future = m.daysConsumed === 0
                        const days = m.daysConsumed + m.daysPlanned
                        return (
                          <tr key={m.month} className={future ? 'text-slate-400' : ''}>
                            <td className="py-1 pr-3">{label(m.month)}{future && ' (plan)'}</td>
                            <td className="py-1 pr-3 text-right tabular-nums">{days === m.daysInMonth ? `full (${days})` : `${days} of ${m.daysInMonth}`}</td>
                            <td className="py-1 pr-3 text-right tabular-nums" title={m.rates.length > 1 ? 'The rate changed during this month' : undefined}>{rateText(m.rates)}</td>
                            <td className="py-1 pr-3 text-right tabular-nums">{m.consumed ? plainAmount(m.consumed) : '—'}</td>
                            <td className="py-1 text-right tabular-nums">{m.planned ? plainAmount(m.planned) : '—'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                    <tfoot><tr className="font-semibold">
                      <td className="py-1 pr-3">{fmtMonths(p.monthsUsed)} month{p.monthsUsed === 1 ? '' : 's'} used{p.monthsPlanned ? ` · ${fmtMonths(p.monthsPlanned)} planned` : ''}</td>
                      <td /><td />
                      <td className="py-1 pr-3 text-right tabular-nums">{plainAmount(p.consumed)}</td>
                      <td className="py-1 text-right tabular-nums">{p.planned ? plainAmount(p.planned) : '—'}</td>
                    </tr></tfoot>
                  </table>
                </td>
              </tr>
            )}
          </tbody>
        ))}
        {!people.length && <tbody><tr><td colSpan={6} className="px-4 py-4 text-center text-slate-500">Nobody has worked on this PO yet.</td></tr></tbody>}
      </table>
    </div>
  )
}
