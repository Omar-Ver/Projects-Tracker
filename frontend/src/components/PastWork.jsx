// Past PO work that wasn't recorded at the time: from an employee's profile (pick the PO and line) or from a
// PO line (pick the person). Saved as closed PO history; it shows on the person's history and on the PO line, and
// counts in reports and re-generated invoices.
import { useEffect, useMemo, useState } from 'react'
import { Check, History, Search } from 'lucide-react'
import { api, errorText } from '../api'
import { useSystem, useToast } from '../context'
import { fmtDate } from '../format'
import { Field, Modal, Spinner } from './ui'
import { PoPeriodFields } from './po-parts/period'

const dayBefore = (iso) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10) }
const minDate = (...ds) => ds.filter(Boolean).sort()[0] || ''

/**
 * Default period: the PO's start to its end. This is for work that has ended, so the end stops at yesterday when
 * the PO is still running, and at the person's last working day when they left earlier.
 */
function defaultPeriod(poStart, poEnd, today, person) {
  const end = minDate(poEnd, today && dayBefore(today), person?.lastWorkingDay, person?.contractEndDate)
  return { startDate: poStart || '', endDate: end && poStart && end < poStart ? '' : end }
}

/**
 * employee: { id, fullName, employeeId } to add a PO to; or
 * line: { lineItemId, lineNumber, description, monthlyRate, poNumber, poStartDate, poEndDate } to add a person to.
 */
export default function PastWorkModal({ employee, line, onClose, onSaved }) {
  const toast = useToast()
  const { date } = useSystem()
  const today = date?.systemDate
  const [pos, setPos] = useState([])
  const [people, setPeople] = useState(null)
  const [poId, setPoId] = useState('')
  const [lineId, setLineId] = useState(line ? String(line.lineItemId) : '')
  const [person, setPerson] = useState(employee || null)
  const [q, setQ] = useState('')
  const [f, setF] = useState(() => ({ ...defaultPeriod(line?.poStartDate, line?.poEndDate, today, null),
    monthlyRate: line?.monthlyRate != null ? String(line.monthlyRate) : '' }))
  const [touched, setTouched] = useState(false)   // once they set the dates themselves, picking a person or PO leaves them alone
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!line) api.get('/api/purchase-orders').then((o) => setPos([...o].sort((a, b) => a.poNumber.localeCompare(b.poNumber)))).catch(() => {})
    if (!employee) api.get('/api/employees').then(setPeople).catch(() => setPeople([]))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const po = pos.find((p) => String(p.id) === poId)
  const poStart = line ? line.poStartDate : po?.startDate
  const poEnd = line ? line.poEndDate : po?.endDate
  // the defaults follow the PO (and the person's last working day) until the dates are set by hand
  useEffect(() => {
    if (touched || !poStart) return
    setF((x) => ({ ...x, ...defaultPeriod(poStart, poEnd, today, person) }))
  }, [poStart, poEnd, today, person, touched])

  const pickLine = (id) => {
    setLineId(id)
    const li = po?.lineItems.find((l) => String(l.id) === id)
    if (li) setF((x) => ({ ...x, monthlyRate: String(li.monthlyRate) }))
  }
  const matches = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (people || []).filter((p) => !n || [p.fullName, p.employeeId, p.role, p.projectName].some((v) => v && v.toLowerCase().includes(n)))
      .sort((a, b) => String(a.employeeId).localeCompare(String(b.employeeId), undefined, { numeric: true }))
  }, [people, q])

  const save = async () => {
    const e = {}
    if (!person) e.person = 'Choose the person'
    if (!lineId) e.lineItemId = 'Choose the PO line'
    if (!f.startDate) e.startDate = 'Choose the start date'
    if (!f.endDate) e.endDate = 'Choose the end date'
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      await api.post(`/api/employees/${person.id}/past-assignments`, {
        lineItemId: Number(lineId), startDate: f.startDate, endDate: f.endDate, monthlyRate: f.monthlyRate === '' ? null : Number(f.monthlyRate),
      })
      toast.success('Past PO work added', `${person.fullName} · ${line ? `${line.poNumber} line ${line.lineNumber}` : po ? po.poNumber : ''} · ${fmtDate(f.startDate)} → ${fmtDate(f.endDate)}`)
      onSaved()
    } catch (err) { setErrors(err.fieldErrors || {}); toast.error('Could not add it', errorText(err)) } finally { setBusy(false) }
  }
  const title = employee ? `Add past PO work for ${employee.fullName}` : `Add a past person to ${line.poNumber} line ${line.lineNumber}`
  return (
    <Modal open onClose={onClose} title={title} width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : <History className="h-4 w-4" />}Add to history</button></>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">For work that has ended but was never recorded. It's added to the person's PO history and to the PO line's people (it doesn't take a slot now), and counts in reports and in invoices re-generated for those months.</p>
        {!employee && (
          <div>
            <p className="label">Person <span className="text-rose-500">*</span></p>
            {person ? (
              <div className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-sm dark:border-indigo-400/30 dark:bg-indigo-500/10">
                <Check className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-300" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{person.fullName} <span className="font-mono text-xs font-normal">{person.employeeId}</span></span>
                  <span className="block text-xs text-slate-500">{[person.role, person.status?.toLowerCase(), person.lastWorkingDay && `left ${fmtDate(person.lastWorkingDay)}`].filter(Boolean).join(' · ')}</span>
                </span>
                <button className="btn-ghost shrink-0 px-2 py-1 text-xs" onClick={() => setPerson(null)}>Change</button>
              </div>
            ) : (
              <>
                <div className="relative mb-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input className="input pl-9" placeholder="Search name, HR code, role or project…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Search people" />
                </div>
                {!people ? <div className="flex justify-center p-4"><Spinner /></div> : (
                  <ul className={`max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border dark:divide-slate-800 ${errors.person ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700'}`}>
                    {matches.slice(0, 200).map((p) => (
                      <li key={p.id}>
                        <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-indigo-50 dark:hover:bg-[#4e5058]/30"
                          onClick={() => { setPerson(p); setErrors((x) => ({ ...x, person: undefined })) }}>
                          <span className="w-24 shrink-0 font-mono text-xs font-semibold">{p.employeeId}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{p.fullName}</span>
                            <span className="block truncate text-xs text-slate-500">{[p.role, p.status?.toLowerCase(), p.projectName].filter(Boolean).join(' · ')}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                    {matches.length === 0 && <li className="p-4 text-center text-sm text-slate-500">Nobody matches.</li>}
                    {matches.length > 200 && <li className="p-2 text-center text-xs text-slate-500">Showing the first 200: search to narrow down.</li>}
                  </ul>
                )}
                {errors.person
                  ? <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">{errors.person}</p>
                  : <p className="mt-1 text-xs text-slate-500">Anyone in the system, including people who have left. Tap a name to choose them.</p>}
              </>
            )}
          </div>
        )}
        {!line && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="PO number" required>
              <select className="input" value={poId} onChange={(e) => { setPoId(e.target.value); setLineId('') }}>
                <option value="">Choose a PO…</option>
                {pos.map((p) => <option key={p.id} value={p.id}>{p.poNumber} · {p.projectName}{p.status !== 'ACTIVE' ? ` (${p.status.toLowerCase()})` : ''}</option>)}
              </select>
            </Field>
            <Field label="PO line" required error={errors.lineItemId}>
              <select className="input" value={lineId} disabled={!po} onChange={(e) => pickLine(e.target.value)}>
                <option value="">{po ? 'Choose a line…' : 'Pick a PO first'}</option>
                {po?.lineItems.map((l) => <option key={l.id} value={l.id}>Line {l.lineNumber} · {l.description}</option>)}
              </select>
            </Field>
          </div>
        )}
        {poStart && (
          <p className="-mt-1 text-xs text-slate-500">
            {line ? line.poNumber : po?.poNumber} runs {fmtDate(poStart)} → {fmtDate(poEnd)}. The dates start as the PO's own
            {today && poEnd >= today ? ' (the end stops at yesterday while the PO is still running)' : ''}; change them if the person was on it for less. Dates after the PO ended are allowed too: they are billed as long as the line stays within its budget.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <PoPeriodFields start={f.startDate} end={f.endDate} errors={errors} onChange={(p) => { setTouched(true); setF((x) => ({ ...x, ...p })) }} />
        </div>
        {f.endDate && today && f.endDate >= today && <p className="text-xs text-amber-700 dark:text-amber-300">The end date must be before today: for current work use Assign / Re-allocate PO.</p>}
        <Field label="Monthly rate" error={errors.monthlyRate} hint="The line's unit price unless it was different then">
          <input type="number" min="0" step="0.01" className="input sm:w-56" value={f.monthlyRate} onChange={(e) => setF({ ...f, monthlyRate: e.target.value })} />
        </Field>
      </div>
    </Modal>
  )
}

/**
 * Fix a PO history entry that was entered wrongly (whatever the person's status): its PO and line, its period and
 * its rate. entry: a row of the profile's PO history (id, poId, lineItemId, startDate, endDate, monthlyRate, …).
 */
export function EditHistoryEntryModal({ employee, entry, onClose, onSaved }) {
  const toast = useToast()
  const { date } = useSystem()
  const today = date?.systemDate
  const [pos, setPos] = useState([])
  const [poId, setPoId] = useState(entry.poId ? String(entry.poId) : '')
  const [lineId, setLineId] = useState(String(entry.lineItemId))
  const [f, setF] = useState({ startDate: entry.startDate || '', endDate: entry.endDate || '', monthlyRate: entry.monthlyRate != null ? String(entry.monthlyRate) : '' })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { api.get('/api/purchase-orders').then((o) => setPos([...o].sort((a, b) => a.poNumber.localeCompare(b.poNumber)))).catch(() => {}) }, [])
  const po = pos.find((p) => String(p.id) === poId)
  const pickLine = (id) => {
    setLineId(id)
    const li = po?.lineItems.find((l) => String(l.id) === id)
    if (li && id !== String(entry.lineItemId)) setF((x) => ({ ...x, monthlyRate: String(li.monthlyRate) }))
  }
  const save = async () => {
    const e = {}
    if (!lineId) e.lineItemId = 'Choose the PO line'
    if (!f.startDate) e.startDate = 'Choose the start date'
    if (!f.endDate) e.endDate = 'Choose the end date'
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      const d = await api.put(`/api/employees/${employee.id}/assignments/${entry.id}`, {
        lineItemId: Number(lineId), startDate: f.startDate, endDate: f.endDate, monthlyRate: f.monthlyRate === '' ? null : Number(f.monthlyRate),
      })
      toast.success('PO history updated', `${employee.fullName} · ${po ? po.poNumber : entry.poNumber} · ${fmtDate(f.startDate)} → ${fmtDate(f.endDate)}`)
      onSaved(d)
    } catch (err) { setErrors(err.fieldErrors || {}); toast.error('Could not update it', errorText(err)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Edit PO history · ${entry.poNumber} line ${entry.lineNumber}`} width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}Save changes</button></>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">Fix an entry that was entered wrongly: the PO and line, the dates or the rate. {employee.fullName} can only be on one PO line at a time, so the dates can't overlap their other PO lines (to bill part of their price on another line, use Cost split). Entries already billed on an issued invoice can't change.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="PO number" required>
            <select className="input" value={poId} onChange={(e) => { setPoId(e.target.value); setLineId('') }}>
              {!po && <option value="">{entry.poNumber}</option>}
              {pos.map((p) => <option key={p.id} value={p.id}>{p.poNumber} · {p.projectName}{p.status !== 'ACTIVE' ? ` (${p.status.toLowerCase()})` : ''}</option>)}
            </select>
          </Field>
          <Field label="PO line" required error={errors.lineItemId}>
            <select className="input" value={lineId} disabled={!po} onChange={(e) => pickLine(e.target.value)}>
              <option value="">{po ? 'Choose a line…' : `Line ${entry.lineNumber}`}</option>
              {po?.lineItems.map((l) => <option key={l.id} value={l.id}>Line {l.lineNumber} · {l.description}</option>)}
            </select>
          </Field>
        </div>
        {po && <p className="-mt-1 text-xs text-slate-500">{po.poNumber} runs {fmtDate(po.startDate)} → {fmtDate(po.endDate)}. Dates after it ended are allowed: they are billed as long as the line stays within its budget.</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          <PoPeriodFields start={f.startDate} end={f.endDate} errors={errors} onChange={(p) => setF((x) => ({ ...x, ...p }))} />
        </div>
        {f.endDate && today && f.endDate !== entry.endDate && f.endDate >= today && <p className="text-xs text-amber-700 dark:text-amber-300">The end date must be before today: for current work use Assign / Re-allocate PO.</p>}
        <Field label="Monthly rate" error={errors.monthlyRate}>
          <input type="number" min="0" step="0.01" className="input sm:w-56" value={f.monthlyRate} onChange={(e) => setF({ ...f, monthlyRate: e.target.value })} />
        </Field>
      </div>
    </Modal>
  )
}
