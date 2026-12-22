// People working before their PO arrived: their temporary unit price, and what each month is worth until the PO is
// there. For information only: none of it is on an invoice. Used by Monthly Invoices and the profile.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, FileWarning, Link2, Pencil, Plus, Sheet } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money, monthName, plainAmount, posId } from '../format'
import { Field, Modal, usePref } from './ui'
import { AssignPoModal } from './Positions'
import { UndoPoEnd } from './PoEnded'

/** person: { vacancyId, name, price, currency, since, until }. until: the last day before their PO started. */
export function TemporaryPriceModal({ person, onClose }) {
  const toast = useToast()
  const { refresh } = useSystem()
  const [price, setPrice] = useState(person.price == null ? '' : String(person.price))
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const save = async (value) => {
    setSaving(true); setError(null)
    try {
      await api.put(`/api/vacancies/${person.vacancyId}/temporary-price`, { monthlyRate: value })
      toast.success(value == null ? 'Temporary price cleared' : 'Temporary price saved', value == null ? person.name : `${person.name}: ${money(value, person.currency)} / month ${person.until ? 'for the days before the PO' : 'until the PO arrives'}`)
      onClose(); refresh()
    } catch (e) { setError(e.fieldErrors?.monthlyRate || null); toast.error('Could not save the price', errorText(e)) } finally { setSaving(false) }
  }
  const ready = price !== '' && Number(price) > 0 && Number(price) !== Number(person.price)
  return (
    <Modal open onClose={onClose} title={`Temporary unit price · ${person.name}`}
      footer={<>
        {person.price != null && <button className="btn-ghost mr-auto text-rose-600 dark:text-rose-400" disabled={saving} onClick={() => save(null)}>Clear price</button>}
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!ready || saving} onClick={() => save(Number(price))}>{saving ? 'Saving…' : 'Save price'}</button>
      </>}>
      <form className="space-y-4 text-sm" onSubmit={(e) => { e.preventDefault(); if (ready && !saving) save(Number(price)) }}>
        <Field label={`Price per month (${person.currency})`} required error={error}>
          <input type="number" min="0" step="0.01" autoFocus className="input sm:w-56" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <p className="text-slate-600 dark:text-slate-400">
          {person.until
            ? <>Used only for <b>{fmtDate(person.since)} – {fmtDate(person.until)}</b>, the days before their PO started. The price on the PO doesn't change.</>
            : <>Used for every month since <b>{fmtDate(person.since)}</b>, only to show what it is worth. Nothing is invoiced without a PO.
              When you assign the PO, the price of its line replaces this one.</>}
        </p>
      </form>
    </Modal>
  )
}

/** On the profile, in place of the current PO. */
export function WaitingForPoInfo({ emp, onSaved }) {
  const { can } = useAuth()
  const [editing, setEditing] = useState(false)
  const w = emp.waitingForPo
  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
        <FileWarning className="mt-0.5 h-4 w-4 shrink-0" />
        <span><b>Waiting for a PO.</b> Nothing is invoiced for them until it is assigned; the amount of each month shows in Monthly Invoices.
          {emp.poHistory[0]?.endReason === 'PO_ENDED' && can.po.prices && <> <UndoPoEnd emp={emp} onSaved={onSaved} /></>}</span>
      </p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-4 text-sm">
        <div className="min-w-0"><p className="label">Project</p><p className="font-semibold">{w.projectName || '—'}</p></div>
        <div className="min-w-0"><p className="label">Without a PO since</p><p className="font-semibold">{fmtDate(w.since)}</p></div>
        {emp.poHistory[0]?.endReason === 'PO_ENDED' && <div className="min-w-0"><p className="label">Last PO</p><p className="font-semibold">{emp.poHistory[0].poNumber}</p><p className="text-xs text-slate-500">Line {emp.poHistory[0].lineNumber} · until {fmtDate(emp.poHistory[0].endDate)}</p></div>}
        {can.see.unitPrice && (
          <div className="min-w-0">
            <p className="label">Temporary unit price</p>
            <p className="font-semibold tabular-nums">{w.monthlyRate == null ? 'Not set' : <>{money(w.monthlyRate, w.currency)} <span className="text-xs font-normal text-slate-500">/ mo</span></>}</p>
            {can.po.prices && <button type="button" className="mt-0.5 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setEditing(true)}>
              {w.monthlyRate == null ? 'Set temporary price' : 'Change temporary price'}</button>}
          </div>
        )}
      </div>
      {editing && <TemporaryPriceModal person={{ vacancyId: w.vacancyId, name: emp.fullName, price: w.monthlyRate, currency: w.currency, since: w.since }} onClose={() => setEditing(false)} />}
    </div>
  )
}

/** On the profile, under the current PO: the days worked before it started. */
export function UncoveredDaysInfo({ emp }) {
  const { can } = useAuth()
  const [editing, setEditing] = useState(false)
  const w = emp.waitingForPo
  return (
    <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
      <FileWarning className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">
        <p><b>Not covered by a PO:</b> {fmtDate(w.since)} – {fmtDate(w.uncoveredUntil)}{w.uncoveredAmount != null && <>, worth <b className="tabular-nums">{money(w.uncoveredAmount, w.currency)}</b></>}</p>
        {can.po.prices && can.see.unitPrice && <button type="button" className="mt-0.5 text-xs font-semibold underline" onClick={() => setEditing(true)}>
          {w.monthlyRate == null ? 'Set the price for these days' : 'Change the price for these days'}</button>}
      </div>
      {editing && <TemporaryPriceModal person={{ vacancyId: w.vacancyId, name: emp.fullName, price: w.monthlyRate, currency: w.currency, since: w.since, until: w.uncoveredUntil }} onClose={() => setEditing(false)} />}
    </div>
  )
}

const sum = (rows, key) => rows.reduce((s, r) => s + Number(r[key] || 0), 0)

/** On the invoice draft: everyone working in the month without a PO, and what it is worth. Never on the invoice itself. */
export function WaitingForPoCard({ preview, onSheet }) {
  const { can } = useAuth()
  const [open, setOpen] = usePref('invoices.waitingOpen', true)
  const [pricing, setPricing] = useState(null)
  const [assigning, setAssigning] = useState(null)
  const all = (preview.waiting || []).filter((r) => !r.poEnded)   // those have a card of their own
  if (!all.length) return null
  const rows = all.filter((r) => !r.uncoveredUntil), before = all.filter((r) => r.uncoveredUntil)
  const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`
  const noPrice = all.filter((r) => r.monthlyRate == null).length
  const cur = all[0].currency
  const month = `${monthName(preview.month)} ${preview.year}`
  const total = sum(all, 'amount')
  const inMonth = all.some((r) => r.activeDays > 0)
  return (
    <section className="card mb-6 overflow-hidden border-amber-300 print:hidden dark:border-amber-500/40">
      <h2>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="invoice-waiting"
          className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 p-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400">
          <FileWarning className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="min-w-0 flex-1 basis-48">
            <span className="block font-semibold">{rows.length ? `Waiting for a PO · ${people(rows.length)}` : `Days not covered by a PO · ${people(before.length)}`}</span>
            <span className="block text-xs font-normal text-slate-500">Not on the invoice below and can't be issued{noPrice ? ` · ${noPrice} without a price` : ''}{rows.length && before.length ? ` · ${before.length} with days before their PO` : ''}</span>
          </span>
          <span className="flex-1 pl-8 sm:flex-none sm:pl-0 sm:text-right">
            <span className="block text-lg font-bold tabular-nums">{money(total, cur)}</span>
            <span className="block text-xs font-normal text-slate-500">expected for {month}</span>
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      {open && (
        <div id="invoice-waiting" className="border-t border-slate-200 dark:border-slate-800">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {[...rows, ...before].map((r) => (
              <li key={`${r.vacancyId}-${r.since}`} className="grid grid-cols-2 items-start gap-x-4 gap-y-2 px-4 py-3 text-sm md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_8.5rem]">
                <div className="min-w-0">
                  <Link to={`/employees/${r.employeePk}`} className="font-medium hover:text-indigo-600 hover:underline">{r.employeeName}</Link>
                  <p className="text-xs text-slate-500"><span className="font-mono">{r.employeeId}</span> · {r.projectName || 'No project'} · <span className="font-mono">{posId(r.vacancyId)}</span></p>
                  {r.uncoveredUntil && <p className="mt-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">Before their PO started</p>}
                </div>
                <div className="text-right text-xs md:text-left">
                  <p>{fmtDate(r.periodFrom)} – {fmtDate(r.periodTo)}</p>
                  <p className="tabular-nums text-slate-500">{r.activeDays ? `${r.activeDays} / ${r.totalDays} days` : 'In earlier months'}</p>
                </div>
                <div className="tabular-nums md:text-right">
                  {r.amount == null ? <p className="font-semibold text-amber-700 dark:text-amber-300">No price yet</p> : <>
                    <p className="font-semibold">{plainAmount(r.activeDays ? r.amount : r.soFar)}</p>
                    <p className="text-xs text-slate-500">of {plainAmount(r.monthlyRate)}/mo</p>
                    {r.activeDays > 0 && r.since < preview.periodStart && <p className="text-xs text-slate-500">{plainAmount(r.soFar)} since {fmtDate(r.since)}</p>}
                  </>}
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  {can.po.prices && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setPricing(r)}>
                    {r.monthlyRate == null ? <><Plus className="h-3.5 w-3.5" />Add price</> : <><Pencil className="h-3.5 w-3.5" />Price</>}</button>}
                  {can.po.assign && !r.uncoveredUntil && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setAssigning(r)}><Link2 className="h-3.5 w-3.5" />Assign PO</button>}
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200 bg-slate-50 px-4 py-3 text-sm dark:border-slate-800 dark:bg-white/[.03]">
            <button className="btn-secondary px-2.5 py-1.5 text-xs" disabled={!inMonth} onClick={onSheet}
              title={inMonth ? `Excel billing sheet of the people above for ${month}: one tab per project, PO shown as Pending` : `Nobody worked without a PO in ${month}. Pick the month they worked in.`}>
              <Sheet className="h-3.5 w-3.5" />Billing sheet</button>
            <span className="ml-auto">Total without a PO, through {month}</span><b className="tabular-nums">{money(sum(all, 'soFar'), cur)}</b>
          </div>
        </div>
      )}
      {pricing && <TemporaryPriceModal person={{ vacancyId: pricing.vacancyId, name: pricing.employeeName, price: pricing.monthlyRate, currency: pricing.currency, since: pricing.since, until: pricing.uncoveredUntil }} onClose={() => setPricing(null)} />}
      <AssignPoModal onClose={() => setAssigning(null)} vacancy={assigning && { vacancyId: assigning.vacancyId, role: assigning.role, projectId: assigning.projectId,
        projectName: assigning.projectName, monthlyRate: assigning.monthlyRate, filledByName: assigning.employeeName, filledAt: assigning.since }} />
    </section>
  )
}
