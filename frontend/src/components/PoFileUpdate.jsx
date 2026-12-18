// Updating a PO that already exists from a PO file: shows what would change (header, changed lines, new lines,
// lines the file doesn't mention) and only saves when the user confirms. Lines are matched by line number.
import { useMemo, useState } from 'react'
import { ArrowRight, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { api, errorText } from '../api'
import { useToast } from '../context'
import { fmtDate, fmtHc, lineBudgetOf, money, plainAmount } from '../format'
import { Modal } from './ui'

const monthsBetween = (start, end) => {
  if (!start || !end) return 1
  const [sy, sm] = start.split('-').map(Number)
  const [ey, em] = end.split('-').map(Number)
  return Math.max(1, (ey - sy) * 12 + (em - sm) + 1)
}
const same = (a, b) => Number(a) === Number(b)
const key = (n) => String(n || '').trim().toUpperCase()

export default function PoFileUpdate({ po, parsed, qtyIsHeadcount, onBack, onClose, onDone }) {
  const toast = useToast()
  const [useHeader, setUseHeader] = useState(true)
  const [updateDescriptions, setUpdateDescriptions] = useState(false)
  const [applyRateToCurrent, setApplyRateToCurrent] = useState(false)
  const [excluded, setExcluded] = useState(() => new Set())
  const [saving, setSaving] = useState(false)

  const start = (useHeader && parsed.startDate) || po.startDate
  const end = (useHeader && parsed.endDate) || po.endDate
  const months = monthsBetween(start, end)

  const header = useMemo(() => {
    const rows = []
    if ((parsed.startDate && parsed.startDate !== po.startDate) || (parsed.endDate && parsed.endDate !== po.endDate))
      rows.push(['PO period', `${fmtDate(po.startDate)} → ${fmtDate(po.endDate)}`, `${fmtDate(parsed.startDate || po.startDate)} → ${fmtDate(parsed.endDate || po.endDate)}`])
    if (parsed.currency && parsed.currency !== po.currency) rows.push(['Currency', po.currency, parsed.currency])
    if (parsed.spocName && parsed.spocName.trim().toLowerCase() !== (po.spocName || '').toLowerCase()) rows.push(['SPOC', po.spocName || 'none', parsed.spocName])
    if (parsed.spocEmail && parsed.spocEmail.toLowerCase() !== (po.spocEmail || '').toLowerCase()) rows.push(['SPOC email', po.spocEmail || 'none', parsed.spocEmail])
    return rows
  }, [po, parsed])

  const rows = useMemo(() => parsed.lines.map((l) => {
    const hc = l.headcount != null ? Number(l.headcount)
      : l.qty != null ? (qtyIsHeadcount ? Number(l.qty) : Number((Number(l.qty) / months).toFixed(6))) : null
    const cur = po.lineItems.find((x) => key(x.lineNumber) === key(l.lineNumber))
    const rate = l.unitPrice != null ? Number(l.unitPrice) : null
    const desc = (l.description || l.partNumber || '').trim()
    if (!cur) {
      const ok = desc && rate != null && hc != null && hc > 0
      return { no: l.lineNumber, kind: 'new', desc, rate, hc, budget: ok ? lineBudgetOf(rate, hc, months) : 0, ok }
    }
    const newRate = rate ?? Number(cur.monthlyRate)
    const newHc = hc ?? Number(cur.headcount)
    const newDesc = updateDescriptions && desc ? desc : cur.description
    const changes = []
    if (!same(newRate, cur.monthlyRate)) changes.push(['Rate', plainAmount(cur.monthlyRate), plainAmount(newRate)])
    if (!same(newHc, cur.headcount)) changes.push(['Headcount', fmtHc(cur.headcount), fmtHc(newHc)])
    if (newDesc !== cur.description) changes.push(['Description', cur.description, newDesc])
    const budget = lineBudgetOf(newRate, newHc, months)
    return { no: cur.lineNumber, kind: changes.length ? 'changed' : 'same', desc: newDesc, rate: newRate, hc: newHc, changes,
      oldBudget: Number(cur.allocatedAmount), budget, ok: true, rateChanged: !same(newRate, cur.monthlyRate) }
  }), [parsed, po, months, qtyIsHeadcount, updateDescriptions])

  const missing = po.lineItems.filter((x) => !parsed.lines.some((l) => key(l.lineNumber) === key(x.lineNumber)))
  const actionable = rows.filter((r) => r.kind !== 'same')
  const chosen = actionable.filter((r) => !excluded.has(r.no))
  const blocked = chosen.filter((r) => !r.ok)
  const headerChanges = useHeader ? header.length : 0
  const newTotal = po.lineItems.reduce((s, x) => {
    const r = chosen.find((c) => key(c.no) === key(x.lineNumber))
    return s + (r ? r.budget : lineBudgetOf(x.monthlyRate, x.headcount, months))
  }, 0) + chosen.filter((r) => r.kind === 'new').reduce((s, r) => s + r.budget, 0)
  const anyRateChange = chosen.some((r) => r.rateChanged)
  const nothing = chosen.length === 0 && headerChanges === 0

  const toggle = (no) => setExcluded((s) => { const n = new Set(s); n.has(no) ? n.delete(no) : n.add(no); return n })

  const apply = async () => {
    setSaving(true)
    try {
      await api.put(`/api/purchase-orders/${po.id}/from-file`, {
        startDate: useHeader ? parsed.startDate : null, endDate: useHeader ? parsed.endDate : null,
        currency: useHeader ? parsed.currency : null, spocName: useHeader ? parsed.spocName : null, spocEmail: useHeader ? parsed.spocEmail : null,
        lines: chosen.map((r) => ({ lineNumber: r.no, description: r.desc || null, monthlyRate: r.rate, headcount: r.hc })),
        applyRateToCurrent,
      })
      toast.success('PO updated from the file', `${po.poNumber}: ${chosen.filter((r) => r.kind === 'changed').length} line(s) updated, ${chosen.filter((r) => r.kind === 'new').length} added`)
      onDone()
    } catch (e) { toast.error('Could not update the PO', errorText(e)) } finally { setSaving(false) }
  }

  return (
    <Modal open onClose={onClose} width="max-w-5xl" title={`Update ${po.poNumber} from the file`}
      footer={<>
        <span className="mr-auto self-center text-sm text-slate-500">
          PO value: <b className="text-slate-900 dark:text-slate-100">{money(po.totalValue, po.currency)}</b>
          {!nothing && <> <ArrowRight className="inline h-3.5 w-3.5" /> <b className="text-slate-900 dark:text-slate-100">{money(newTotal, (useHeader && parsed.currency) || po.currency)}</b></>}
        </span>
        <button className="btn-secondary" onClick={onBack}>Back</button>
        <button className="btn-primary" disabled={saving || nothing || blocked.length > 0} onClick={apply}>{saving ? 'Updating…' : 'Update PO'}</button>
      </>}>
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-xl bg-indigo-50 p-3 text-sm text-indigo-900 dark:bg-indigo-500/10 dark:text-indigo-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p><b>{po.poNumber}</b> already exists ({po.projectName}). Below is what the file would change. Nothing is saved until you press <b>Update PO</b>.
            Lines are matched by line number; people already on a line stay on it.</p>
        </div>

        {nothing && (
          <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4" />The PO already matches the file: nothing to update.
          </p>
        )}

        {header.length > 0 && (
          <section className="rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
              <p className="text-sm font-semibold">PO details</p>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={useHeader} onChange={(e) => setUseHeader(e.target.checked)} />Use the file's details</label>
            </div>
            <table className="min-w-full text-sm">
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {header.map(([k, a, b]) => (
                  <tr key={k} className={useHeader ? '' : 'opacity-50'}>
                    <td className="w-40 px-4 py-2 text-slate-500">{k}</td>
                    <td className="px-4 py-2">{a}</td>
                    <td className="w-8 px-1 py-2 text-slate-400"><ArrowRight className="h-4 w-4" /></td>
                    <td className="px-4 py-2 font-semibold">{b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {useHeader && header.some(([k]) => k === 'PO period') && <p className="px-4 pb-2.5 text-xs text-slate-500">A new period recalculates every line's budget for {months} month{months === 1 ? '' : 's'}.</p>}
          </section>
        )}

        <section className="rounded-xl border border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
            <p className="mr-auto text-sm font-semibold">Lines <span className="font-normal text-slate-500">
              · {rows.filter((r) => r.kind === 'changed').length} changed · {rows.filter((r) => r.kind === 'new').length} new · {rows.filter((r) => r.kind === 'same').length} unchanged</span></p>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={updateDescriptions} onChange={(e) => setUpdateDescriptions(e.target.checked)} />Also update descriptions of existing lines</label>
            {anyRateChange && <label className="flex items-center gap-2 text-xs" title="Otherwise the people already on the line keep their current rate">
              <input type="checkbox" checked={applyRateToCurrent} onChange={(e) => setApplyRateToCurrent(e.target.checked)} />Apply new rates to current people</label>}
          </div>
          <div className="max-h-[22rem] overflow-auto">
            <table className="min-w-full text-sm">
              <thead className="sticky top-0 bg-white dark:bg-surface-card"><tr>
                <th className="th w-10"></th><th className="th">Line</th><th className="th">What changes</th><th className="th text-right">Budget</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r) => (
                  <tr key={r.no} className={r.kind === 'same' || excluded.has(r.no) ? 'text-slate-400' : ''}>
                    <td className="px-4 py-2 align-top">
                      {r.kind !== 'same' && <input type="checkbox" aria-label={`Include line ${r.no}`} checked={!excluded.has(r.no)} onChange={() => toggle(r.no)} />}
                    </td>
                    <td className="px-4 py-2 align-top">
                      <p className="font-semibold">{r.no} <Tag kind={r.kind} /></p>
                      <p className="max-w-[16rem] truncate text-xs text-slate-500" title={r.desc}>{r.desc || '—'}</p>
                    </td>
                    <td className="px-4 py-2 align-top text-xs">
                      {r.kind === 'new' && (r.ok
                        ? <span>Added: rate {plainAmount(r.rate)} · headcount {fmtHc(r.hc)}</span>
                        : <span className="text-rose-600">Missing {[!r.desc && 'description', r.rate == null && 'rate', (r.hc == null || r.hc <= 0) && 'headcount'].filter(Boolean).join(', ')}: untick it or fix the file.</span>)}
                      {r.kind === 'same' && 'No change'}
                      {r.kind === 'changed' && r.changes.map(([k, a, b]) => (
                        <p key={k}><span className="text-slate-500">{k}:</span> {a} <ArrowRight className="inline h-3 w-3 text-slate-400" /> <b>{b}</b></p>
                      ))}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right align-top tabular-nums">
                      {r.kind === 'changed' && !same(r.oldBudget, r.budget) ? <><span className="text-slate-400 line-through">{plainAmount(r.oldBudget)}</span> {plainAmount(r.budget)}</> : plainAmount(r.budget)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {missing.length > 0 && (
          <p className="text-xs text-slate-500">
            Not in the file, kept as they are: {missing.map((x) => `line ${x.lineNumber}`).join(', ')}.
          </p>
        )}
        {parsed.warnings?.length > 0 && (
          <div className="space-y-0.5 text-xs text-amber-700 dark:text-amber-300">{parsed.warnings.map((w, i) => <p key={i}>⚠ {w}</p>)}</div>
        )}
      </div>
    </Modal>
  )
}

function Tag({ kind }) {
  const t = { new: ['New', 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300'], changed: ['Changed', 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200'],
    same: ['Same', 'bg-slate-100 text-slate-500 dark:bg-slate-800'] }[kind]
  return <span className={`ml-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${t[1]}`}>{t[0]}</span>
}
