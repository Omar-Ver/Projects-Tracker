// Candidate profile: bill the person's unit price across several POs / line items for one month or a period.
import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Ban, CalendarX, Plus, Split, Trash2 } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money } from '../format'
import { Field, Modal, Spinner } from './ui'

const monthText = (ym) => ym ? new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : ''
const months = (s) => s.fromMonth === s.toMonth ? monthText(s.fromMonth) : `${monthText(s.fromMonth)} – ${monthText(s.toMonth)}`
const ymOf = (iso) => iso ? iso.slice(0, 7) : ''
const addMonths = (ym, n) => { const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }
const round2 = (v) => Math.round(v * 100) / 100
const pctOf = (amount, total) => total > 0 ? round2((amount / total) * 100) : 0

/**
 * Months (from this month to the end of their time on the line) where the part of a special unit price above the PO
 * line price is not billed on another line: "open" = no split at all, "short" = a split that leaves the own line with
 * more than the line price. Each as runs of consecutive months { from, to }. Null when nothing needs aligning.
 */
function alignment(rows, cur, extra, onLine, now) {
  if (!rows || !cur || extra <= 0 || !onLine?.from) return null
  const line = Number(cur.linePrice)
  const open = [], short = []
  const add = (list, m) => { const last = list[list.length - 1]; if (last && addMonths(last.to, 1) === m) last.to = m; else list.push({ from: m, to: m }) }
  let m = onLine.from > now ? onLine.from : now
  const end = onLine.to && onLine.to >= m ? onLine.to : m
  for (let i = 0; i < 60 && m <= end; i++, m = addMonths(m, 1)) {
    const s = rows.find((x) => x.status === 'ACTIVE' && x.fromMonth <= m && x.toMonth >= m)
    if (!s) add(open, m)
    else if (Number(s.shares.find((sh) => sh.ownLine)?.amount ?? 0) > line + 0.01) add(short, m)
  }
  return { open, short }
}
const runText = (r) => months({ fromMonth: r.from, toMonth: r.to })

function state(s, today) {
  if (s.status === 'CANCELLED') return ['Cancelled', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300']
  const now = ymOf(today)
  if (s.toMonth < now) return ['Ended', 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300']
  if (s.fromMonth > now) return ['Upcoming', 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300']
  return ['In force', 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300']
}

/** The profile card: every cost split, with "Split cost" for people allowed to (and on a PO line now). */
export function CostSplitSection({ emp }) {
  const { can } = useAuth()
  const { version, refresh, date: sys } = useSystem()
  const date = sys?.systemDate || new Date().toISOString().slice(0, 10)
  const [rows, setRows] = useState(null)
  const [adding, setAdding] = useState(false)
  const [ending, setEnding] = useState(null)
  const [cancelling, setCancelling] = useState(null)

  useEffect(() => { api.get(`/api/employees/${emp.id}/cost-splits`).then(setRows).catch(() => setRows([])) }, [emp.id, version])

  // a special unit price above the PO line price: the part above it has to be billed on another PO line
  const cur = emp.currentAssignment
  const extra = cur && cur.linePrice != null ? round2(Number(cur.monthlyRate) - Number(cur.linePrice)) : 0
  const [onLine, setOnLine] = useState(null) // the months they are on the line: { from, to }
  useEffect(() => {
    if (extra <= 0) { setOnLine(null); return }
    api.get(`/api/employees/${emp.id}/cost-splits/options`).then((o) => {
      const own = o.lines.find((l) => l.ownLine)
      setOnLine({ from: ymOf(o.from), to: ymOf(o.to || own?.poEnd) })
    }).catch(() => setOnLine(null))
  }, [emp.id, version, extra])
  const align = useMemo(() => alignment(rows, cur, extra, onLine, ymOf(date)), [rows, cur, extra, onLine, date])
  const [alignOpen, setAlignOpen] = useState(false)
  const [preset, setPreset] = useState(null)
  // ask once per visit (and again when the price changes)
  const askKey = `align-${emp.id}-${cur?.id}-${cur?.monthlyRate}`
  useEffect(() => {
    if (align?.open.length || align?.short.length) { if (!sessionStorage.getItem(askKey)) setAlignOpen(true) }
    else setAlignOpen(false)
  }, [align, askKey])
  const later = () => { sessionStorage.setItem(askKey, '1'); setAlignOpen(false) }
  const startAlign = () => {
    const run = align.open[0]
    setPreset({ from: run.from, to: run.to, amount: extra,
      note: `Special unit price ${round2(Number(cur.monthlyRate))}: ${extra} above the PO line price (${round2(Number(cur.linePrice))})` })
    sessionStorage.setItem(askKey, '1'); setAlignOpen(false); setAdding(true)
  }

  const canSplit = can.costSplit && !!emp.currentAssignment
  const needsAlign = !!(align?.open.length || align?.short.length)
  if (!can.costSplit && rows && rows.length === 0 && !needsAlign) return null
  const done = () => { setAdding(false); setPreset(null); setEnding(null); setCancelling(null); refresh() }

  return (
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 font-semibold"><Split className="h-4 w-4 text-violet-500" />Cost split across POs</h2>
        {canSplit && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => { setPreset(null); setAdding(true) }} title="Bill this person's unit price across several PO lines"><Plus className="h-3.5 w-3.5" />Split cost</button>}
      </div>
      {needsAlign && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300/70 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <p className="min-w-0 flex-1">
            <b>{money(extra, cur.currency)} / mo</b> above the PO line price is not aligned on another PO line
            {' '}for {[...align.open, ...align.short].map(runText).join(', ')}.
          </p>
          <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setAlignOpen(true)}>Review</button>
        </div>
      )}
      {!rows ? <div className="flex justify-center p-4"><Spinner /></div> : rows.length === 0 ? (
        <p className="text-sm text-slate-500">
          Not split. {canSplit ? 'Use “Split cost” to bill part of the unit price on other POs or line items for a month or a period; the total stays the unit price.' : ''}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((s) => {
            const [label, tone] = state(s, date)
            const editable = can.costSplit && s.status === 'ACTIVE' && s.toMonth >= ymOf(date)
            return (
              <li key={s.id} className="py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <b>{months(s)}</b>
                  <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${tone}`}>{label}</span>
                  {s.invoicedMonths.length > 0 && <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                    title={s.invoicedMonths.map(monthText).join(', ')}>Invoiced: {s.invoicedMonths.map(monthText).join(', ')}</span>}
                  <span className="flex-1" />
                  {editable && s.fromMonth !== s.toMonth && (
                    <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setEnding(s)} title="End this split after an earlier month"><CalendarX className="h-3.5 w-3.5" />End early</button>
                  )}
                  {editable && s.invoicedMonths.length === 0 && (
                    <button className="btn-ghost px-2 py-1 text-xs text-rose-600 dark:text-rose-400" onClick={() => setCancelling(s)} title="Cancel this split (nothing is invoiced with it yet)"><Ban className="h-3.5 w-3.5" />Cancel</button>
                  )}
                </div>
                <ul className="mt-1.5 space-y-0.5">
                  {s.shares.map((sh) => (
                    <li key={sh.lineItemId} className="flex flex-wrap gap-x-2 text-slate-600 dark:text-slate-300">
                      <span className="font-medium">{sh.poNumber} · line {sh.lineNumber}</span>
                      <span className="text-slate-500">{sh.description}{sh.ownLine ? ' (own line)' : sh.projectName ? ` · ${sh.projectName}` : ''}</span>
                      <span className="ml-auto tabular-nums"><b>{money(sh.amount, s.currency)}</b> <span className="text-slate-500">({sh.percent}%)</span></span>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-slate-500">
                  Total {money(s.unitPrice, s.currency)} / mo = the unit price
                  {Number(s.unitPrice) !== Number(s.unitPriceWhenSet) && ` (was ${money(s.unitPriceWhenSet, s.currency)} when set; the shares follow the new price)`}
                  {s.note ? ` · ${s.note}` : ''}
                </p>
                <p className="text-xs text-slate-400">
                  Added {fmtDate(s.createdAt?.slice(0, 10))}{s.createdBy ? ` by ${s.createdBy}` : ''}
                  {s.status === 'CANCELLED' && ` · cancelled ${fmtDate(s.cancelledAt?.slice(0, 10))}${s.cancelledBy ? ` by ${s.cancelledBy}` : ''}: ${s.cancelReason}`}
                </p>
              </li>
            )
          })}
        </ul>
      )}
      {alignOpen && align && (
        <Modal open onClose={later} title="Align the remaining amount on another PO line"
          footer={<>
            <button className="btn-secondary" onClick={later}>Later</button>
            {canSplit && align.open.length > 0 && <button className="btn-primary" onClick={startAlign}><Split className="h-4 w-4" />Split the remaining amount</button>}
          </>}>
          <div className="space-y-3 text-sm">
            <p>
              {emp.fullName} has a <b>special unit price of {money(cur.monthlyRate, cur.currency)}</b> / month, which is
              {' '}<b>{money(extra, cur.currency)}</b> above the price of <b>{cur.poNumber}</b> line {cur.lineNumber} ({money(cur.linePrice, cur.currency)}).
              {' '}The remaining <b>{money(extra, cur.currency)}</b> / month needs to be aligned on a different PO line.
            </p>
            {align.open.length > 0 && (
              <p className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                <b>Not aligned:</b> {align.open.map(runText).join(', ')}.
                {canSplit && align.open.length > 0 && <> “Split the remaining amount” opens the split for {runText(align.open[0])} with {money(extra, cur.currency)} ready for the other line; pick the PO line.</>}
              </p>
            )}
            {align.short.length > 0 && (
              <p className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                <b>Split, but not enough moved:</b> {align.short.map(runText).join(', ')}: the own line still carries more than {money(cur.linePrice, cur.currency)}.
                {' '}End or cancel that split below and split again.
              </p>
            )}
            {!canSplit && <p className="text-xs text-slate-500">Someone with the “Split cost across PO lines” permission can align it.</p>}
            <p className="text-xs text-slate-500">Until it is split, this line bills only its own price and the rest is left out of the monthly invoice.</p>
          </div>
        </Modal>
      )}
      {adding && <CostSplitModal emp={emp} preset={preset} onClose={() => { setAdding(false); setPreset(null) }} onDone={done} />}
      {ending && <EndSplitModal emp={emp} split={ending} onClose={() => setEnding(null)} onDone={done} />}
      {cancelling && <CancelSplitModal emp={emp} split={cancelling} onClose={() => setCancelling(null)} onDone={done} />}
    </section>
  )
}

/** New split: one month or a period; other lines get an amount (or %), the person's own line keeps the rest. */
function CostSplitModal({ emp, preset, onClose, onDone }) {
  const toast = useToast()
  const { date: sys } = useSystem()
  const date = sys?.systemDate || new Date().toISOString().slice(0, 10)
  const [opt, setOpt] = useState(null)
  // preset: opened from "Align the remaining amount" (months and the amount above the PO line price filled in)
  const [period, setPeriod] = useState(!!preset && preset.from !== preset.to)
  const [from, setFrom] = useState(preset?.from || ymOf(date))
  const [to, setTo] = useState(preset?.to || ymOf(date))
  const [shares, setShares] = useState([{ lineItemId: '', amount: preset ? String(preset.amount) : '' }])
  const [note, setNote] = useState(preset?.note || '')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.get(`/api/employees/${emp.id}/cost-splits/options`).then((o) => {
      setOpt(o)
      // start at the later of this month and their first month on the line
      const first = ymOf(o.from)
      if (!preset && first > ymOf(date)) { setFrom(first); setTo(first) }
    }).catch((e) => { toast.error('Could not load PO lines', errorText(e)); onClose() })
  }, [emp.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const price = opt ? Number(opt.unitPrice) : 0
  const others = shares.map((s) => Number(s.amount) || 0)
  const keep = round2(price - others.reduce((a, b) => a + b, 0))
  const lines = opt ? opt.lines.filter((l) => !l.ownLine) : []
  const byPo = useMemo(() => {
    const m = new Map()
    for (const l of lines) { if (!m.has(l.poNumber)) m.set(l.poNumber, []); m.get(l.poNumber).push(l) }
    return [...m.entries()]
  }, [opt]) // eslint-disable-line react-hooks/exhaustive-deps
  const lastMonth = period ? to : from
  const chosen = shares.filter((s) => s.lineItemId && Number(s.amount) > 0)
  const valid = opt && chosen.length > 0 && chosen.length === shares.length && keep >= 0 && from && lastMonth >= from

  const setShare = (i, patch) => setShares((list) => list.map((s, j) => j === i ? { ...s, ...patch } : s))
  const lineInfo = (id) => lines.find((l) => String(l.lineItemId) === String(id))
  const poCovers = (l) => l && l.poStart <= `${from}-31` && l.poEnd >= `${lastMonth}-01`

  const save = async () => {
    setBusy(true); setErrors({})
    const body = {
      fromMonth: from, toMonth: lastMonth, note: note.trim() || null,
      shares: [
        ...(keep > 0 ? [{ lineItemId: opt.ownLineItemId, amount: keep }] : []),
        ...chosen.map((s) => ({ lineItemId: Number(s.lineItemId), amount: round2(Number(s.amount)) })),
      ],
    }
    try {
      await api.post(`/api/employees/${emp.id}/cost-splits`, body)
      toast.success('Cost split saved', `${emp.fullName}: ${months({ fromMonth: from, toMonth: lastMonth })}`)
      onDone()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save the split', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open onClose={onClose} title={`Split cost · ${emp.fullName}`} width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!valid || busy} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : <Split className="h-4 w-4" />}Save split</button></>}>
      {!opt ? <div className="flex justify-center p-6"><Spinner /></div> : (
        <div className="space-y-5 text-sm">
          <p className="text-slate-600 dark:text-slate-400">
            Unit price <b>{money(opt.unitPrice, opt.currency)}</b> / month on <b>{opt.ownPoNumber} line {opt.ownLineNumber}</b> ({opt.ownDescription}).
            Give other PO lines their part; the own line keeps the rest, so the total stays the unit price. Invoices and PO line usage follow for the months you choose.
          </p>

          <div>
            <p className="label">How long</p>
            <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {[[false, 'One month only'], [true, 'For a period']].map(([v, l]) => (
                <button key={l} type="button" onClick={() => { setPeriod(v); if (v && to <= from) setTo(addMonths(from, 2)) }}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${period === v ? 'bg-white text-indigo-700 shadow-sm dark:bg-slate-900 dark:text-indigo-300' : 'text-slate-600 dark:text-slate-400'}`}>{l}</button>
              ))}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label={period ? 'First month' : 'Month'} required error={errors.fromMonth}>
                <input type="month" className="input" value={from} min={ymOf(opt.from)} max={opt.to ? ymOf(opt.to) : undefined}
                  onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value) }} />
              </Field>
              {period && (
                <Field label="Last month" required error={errors.toMonth} hint="The split ends after this month">
                  <input type="month" className="input" value={to} min={from} max={opt.to ? ymOf(opt.to) : undefined} onChange={(e) => setTo(e.target.value)} />
                </Field>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">On their line from {fmtDate(opt.from)}{opt.to ? ` to ${fmtDate(opt.to)}` : ''}.</p>
          </div>

          <div>
            <p className="label">Other PO lines that carry part of the cost</p>
            <div className="space-y-2">
              {shares.map((s, i) => {
                const l = lineInfo(s.lineItemId)
                const taken = new Set(shares.filter((_, j) => j !== i).map((x) => String(x.lineItemId)))
                return (
                  <div key={i} className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-700">
                    <div className="flex flex-wrap items-center gap-2">
                      <select className="input min-w-0 flex-1 basis-60" value={s.lineItemId} onChange={(e) => setShare(i, { lineItemId: e.target.value })}>
                        <option value="">Choose a PO line…</option>
                        {byPo.map(([po, ls]) => (
                          <optgroup key={po} label={`${po} · ${ls[0].projectName}`}>
                            {ls.map((x) => <option key={x.lineItemId} value={x.lineItemId} disabled={taken.has(String(x.lineItemId))}>
                              Line {x.lineNumber} · {x.description} ({money(x.monthlyRate, opt.currency)})</option>)}
                          </optgroup>
                        ))}
                      </select>
                      <div className="flex items-center gap-1.5">
                        <input type="number" min="0" step="0.01" className="input w-32 text-right tabular-nums" placeholder="Amount" value={s.amount}
                          onChange={(e) => setShare(i, { amount: e.target.value })} aria-label="Amount" />
                        <input type="number" min="0" max="100" step="0.01" className="input w-20 text-right tabular-nums" placeholder="%"
                          value={s.amount === '' ? '' : pctOf(Number(s.amount) || 0, price)} aria-label="Percent of the unit price"
                          onChange={(e) => setShare(i, { amount: e.target.value === '' ? '' : String(round2(price * Number(e.target.value) / 100)) })} />
                        <span className="text-xs text-slate-500">%</span>
                        {shares.length > 1 && <button type="button" className="btn-ghost p-1.5 text-rose-600" onClick={() => setShares((list) => list.filter((_, j) => j !== i))} aria-label="Remove this line"><Trash2 className="h-4 w-4" /></button>}
                      </div>
                    </div>
                    {l && !poCovers(l) && <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">{l.poNumber} runs {fmtDate(l.poStart)} to {fmtDate(l.poEnd)}: it must cover the months chosen.</p>}
                  </div>
                )
              })}
            </div>
            {shares.length < lines.length && (
              <button type="button" className="mt-2 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setShares((l) => [...l, { lineItemId: '', amount: '' }])}>
                + Add another PO line</button>
            )}
            {lines.length === 0 && <p className="mt-1 text-xs text-amber-600">No other open PO in {opt.currency}.</p>}
          </div>

          <div className={`rounded-xl p-3 ${keep < 0 ? 'bg-rose-50 dark:bg-rose-500/10' : 'bg-slate-50 dark:bg-slate-800/60'}`}>
            <div className="flex justify-between"><span>{opt.ownPoNumber} line {opt.ownLineNumber} (own line) keeps</span>
              <b className="tabular-nums">{money(keep, opt.currency)} ({pctOf(keep, price)}%)</b></div>
            <div className="flex justify-between text-slate-500"><span>Other lines</span><span className="tabular-nums">{money(round2(price - keep), opt.currency)}</span></div>
            <div className="mt-1 flex justify-between border-t border-slate-200 pt-1 font-semibold dark:border-slate-700"><span>Total per month</span><span className="tabular-nums">{money(price, opt.currency)}</span></div>
            {keep < 0 && <p className="mt-1 text-xs font-medium text-rose-600">The other lines add up to more than the unit price.</p>}
            {errors.shares && <p className="mt-1 text-xs font-medium text-rose-600">{errors.shares}</p>}
          </div>

          <Field label="Note" hint="Why it's split, the client's approval, etc. Kept in the history.">
            <textarea className="input min-h-[64px]" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      )}
    </Modal>
  )
}

function EndSplitModal({ emp, split, onClose, onDone }) {
  const toast = useToast()
  const [last, setLast] = useState(addMonths(split.toMonth, -1))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true); setError('')
    try {
      await api.put(`/api/employees/${emp.id}/cost-splits/${split.id}/stop`, { lastMonth: last })
      toast.success('Cost split shortened', `Now ${monthText(split.fromMonth)} – ${monthText(last)}`)
      onDone()
    } catch (e) { setError(e.fieldErrors?.lastMonth || ''); toast.error('Could not change it', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="End the cost split early"
      footer={<><button className="btn-secondary" onClick={onClose}>Keep as is</button>
        <button className="btn-primary" disabled={busy || !last} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : <CalendarX className="h-4 w-4" />}End after this month</button></>}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-600 dark:text-slate-400">Split for <b>{months(split)}</b>. From the month after the one you choose, the full unit price is billed on {split.ownPoNumber} line {split.ownLineNumber} again.</p>
        <Field label="Last month of the split" required error={error}>
          <input type="month" className="input" value={last} min={split.fromMonth} max={addMonths(split.toMonth, -1)} onChange={(e) => setLast(e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

function CancelSplitModal({ emp, split, onClose, onDone }) {
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      await api.post(`/api/employees/${emp.id}/cost-splits/${split.id}/cancel`, { reason: reason.trim() })
      toast.success('Cost split cancelled', months(split))
      onDone()
    } catch (e) { toast.error('Could not cancel', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title="Cancel the cost split"
      footer={<><button className="btn-secondary" onClick={onClose}>Keep it</button>
        <button className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50" disabled={busy || !reason.trim()} onClick={save}>
          {busy ? <Spinner className="h-4 w-4" /> : <Ban className="h-4 w-4" />}Cancel split</button></>}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-600 dark:text-slate-400">The split for <b>{months(split)}</b> is cancelled and the full unit price is billed on {split.ownPoNumber} line {split.ownLineNumber}. It stays in the history.</p>
        <Field label="Reason" required>
          <textarea className="input min-h-[72px]" maxLength={500} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is it no longer needed?" />
        </Field>
      </div>
    </Modal>
  )
}
