// Past PO work that wasn't recorded at the time: from an employee's profile (pick the PO and line) or from a
// PO line (pick the person). Saved as closed PO history; it counts in reports and re-generated invoices.
import { useEffect, useMemo, useState } from 'react'
import { History } from 'lucide-react'
import { api, errorText } from '../api'
import { useSystem, useToast } from '../context'
import { fmtDate } from '../format'
import { Field, Modal } from './ui'
import { PoPeriodFields } from './po'

/** employee: { id, fullName, employeeId } to add a PO to; or line: { lineItemId, lineNumber, description, monthlyRate, poNumber } to add a person to. */
export default function PastWorkModal({ employee, line, onClose, onSaved }) {
  const toast = useToast()
  const { date } = useSystem()
  const [pos, setPos] = useState([])
  const [people, setPeople] = useState([])
  const [poId, setPoId] = useState('')
  const [lineId, setLineId] = useState(line ? String(line.lineItemId) : '')
  const [personId, setPersonId] = useState(employee ? String(employee.id) : '')
  const [q, setQ] = useState('')
  const [f, setF] = useState({ startDate: '', endDate: '', monthlyRate: line?.monthlyRate != null ? String(line.monthlyRate) : '' })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!line) api.get('/api/purchase-orders').then((o) => setPos([...o].sort((a, b) => a.poNumber.localeCompare(b.poNumber)))).catch(() => {})
    if (!employee) api.get('/api/employees').then(setPeople).catch(() => {})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const po = pos.find((p) => String(p.id) === poId)
  const pickLine = (id) => {
    setLineId(id)
    const li = po?.lineItems.find((l) => String(l.id) === id)
    if (li) setF((x) => ({ ...x, monthlyRate: String(li.monthlyRate) }))
  }
  const matches = useMemo(() => {
    const n = q.trim().toLowerCase()
    return people.filter((p) => !n || [p.fullName, p.employeeId, p.role].some((v) => v && v.toLowerCase().includes(n))).slice(0, 50)
  }, [people, q])
  const today = date?.systemDate
  const save = async () => {
    const e = {}
    if (!personId) e.person = 'Choose the person'
    if (!lineId) e.lineItemId = 'Choose the PO line'
    if (!f.startDate) e.startDate = 'Choose the start date'
    if (!f.endDate) e.endDate = 'Choose the end date'
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      await api.post(`/api/employees/${personId}/past-assignments`, {
        lineItemId: Number(lineId), startDate: f.startDate, endDate: f.endDate, monthlyRate: f.monthlyRate === '' ? null : Number(f.monthlyRate),
      })
      toast.success('Past PO work added', `${fmtDate(f.startDate)} → ${fmtDate(f.endDate)}`)
      onSaved()
    } catch (err) { setErrors(err.fieldErrors || {}); toast.error('Could not add it', errorText(err)) } finally { setBusy(false) }
  }
  const title = employee ? `Add past PO work for ${employee.fullName}` : `Add a past person to ${line.poNumber} line ${line.lineNumber}`
  return (
    <Modal open onClose={onClose} title={title} width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}><History className="h-4 w-4" />Add to history</button></>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-400">For work that has ended but was never recorded. It's saved as PO history (it doesn't take a slot now) and counts in reports and in invoices re-generated for those months.</p>
        {!employee && (
          <Field label="Person" required error={errors.person} hint="Anyone in the system, including people who have left">
            <input className="input mb-2" placeholder="Search name or HR code…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            <select className="input" size={6} value={personId} onChange={(e) => setPersonId(e.target.value)}>
              {matches.map((p) => <option key={p.id} value={p.id}>{p.fullName} · {p.employeeId} · {p.status.toLowerCase()}</option>)}
            </select>
          </Field>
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
        {po && <p className="-mt-2 text-xs text-slate-500">{po.poNumber} runs {fmtDate(po.startDate)} → {fmtDate(po.endDate)}; the period must fall inside it.</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          <PoPeriodFields start={f.startDate} end={f.endDate} errors={errors} onChange={(p) => setF((x) => ({ ...x, ...p }))} />
        </div>
        {f.endDate && today && f.endDate >= today && <p className="text-xs text-amber-700 dark:text-amber-300">The end date must be before today: for current work use Assign / Re-allocate PO.</p>}
        <Field label="Monthly rate" error={errors.monthlyRate} hint="The line's unit price unless it was different then">
          <input type="number" min="0" step="0.01" className="input sm:w-56" value={f.monthlyRate} onChange={(e) => setF({ ...f, monthlyRate: e.target.value })} />
        </Field>
      </div>
    </Modal>
  )
}
