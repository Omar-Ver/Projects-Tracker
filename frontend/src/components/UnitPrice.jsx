// A candidate's own unit price: by default their PO line's, or a special price agreed for them.
// Invoices, cost splits, PO usage and margins all follow the person's price.
import { useState } from 'react'
import { BadgeDollarSign, AlertTriangle } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useToast } from '../context'
import { fmtDate, money, plainAmount } from '../format'
import { Field, Modal } from './ui'

/** True when the person is billed a price of their own instead of their line's. */
export const isSpecialPrice = (price, linePrice) => price != null && linePrice != null && Number(price) !== Number(linePrice)

/** Small amber tag: "Special price" (hover: the PO line's price). */
export function SpecialPriceTag({ price, linePrice, currency, className = '' }) {
  if (!isSpecialPrice(price, linePrice)) return null
  return (
    <span title={`Special unit price for this person. PO line price: ${money(linePrice, currency)}`}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 ring-1 ring-inset ring-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 ${className}`}>
      <BadgeDollarSign className="h-3 w-3" />Special price
    </span>
  )
}

/** The profile's unit price: the price, whether it is special, and (for people who may) set or reset it. */
export function UnitPriceInfo({ emp, cur, onChanged }) {
  const { can } = useAuth()
  const [open, setOpen] = useState(false)
  const special = isSpecialPrice(cur.monthlyRate, cur.linePrice)
  const mayChange = cur.active ? can.po.prices : can.ratePast
  return (
    <div className="min-w-0">
      <p className="label">Unit price</p>
      <p className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-sm font-semibold">
        {/* the amount never breaks in the middle; "/ mo" and the tag move to the next line when there's no room */}
        <span className="whitespace-nowrap tabular-nums">{money(cur.monthlyRate, cur.currency)}</span>
        <span className="whitespace-nowrap text-xs font-normal text-slate-500">/ mo</span>
        <SpecialPriceTag price={cur.monthlyRate} linePrice={cur.linePrice} currency={cur.currency} />
      </p>
      <p className="text-[11px] text-slate-500">{special ? <>PO line price {money(cur.linePrice, cur.currency)}</> : 'PO line price'}</p>
      {mayChange && cur.poId && (
        <button type="button" className="mt-0.5 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setOpen(true)}>
          {special ? 'Change special price' : 'Set special unit price'}
        </button>
      )}
      {open && <UnitPriceModal emp={emp} cur={cur} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onChanged() }} />}
    </div>
  )
}

/**
 * Set (or reset) a candidate's own unit price on their current line, for the whole time on it or from a date.
 * Cost splits keep their percentages of the new price; issued invoices never change.
 */
export function UnitPriceModal({ emp, cur, onClose, onSaved }) {
  const toast = useToast()
  const special = isSpecialPrice(cur.monthlyRate, cur.linePrice)
  const [price, setPrice] = useState(String(special ? cur.monthlyRate : ''))
  const [mode, setMode] = useState('whole') // whole | from
  const [from, setFrom] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  const save = async (value) => {
    setSaving(true); setErrors({})
    try {
      await api.put(`/api/purchase-orders/${cur.poId}/assignments/${cur.id}/rate`,
        { monthlyRate: Number(value), effectiveFrom: mode === 'from' ? from : null })
      const back = Number(value) === Number(cur.linePrice)
      toast.success(back ? 'Back to the PO line price' : 'Special unit price set',
        `${emp.fullName}: ${plainAmount(cur.monthlyRate)} → ${plainAmount(Number(value))} ${cur.currency}/mo${mode === 'from' ? ` from ${fmtDate(from)}` : ''}`)
      // a higher price uses the line up faster: warn when it won't last to the PO end
      try {
        const dash = await api.get(`/api/dashboard?poNumber=${encodeURIComponent(cur.poNumber)}`)
        const line = dash.purchaseOrders?.flatMap((p) => p.lineItems).find((l) => l.lineItemId === cur.lineItemId)
        if (line && Number(line.metrics.remainingAfterPlan) < 0)
          toast.warning('PO line will run out', `${cur.poNumber} line ${cur.lineNumber} is short by ${money(-Number(line.metrics.remainingAfterPlan), cur.currency)} at the PO end with the people on it now.`)
      } catch { /* the warning is only a hint */ }
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not change the unit price', errorText(e)) } finally { setSaving(false) }
  }
  const ready = price !== '' && Number(price) >= 0 && Number(price) !== Number(cur.monthlyRate) && (mode === 'whole' || !!from)
  const diff = price !== '' && cur.linePrice != null ? Number(price) - Number(cur.linePrice) : 0

  return (
    <Modal open onClose={onClose} title={`Unit price · ${emp.fullName}`}
      footer={<>
        {special && <button className="btn-secondary mr-auto" disabled={saving || (mode === 'from' && !from)} onClick={() => save(cur.linePrice)}
          title="Bill the PO line's own price again">Use line price ({plainAmount(cur.linePrice)})</button>}
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!ready || saving} onClick={() => save(price)}>Save unit price</button>
      </>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">
          <b>{cur.poNumber}</b> line {cur.lineNumber} ({cur.lineDescription}). PO line price <b>{money(cur.linePrice, cur.currency)}</b>;
          {' '}{emp.fullName} is billed <b>{money(cur.monthlyRate, cur.currency)}</b> now.
        </p>
        <Field label={`Special unit price (${cur.currency} / month)`} required error={errors.monthlyRate}
          hint={diff ? `${diff > 0 ? '+' : ''}${plainAmount(diff)} vs the PO line price` : 'The price agreed for this person'}>
          <input type="number" min="0" step="0.01" autoFocus className="input sm:w-56" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <div className="space-y-2">
          <label className="flex items-start gap-2"><input type="radio" className="mt-0.5" checked={mode === 'whole'} onChange={() => setMode('whole')} />
            <span><b>For the whole time on this line</b> (since {fmtDate(cur.startDate)})</span></label>
          <label className="flex items-start gap-2"><input type="radio" className="mt-0.5" checked={mode === 'from'} onChange={() => setMode('from')} />
            <span><b>From a date</b>: the old price until the day before</span></label>
          {mode === 'from' && (
            <Field label="New price starts on" required error={errors.effectiveFrom}>
              <input type="date" className="input sm:w-56" min={cur.startDate} value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
          )}
        </div>
        <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
          <p>A PO line never bills more than its own price: the part above it is billed only once you split it onto another PO line (the profile reminds you). Net Monthly Pay always stays each line item's own price.
            PO usage, margins and exports follow it; the line budget and PO value stay as they are. Issued invoices never change.</p>
        </div>
        {diff > 0 && <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          A higher price uses up the PO line faster. You'll be warned if it no longer lasts to the PO end.</p>}
      </div>
    </Modal>
  )
}
