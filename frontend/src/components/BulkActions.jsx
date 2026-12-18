// Bulk actions on the people selected in the Employees list, and merging two employee records.
import { useState } from 'react'
import { Download, Pencil, LogOut, RefreshCcw, Trash2, GitMerge, X, CheckCircle2, AlertTriangle } from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate } from '../format'
import { ConfirmDialog, Field, Modal } from './ui'
import { ExcelExportButton } from './ExcelExport'

/** The bar shown while people are selected. `selected`: the selected rows (employee summaries). */
export function BulkBar({ selected, onClear, onDone }) {
  const { can } = useAuth()
  const toast = useToast()
  const [dialog, setDialog] = useState(null)   // 'edit' | 'lwd' | 'renew' | 'delete' | 'merge'
  const [result, setResult] = useState(null)
  const finished = (title, r) => { setDialog(null); setResult({ title, ...r }); onDone() }
  // people who already left (resigned / contract ended) have their last working day: no new one, no renewal
  const gone = (e) => e.status === 'RESIGNED' || e.status === 'CONTRACT_ENDED' || e.status === 'DROPPED'
  const stillHere = selected.filter((e) => !gone(e))
  const leftTip = stillHere.length ? (selected.length > stillHere.length ? (selected.length - stillHere.length === 1 ? '1 person who already left is skipped' : `${selected.length - stillHere.length} people who already left are skipped`) : undefined) : 'Everyone selected has already left: they keep their last working day'
  const btn = 'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-white/80 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-[#4e5058]/30'
  if (!selected.length && !result) return null
  return (
    <>
      {selected.length > 0 && (
        <div className="sticky top-[76px] z-20 flex flex-wrap items-center gap-1 border-b border-indigo-200 bg-indigo-50 px-4 py-2 dark:border-indigo-500/30 dark:bg-indigo-500/10">
          <span className="mr-2 text-sm font-semibold text-indigo-900 dark:text-indigo-200">{selected.length} selected</span>
          <ExcelExportButton className={btn} source="EMPLOYEES" selected={selected.map((e) => ({ id: e.id, label: e.fullName }))} />
          {can.bulkEdit && <button className={btn} onClick={() => setDialog('edit')}><Pencil className="h-3.5 w-3.5" />Edit fields</button>}
          {can.emp.resign && <>
            <button className={btn} disabled={!stillHere.length} title={leftTip} onClick={() => setDialog('renew')}><RefreshCcw className="h-3.5 w-3.5" />Renew contracts</button>
            <button className={btn} disabled={!stillHere.length} title={leftTip} onClick={() => setDialog('lwd')}><LogOut className="h-3.5 w-3.5" />Set last working day</button>
          </>}
          {can.del.employees && <>
            <button className={btn} disabled={selected.length !== 2} title={selected.length !== 2 ? 'Select exactly two people to merge' : 'Merge these two records'} onClick={() => setDialog('merge')}><GitMerge className="h-3.5 w-3.5" />Merge</button>
            <button className={`${btn} text-rose-700 dark:text-rose-300`} onClick={() => setDialog('delete')}><Trash2 className="h-3.5 w-3.5" />Delete</button>
          </>}
          <button className={`${btn} ml-auto`} onClick={onClear}><X className="h-3.5 w-3.5" />Clear selection</button>
        </div>
      )}
      {dialog === 'edit' && <BulkEditModal rows={selected} onClose={() => setDialog(null)} onDone={(r) => finished('Fields updated', r)} />}
      {dialog === 'lwd' && <BulkLwdModal rows={stillHere} skipped={selected.length - stillHere.length} onClose={() => setDialog(null)} onDone={(r) => finished('Last working day set', r)} />}
      {dialog === 'renew' && <BulkRenewModal rows={stillHere} skipped={selected.length - stillHere.length} onClose={() => setDialog(null)} onDone={(r) => finished('Contracts renewed', r)} />}
      {dialog === 'delete' && <BulkDeleteDialog rows={selected} onClose={() => setDialog(null)} onDone={(r) => finished('Delete', r)} />}
      {dialog === 'merge' && <MergeEmployeesModal rows={selected} onClose={() => setDialog(null)} onDone={() => { setDialog(null); onClear(); onDone() }} />}
      {result && <BulkResultModal result={result} onClose={() => { setResult(null); onClear() }} />}
    </>
  )
}

const names = (rows) => rows.length <= 3 ? rows.map((r) => r.fullName).join(', ') : `${rows.slice(0, 2).map((r) => r.fullName).join(', ')} and ${rows.length - 2} more`

function BulkEditModal({ rows, onClose, onDone }) {
  const toast = useToast()
  const { can } = useAuth()
  const [f, setF] = useState({ team: '', recruiter: '', noticePeriod: '', contractEndDate: '' })
  const [on, setOn] = useState({})   // which fields to change
  const [busy, setBusy] = useState(false)
  // the team is its own permission ("Teams")
  const fields = [...(can.teams ? [['team', 'Team', 'text']] : []), ['recruiter', 'Recruiter', 'text'], ['noticePeriod', 'Notice period (days)', 'text'], ['contractEndDate', 'Contract end date', 'date']]
  const save = async () => {
    const body = { employeeIds: rows.map((r) => r.id) }
    fields.forEach(([k]) => { if (on[k]) body[k] = k === 'contractEndDate' ? (f[k] || null) : f[k] })
    if (Object.keys(body).length === 1) { toast.error('Nothing to change', 'Tick at least one field.'); return }
    setBusy(true)
    try { onDone(await api.post('/api/employees/bulk/edit', body)) } catch (e) { toast.error('Could not update', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Edit ${rows.length} people`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>Apply to {rows.length}</button></>}>
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">Tick the fields to change for <b>{names(rows)}</b>. Unticked fields stay as they are; a ticked empty text field is cleared.</p>
      <div className="space-y-3">
        {fields.map(([k, label, type]) => (
          <div key={k} className="flex items-center gap-3">
            <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={!!on[k]} onChange={(e) => setOn({ ...on, [k]: e.target.checked })} aria-label={`Change ${label}`} />
            <Field label={label} className="flex-1">
              <input type={type} className="input" disabled={!on[k]} value={f[k]} onChange={(e) => { setF({ ...f, [k]: e.target.value }); setOn({ ...on, [k]: true }) }} />
            </Field>
          </div>
        ))}
      </div>
    </Modal>
  )
}

function BulkLwdModal({ rows, skipped = 0, onClose, onDone }) {
  const toast = useToast()
  const { date } = useSystem()
  const [lwd, setLwd] = useState(date?.systemDate || '')
  const [replace, setReplace] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (!lwd) { toast.error('Choose the last working day'); return }
    setBusy(true)
    try {
      onDone(await api.post('/api/employees/bulk/last-working-day', { employeeIds: rows.map((r) => r.id), lastWorkingDay: lwd, requireReplacement: replace, reason: reason || null }))
    } catch (e) { toast.error('Could not save', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Last working day for ${rows.length} people`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={save}>Set for {rows.length}</button></>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-400"><b>{names(rows)}</b> move to <b>Resigning</b> (or Resigned if the date has passed). For anyone already resigning, the date changes and their earlier replacement decision is kept.</p>
        {skipped > 0 && <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">{skipped} selected {skipped === 1 ? 'person has' : 'people have'} already left and keep their last working day: not included.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Last working day" required><input type="date" className="input" value={lwd} onChange={(e) => setLwd(e.target.value)} /></Field>
          <Field label="Reason (optional)"><input className="input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Project ended" /></Field>
        </div>
        <div className="space-y-2 text-sm">
          <p className="font-semibold">Replacement for these positions?</p>
          <label className="flex items-start gap-2"><input type="radio" name="repl" className="mt-1" checked={!replace} onChange={() => setReplace(false)} />No: the PO slots are released after the last working day.</label>
          <label className="flex items-start gap-2"><input type="radio" name="repl" className="mt-1" checked={replace} onChange={() => setReplace(true)} />Yes: open a replacement vacancy on each person's PO line.</label>
          {replace && <p className="text-xs text-amber-700 dark:text-amber-300">If a line already has an open vacancy, that person is skipped (to avoid a duplicate); open it from their profile if you really need a second one.</p>}
        </div>
      </div>
    </Modal>
  )
}

function BulkRenewModal({ rows, skipped = 0, onClose, onDone }) {
  const toast = useToast()
  const [mode, setMode] = useState('months')
  const [months, setMonths] = useState('12')
  const [end, setEnd] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const body = { employeeIds: rows.map((r) => r.id), ...(mode === 'months' ? { months: Number(months) } : { newEndDate: end }) }
      onDone(await api.post('/api/employees/renewals/renew', body))
    } catch (e) { toast.error('Could not renew', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Renew ${rows.length} contracts`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy || (mode === 'date' && !end)} onClick={save}>Renew {rows.length}</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">Renews <b>{names(rows)}</b>. Only people who are working (not resigning) can be renewed; the others are listed as skipped.</p>
        {skipped > 0 && <p className="text-xs text-slate-500">{skipped} selected {skipped === 1 ? 'person has' : 'people have'} already left: not included.</p>}
        <label className="flex items-center gap-2"><input type="radio" checked={mode === 'months'} onChange={() => setMode('months')} />By
          <input type="number" min="1" max="60" className="input w-20" value={months} onChange={(e) => { setMonths(e.target.value); setMode('months') }} /> months from each current contract end</label>
        <label className="flex items-center gap-2"><input type="radio" checked={mode === 'date'} onChange={() => setMode('date')} />To the same date:
          <input type="date" className="input w-44" value={end} onChange={(e) => { setEnd(e.target.value); setMode('date') }} /></label>
      </div>
    </Modal>
  )
}

function BulkDeleteDialog({ rows, onClose, onDone }) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    const results = []
    for (const r of rows) {
      try { await api.del(`/api/employees/${r.id}`); results.push({ employeeId: r.id, hrCode: r.employeeId, fullName: r.fullName, ok: true, message: 'Deleted' }) }
      catch (e) { results.push({ employeeId: r.id, hrCode: r.employeeId, fullName: r.fullName, ok: false, message: errorText(e) }) }
    }
    setBusy(false)
    const ok = results.filter((x) => x.ok).length
    onDone({ succeeded: ok, failed: results.length - ok, results })
  }
  return (
    <ConfirmDialog open onClose={onClose} onConfirm={run} busy={busy} title={`Delete ${rows.length} people permanently?`} confirmLabel={`Delete ${rows.length}`} requireText="DELETE">
      <p><b>{names(rows)}</b> are removed with their PO history. Use this only for records created by mistake; anyone billed on an issued invoice is kept and listed as refused.</p>
      <p className="text-xs">For people who are leaving, use <b>Set last working day</b> instead.</p>
    </ConfirmDialog>
  )
}

/** Two selected people: pick the record to keep; the other's history moves into it and it is deleted. */
export function MergeEmployeesModal({ rows, onClose, onDone }) {
  const toast = useToast()
  const [keep, setKeep] = useState(rows[0]?.id)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const kept = rows.find((r) => r.id === keep), gone = rows.find((r) => r.id !== keep)
  const run = async () => {
    setBusy(true)
    try {
      const r = await api.post('/api/employees/merge', { keepId: kept.id, removeId: gone.id })
      toast.success('Records merged', `${r.removed} → ${r.kept}${r.details.length ? `: ${r.details.join('; ')}` : ''}`)
      onDone()
    } catch (e) { toast.error('Could not merge', errorText(e)); setConfirm(false) } finally { setBusy(false) }
  }
  return (
    <>
      <Modal open={!confirm} onClose={onClose} title="Merge two employee records" width="max-w-2xl"
        footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={() => setConfirm(true)}>Merge…</button></>}>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">For a person entered twice. Choose the record to <b>keep</b>: the other one's PO history, rewards, salary increases and vacancy links move into it, its empty fields are filled in, and the other record is deleted.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map((r) => (
            <label key={r.id} className={`cursor-pointer rounded-xl border p-3 text-sm ${keep === r.id ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10' : 'border-slate-200 dark:border-slate-700'}`}>
              <div className="flex items-center gap-2"><input type="radio" name="keep" checked={keep === r.id} onChange={() => setKeep(r.id)} /><b>{keep === r.id ? 'Keep' : 'Merge in & delete'}</b></div>
              <p className="mt-2 font-semibold">{r.fullName}</p>
              <p className="font-mono text-xs text-slate-500">{r.employeeId} · {r.status}</p>
              <p className="text-xs text-slate-500">{r.currentPoNumber ? `${r.currentPoNumber} · L${r.currentLineNumber}` : 'No PO'} · hired {fmtDate(r.hireDate)}</p>
            </label>
          ))}
        </div>
        <ul className="mt-3 list-disc space-y-0.5 pl-5 text-xs text-slate-500">
          <li>Refused if the record to delete is on an issued invoice (keep that one instead), or if both are on a PO right now.</li>
          <li>The earlier hire date is kept. Notes are combined. The deleted record's HR code, email and phone become free.</li>
        </ul>
      </Modal>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={run} busy={busy} title="Merge and delete?" confirmLabel="Merge" requireText={gone?.employeeId}>
        <p><b>{gone?.fullName}</b> ({gone?.employeeId}) is merged into <b>{kept?.fullName}</b> ({kept?.employeeId}) and then deleted. This can't be undone from the app.</p>
      </ConfirmDialog>
    </>
  )
}

function BulkResultModal({ result, onClose }) {
  const failed = result.results.filter((r) => !r.ok)
  return (
    <Modal open onClose={onClose} title={result.title} width="max-w-2xl" footer={<button className="btn-primary" onClick={onClose}>Done</button>}>
      <p className="mb-3 text-sm"><b className="text-emerald-700 dark:text-emerald-400">{result.succeeded} done</b>{result.failed > 0 && <>, <b className="text-rose-600">{result.failed} not done</b></>}.</p>
      <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-800">
        {[...failed, ...result.results.filter((r) => r.ok)].map((r) => (
          <li key={r.employeeId} className="flex items-start gap-2 px-3 py-2">
            {r.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />}
            <span><b>{r.fullName}</b> <span className="font-mono text-xs text-slate-500">{r.hrCode}</span><span className="block text-xs text-slate-500">{r.message}</span></span>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
