import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Plus, Trash2, FileUp, AlertTriangle } from 'lucide-react'
import { api, errorText } from '../../api'
import { useAuth, useToast } from '../../context'
import { money, fmtDate, plainAmount, fmtHc, lineUnits, lineBudgetOf } from '../../format'
import { ConfirmDialog, Field, Modal, Toggle } from '../ui'
import PoFileUpdate from '../PoFileUpdate'
import { PoPeriodFields, poMonthsOf } from './period'
import { PositionBudgetsModal, BudgetSuggestions, useBudgetSuggestions } from './PositionBudgets'
import { useClients } from '../Clients'

/** client: opened from a client's page - the project goes under that client (not changeable here). */
export function ProjectModal({ open, onClose, onSaved, project, client }) {
  const toast = useToast()
  const { can } = useAuth()
  const { list: clients } = useClients()
  const editing = !!project
  const [form, setForm] = useState({ name: '', clientId: '', description: '', spocName: '', spocEmail: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) {
      setForm(editing ? { name: project.name, clientId: project.clientId ? String(project.clientId) : '', description: project.description || '', spocName: project.spocName || '', spocEmail: project.spocEmail || '' }
        : { name: '', clientId: client ? String(client.id) : '', description: '', spocName: '', spocEmail: '' })
      setErrors({})
    }
  }, [open]) // eslint-disable-line
  const submit = async () => {
    setSaving(true)
    try {
      const body = { ...form, clientId: form.clientId ? Number(form.clientId) : null }
      if (editing) await api.put(`/api/projects/${project.id}`, body)
      else await api.post('/api/projects', body)
      toast.success(editing ? 'Project updated' : 'Project created', form.name)
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save project', errorText(e)) } finally { setSaving(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title={editing ? `Edit ${project.name}` : 'New project'}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={saving || !form.name} onClick={submit}>{editing ? 'Save' : 'Create project'}</button></>}>
      <div className="space-y-4">
        <Field label="Project name" required error={errors.name}><input className={`input ${errors.name ? 'input-error' : ''}`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Client" error={errors.clientId} hint={client && !editing ? undefined : 'Moving a project to another client moves its POs, staff and positions with it'}>
          {client && !editing ? <p className="input bg-slate-50 dark:bg-slate-800/60">{client.name}</p> : (
            <select className="input" value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })}>
              <option value="">No client</option>
              {clients.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
            </select>
          )}
        </Field>
        <Field label="Description"><textarea className="input" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        {can.projectSpoc ? (
          <SpocFields clientId={form.clientId} name={form.spocName} email={form.spocEmail} errors={errors} hint="Client contact for this project, even before it has a PO. New POs on the project start with this SPOC."
            onChange={(k, v) => setForm((f) => ({ ...f, [k]: v }))} />
        ) : editing && project.spocName ? <p className="text-sm text-slate-500">Client SPOC: <b>{project.spocName}</b> (changing it needs the "Client SPOC" permission)</p> : null}
      </div>
    </Modal>
  )
}

export const blankLine = () => ({ lineNumber: '', description: '', monthlyRate: '', headcount: 1, allocatedAmount: '' })

export function EditPoModal({ open, onClose, po, projects, onSaved }) {
  const toast = useToast()
  const [form, setForm] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) {
      setForm({ poNumber: po.poNumber, projectId: String(po.projectId), startDate: po.startDate, endDate: po.endDate, currency: po.currency,
        spocName: po.spocName ?? '', spocEmail: po.spocEmail ?? '' })
      setErrors({})
    }
  }, [open]) // eslint-disable-line
  if (!open || !form) return null
  const set = (k) => (e) => setForm({ ...form, [k]: k === 'currency' ? e.target.value.toUpperCase() : e.target.value })
  const save = async () => {
    setSaving(true)
    try {
      await api.put(`/api/purchase-orders/${po.id}`, { ...form, projectId: Number(form.projectId) })
      toast.success('PO updated', form.poNumber.toUpperCase())
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not update PO', errorText(e)) } finally { setSaving(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title={`Edit ${po.poNumber}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={saving} onClick={save}>Save changes</button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="PO number" required error={errors.poNumber}><input className={`input ${errors.poNumber ? 'input-error' : ''}`} value={form.poNumber} onChange={set('poNumber')} /></Field>
        <Field label="Project" required error={errors.projectId}>
          {/* only its own client's projects: a PO never moves to another client from here */}
          <select className="input" value={form.projectId} onChange={set('projectId')}>
            {projects.filter((p) => (p.clientId ?? null) === (po.clientId ?? null) || String(p.id) === String(po.projectId)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <PoPeriodFields start={form.startDate} end={form.endDate} errors={errors} onChange={(p) => setForm((f) => ({ ...f, ...p }))} />
        <Field label="Currency" error={errors.currency}><input className="input" maxLength={3} value={form.currency} onChange={set('currency')} /></Field>
        <SpocFields clientId={po.clientId} name={form.spocName} email={form.spocEmail} errors={errors}
          onChange={(k, v) => setForm((f) => ({ ...f, [k]: v }))} />
      </div>
      <p className="mt-4 text-xs text-slate-500">Invoices only bill days inside the PO period, so shortening it reduces future (and re-generated) invoices. Issued invoices never change.</p>
    </Modal>
  )
}

/** Add a line item to a PO, or edit an existing one (`line`). */
export function LineModal({ open, onClose, po, line, onSaved }) {
  const toast = useToast()
  const { can } = useAuth()
  const editing = !!line
  const lineSuggestions = useBudgetSuggestions(open && line && can.see.budget ? po.id : null)
  const [f, setF] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!open) return
    const next = String((Math.max(0, ...po.lineItems.map((l) => Number(l.lineNumber) || 0)) + 10))
    setF(editing
      ? { lineNumber: line.lineNumber, description: line.description, monthlyRate: line.monthlyRate, headcount: line.headcount, allocatedAmount: line.allocatedAmount, applyRateToCurrent: false, positionBudget: line.positionBudget ?? '' }
      : { lineNumber: next, description: '', monthlyRate: '', headcount: 1, allocatedAmount: '', positionBudget: '' })
    setErrors({})
  }, [open]) // eslint-disable-line
  if (!open || !f) return null
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const taken = editing ? line.activeCount + line.openVacancies : 0
  const rateChanged = editing && Number(f.monthlyRate) !== Number(line.monthlyRate)
  const save = async () => {
    setSaving(true)
    const body = {
      lineNumber: f.lineNumber, description: f.description, monthlyRate: Number(f.monthlyRate), headcount: Number(f.headcount),
      allocatedAmount: f.allocatedAmount === '' ? null : Number(f.allocatedAmount),
      positionBudget: f.positionBudget === '' || f.positionBudget == null ? null : Number(f.positionBudget),
    }
    try {
      if (editing) await api.put(`/api/purchase-orders/${po.id}/line-items/${line.id}`, { ...body, applyRateToCurrent: !!f.applyRateToCurrent, applyRateFrom: f.applyRateToCurrent && f.applyRateFrom ? f.applyRateFrom : null })
      else await api.post(`/api/purchase-orders/${po.id}/line-items`, body)
      toast.success(editing ? 'Line item updated' : 'Line item added', `${po.poNumber} line ${f.lineNumber}`)
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save line item', errorText(e)) } finally { setSaving(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title={editing ? `Edit line ${line.lineNumber} · ${po.poNumber}` : `Add line item · ${po.poNumber}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={saving || !f.description || f.monthlyRate === ''} onClick={save}>{editing ? 'Save' : 'Add line'}</button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Line number" required error={errors.lineNumber}><input className={`input ${errors.lineNumber ? 'input-error' : ''}`} value={f.lineNumber} onChange={set('lineNumber')} /></Field>
        <Field label="Role / description" required error={errors.description}><input className="input" value={f.description} onChange={set('description')} /></Field>
        <Field label={`Monthly rate (${po.currency})`} required error={errors.monthlyRate}><input type="number" min="0" className="input" value={f.monthlyRate} onChange={set('monthlyRate')} /></Field>
        <Field label={`PO Qty (units over ${poMonthsOf(po)} months)`} hint="Optional: fills the headcount as Qty ÷ PO months">
          <input type="number" min="0" step="any" className="input" placeholder="e.g. 21"
            value={f.qty ?? lineUnits(f.headcount, poMonthsOf(po))}
            onChange={(e) => {
              const q = e.target.value
              setF({ ...f, qty: q, headcount: q === '' ? '' : String(Number((Number(q) / poMonthsOf(po)).toFixed(6))) })
            }} />
        </Field>
        <Field label="Headcount (decimals allowed)" required error={errors.headcount}
          hint={`${Math.ceil(Number(f.headcount || 0))} people slot(s)${editing ? ` · ${taken} currently taken${taken > Math.ceil(Number(f.headcount || 0)) ? ' (allowed: no free slots for new hires)' : ''}` : ''}`}>
          <input type="number" min="0" step="any" className={`input ${errors.headcount ? 'input-error' : ''}`} value={f.headcount}
            onChange={(e) => setF({ ...f, headcount: e.target.value, qty: undefined })} />
        </Field>
        {can.see.budget && (
          <Field label={`Position budget per position (${po.currency})`} error={errors.positionBudget}
            hint="What we pay for each position on this line after our margin. New hires on the line get it by default.">
            <input type="number" min="0" step="0.01" className={`input ${errors.positionBudget ? 'input-error' : ''}`} placeholder="Not set yet"
              value={f.positionBudget ?? ''} onChange={set('positionBudget')} />
            {editing && <BudgetSuggestions list={lineSuggestions[line.id]} value={f.positionBudget} currency={po.currency}
              onPick={(v) => setF((x) => ({ ...x, positionBudget: v }))} />}
          </Field>
        )}
        <div className="rounded-xl bg-slate-50 p-3 text-sm sm:col-span-2 dark:bg-slate-800/50">
          <p className="label">Line subtotal (calculated)</p>
          <p className="tabular-nums">
            <b>{plainAmount(Number(f.monthlyRate || 0) * Number(f.headcount || 0))}</b>/mo
            <span className="text-slate-500"> = {plainAmount(Number(f.monthlyRate || 0))} × {fmtHc(f.headcount)} headcount</span>
          </p>
          <p className="tabular-nums">
            <b>{plainAmount(lineBudgetOf(f.monthlyRate, f.headcount, poMonthsOf(po)))}</b> {po.currency} budget
            <span className="text-slate-500"> = rate × {lineUnits(f.headcount, poMonthsOf(po))} units ({fmtHc(f.headcount)} × {poMonthsOf(po)} PO months)</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">Set by the line rate and headcount. People on the line may be billed less; that doesn't change the subtotal.</p>
        </div>
      </div>
      {rateChanged && (
        <div className="mt-4 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
          <Toggle checked={!!f.applyRateToCurrent} onChange={(v) => setF({ ...f, applyRateToCurrent: v })}
            label="Also apply the new rate to current employees on this line"
            description="Otherwise only new hires get it. Invoices follow each person's rate; the line budget (PO subtotal) stays as entered above. Issued invoices never change." />
          {f.applyRateToCurrent && (
            <Field label="New rate starts on" className="mt-3" error={errors.applyRateFrom}
              hint={f.applyRateFrom ? `Old rate is billed until the day before, the new rate from ${fmtDate(f.applyRateFrom)}.` : 'Leave empty to correct the rate for their whole current period.'}>
              <input type="date" className="input sm:w-56" value={f.applyRateFrom || ''} onChange={set('applyRateFrom')} />
            </Field>
          )}
        </div>
      )}
    </Modal>
  )
}

/** client: opened inside a client's page (projects holds only its projects). */
export function NewPoModal({ open, onClose, projects, onCreated, client }) {
  const toast = useToast()
  const { can } = useAuth()
  const { byId: clientById } = useClients()
  const [form, setForm] = useState({ poNumber: '', projectId: '', startDate: '', endDate: '', currency: 'EGP', spocName: '', spocEmail: '' })
  const [lines, setLines] = useState([{ ...blankLine(), lineNumber: '10' }])
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) setForm((f) => (f.poNumber ? f : { ...f, currency: 'EGP' })) }, [open])

  const months = useMemo(() => {
    if (!form.startDate || !form.endDate) return 0
    const [ys, ms] = form.startDate.split('-').map(Number)
    const [ye, me] = form.endDate.split('-').map(Number)
    return Math.max(0, (ye - ys) * 12 + (me - ms) + 1)
  }, [form.startDate, form.endDate])

  const setLine = (i, k, v) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const total = lines.reduce((s, l) => s + lineBudgetOf(l.monthlyRate, l.headcount, months), 0)

  // ---- read a PO file (Ariba .htm/.pdf, Excel/CSV) into the form
  const [importOpen, setImportOpen] = useState(false)
  const [files, setFiles] = useState([])
  const [instructions, setInstructions] = useState('')
  const [mapping, setMapping] = useState({ description: 'description', headcount: 'months', skip: '' })
  const [parsing, setParsing] = useState(false)
  const [parsed, setParsed] = useState(null)
  const [existing, setExisting] = useState(null) // {po, parsed}: the file is for a PO we already have
  const [created, setCreated] = useState(null) // the new PO, for the position-budget step
  // lines read from a Qty follow the PO period: headcount = Qty ÷ PO months
  useEffect(() => {
    if (!months) return
    setLines((ls) => ls.map((l) => (l.qtyDriven && l.qty !== undefined && l.qty !== '' ? { ...l, headcount: String(Number((Number(l.qty) / months).toFixed(6))) } : l)))
  }, [months])
  // the mapping choices become instructions, before the typed ones (so typed ones win)
  const allInstructions = () => [
    mapping.description === 'part' ? 'description = part' : '',
    mapping.headcount === 'qty' ? 'headcount = qty' : '',
    mapping.skip.trim() ? `skip lines ${mapping.skip.trim()}` : '',
    instructions,
  ].filter((s) => s && s.trim()).join('\n')

  // read every file; files for the same PO are combined (a later file's line replaces the same line number)
  const readFiles = async () => {
    const all = []
    for (const f of files) {
      const fd = new FormData()
      fd.append('file', f)
      const ins = allInstructions()
      if (ins) fd.append('instructions', ins)
      all.push(await api.form('/api/purchase-orders/parse-file', fd))
    }
    const numbers = [...new Set(all.map((r) => (r.poNumber || '').toUpperCase()).filter(Boolean))]
    if (numbers.length > 1) throw new Error(`The files are for different POs (${numbers.join(', ')}). Read the files of one PO at a time.`)
    const pick = (k) => all.map((r) => r[k]).find((v) => v != null && v !== '')
    const byLine = new Map()
    all.forEach((r) => r.lines.forEach((l) => byLine.set(String(l.lineNumber).trim().toUpperCase(), l)))
    const lines = [...byLine.values()].sort((a, b) => (Number(a.lineNumber) - Number(b.lineNumber)) || String(a.lineNumber).localeCompare(String(b.lineNumber)))
    return {
      fileName: all.map((r) => r.fileName).join(', '), format: [...new Set(all.map((r) => r.format))].join(' + '),
      poNumber: pick('poNumber'), currency: pick('currency'), startDate: pick('startDate'), endDate: pick('endDate'), months: pick('months'),
      projectName: pick('projectName'), spocName: pick('spocName'), spocEmail: pick('spocEmail'), total: all.length === 1 ? all[0].total : null,
      linesTotal: lines.reduce((s, l) => s + Number(l.subtotal ?? (l.qty != null && l.unitPrice != null ? l.qty * l.unitPrice : 0)), 0),
      lines, applied: [...new Set(all.flatMap((r) => r.applied))],
      // with several files, only the warnings that still apply to the combined result
      warnings: [...new Set(all.flatMap((r) => r.warnings.filter((w) => all.length === 1 || !/PO number|no PO period|lines add up/i.test(w))))],
    }
  }

  const readFile = async () => {
    if (!files.length) return
    setParsing(true)
    try {
      const r = await readFiles()
      // a PO we already have: offer to update it (with a preview) instead of creating a duplicate
      if (r.poNumber) {
        const list = await api.get('/api/purchase-orders')
        const found = list.find((p) => p.poNumber.toUpperCase() === r.poNumber.toUpperCase())
        if (found) { setExisting({ po: found, parsed: r }); return }
      }
      const wanted = (r.projectName || '').toLowerCase()
      const project = wanted ? projects.find((p) => p.name.toLowerCase() === wanted) || projects.find((p) => p.name.toLowerCase().includes(wanted)) : null
      setForm((f) => ({
        ...f,
        poNumber: r.poNumber ?? f.poNumber, currency: r.currency ?? f.currency,
        startDate: r.startDate ?? f.startDate, endDate: r.endDate ?? f.endDate,
        spocName: r.spocName ?? f.spocName, spocEmail: r.spocEmail ?? f.spocEmail,
        projectId: project ? String(project.id) : f.projectId,
      }))
      if (r.lines.length) setLines(r.lines.map((l) => ({
        lineNumber: l.lineNumber, description: l.description || l.partNumber || '', monthlyRate: l.unitPrice == null ? '' : String(l.unitPrice),
        headcount: l.headcount == null ? '' : String(l.headcount), allocatedAmount: '',
        qty: l.qty == null ? undefined : String(l.qty),
        qtyDriven: l.qty != null && (l.headcount == null || (r.months && Math.abs(Number(l.headcount) - Number(l.qty) / r.months) < 1e-5)),
      })))
      setParsed({ ...r, projectMatched: project?.name, isNew: true })
      toast.success(r.poNumber ? `New PO ${r.poNumber}` : 'File read', `${r.lines.length} line(s) mapped. Check the fields, then create the PO.`)
    } catch (e) { toast.error('Could not read the file', errorText(e)) } finally { setParsing(false) }
  }

  const submit = async () => {
    setSaving(true)
    try {
      const r = await api.post('/api/purchase-orders', {
        ...form,
        projectId: form.projectId ? Number(form.projectId) : null,
        lineItems: lines.map((l) => ({
          lineNumber: l.lineNumber, description: l.description, monthlyRate: Number(l.monthlyRate),
          headcount: Number(l.headcount), allocatedAmount: l.allocatedAmount === '' ? null : Number(l.allocatedAmount),
        })),
      })
      toast.success('Purchase order created', `${form.poNumber.toUpperCase()} with ${lines.length} line item(s)`)
      setForm({ poNumber: '', projectId: '', startDate: '', endDate: '', currency: 'EGP', spocName: '', spocEmail: '' })
      setLines([{ ...blankLine(), lineNumber: '10' }]); setErrors({})
      setParsed(null); setFiles([]); setInstructions(''); setImportOpen(false)
      onCreated()
      if (can.see.budget) setCreated(r) // next: position budget per line
      else onClose()
    } catch (e) {
      setErrors(e.fieldErrors || {})
      toast.error('Could not create PO', Object.values(e.fieldErrors || {})[0] || e.message)
    } finally { setSaving(false) }
  }

  if (open && created) {
    return <PositionBudgetsModal po={created} justCreated onClose={() => { setCreated(null); onClose() }} onSaved={onCreated} />
  }
  if (open && existing) {
    return <PoFileUpdate po={existing.po} parsed={existing.parsed} qtyIsHeadcount={mapping.headcount === 'qty'}
      onBack={() => setExisting(null)} onClose={() => { setExisting(null); onClose() }}
      onDone={() => { setExisting(null); setFiles([]); setParsed(null); setImportOpen(false); onCreated(); onClose() }} />
  }

  return (
    <Modal open={open} onClose={onClose} title="New purchase order" width="max-w-3xl"
      footer={<>
        <span className="mr-auto self-center text-sm text-slate-500">Total PO value: <b className="text-slate-900 dark:text-slate-100">{money(total, form.currency)}</b></span>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={saving} onClick={submit}>Create PO</button>
      </>}>
      <div className="mb-5 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/50 p-3 dark:border-indigo-500/40 dark:bg-indigo-500/5">
        <button type="button" className="flex w-full items-center gap-2 text-left text-sm font-semibold text-indigo-700 dark:text-indigo-300" onClick={() => setImportOpen((o) => !o)} aria-expanded={importOpen}>
          {importOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          <FileUp className="h-4 w-4" />Fill from PO files
          <span className="font-normal text-slate-500">Ariba PO (.htm / .pdf) or Excel / CSV line list · an existing PO is updated instead</span>
        </button>
        {importOpen && (
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="PO file(s)" required hint="Pick several files of the same PO to read them together.">
                <input type="file" multiple className="input py-1.5 text-sm" accept=".htm,.html,.pdf,.xlsx,.xls,.csv,.txt"
                  onChange={(e) => { setFiles([...(e.target.files || [])]); setParsed(null) }} />
                {files.length > 1 && <p className="mt-1 text-xs text-slate-500">{files.length} files: {files.map((f) => f.name).join(', ')}</p>}
              </Field>
              <Field label="Instructions (optional)" hint="One per line. They override the options below.">
                <textarea rows={3} className="input font-mono text-xs" value={instructions} onChange={(e) => setInstructions(e.target.value)}
                  placeholder={'months 9\nstart 2026-04-01\nproject E-Shop'} />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Line description from">
                <select className="input text-sm" value={mapping.description} onChange={(e) => setMapping({ ...mapping, description: e.target.value })}>
                  <option value="description">The line's description text</option>
                  <option value="part">The Part # / code</option>
                </select>
              </Field>
              <Field label="Headcount from">
                <select className="input text-sm" value={mapping.headcount} onChange={(e) => setMapping({ ...mapping, headcount: e.target.value })}>
                  <option value="months">Qty ÷ PO months</option>
                  <option value="qty">Qty is the headcount</option>
                </select>
              </Field>
              <Field label="Skip lines (optional)">
                <input className="input text-sm" placeholder="e.g. 5, 7-9" value={mapping.skip} onChange={(e) => setMapping({ ...mapping, skip: e.target.value })} />
              </Field>
            </div>
            <details className="text-xs text-slate-600 dark:text-slate-400">
              <summary className="cursor-pointer font-medium">What instructions can I use?</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                <li><code>months 9</code>: PO period length. Headcount = Qty ÷ months.</li>
                <li><code>start 2026-04-01</code>, <code>end 2026-12-31</code>: PO dates (also <code>1 Apr 2026</code> or <code>01/04/2026</code>).</li>
                <li><code>po 1600492771</code>, <code>currency EGP</code>, <code>project E-Shop</code>, <code>spoc Mostafa Hassan</code>, <code>spoc email name@company.com</code></li>
                <li><code>skip line 5</code>, <code>skip lines 5,7-9</code>, <code>only lines 1-10</code></li>
                <li><code>description = part</code> (use the Part # / code) or <code>description = description</code> (the line's description text, default)</li>
                <li><code>headcount = qty</code>: the Qty already is the headcount (don't divide by months).</li>
              </ul>
              <p className="mt-1">The files are read on this server; nothing is sent anywhere else. If the PO number already exists you get a preview of the
                changes to that PO; otherwise the whole PO is filled in below. Nothing is saved until you confirm.</p>
            </details>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={!files.length || parsing} onClick={readFile}>{parsing ? 'Reading…' : files.length > 1 ? `Read ${files.length} files` : 'Read file'}</button>
              {parsed && <span className="text-xs text-emerald-700 dark:text-emerald-400">Read {parsed.fileName} ({parsed.format}): {parsed.lines.length} line(s){parsed.total != null ? `, PO total ${plainAmount(parsed.total)} ${parsed.currency || ''}` : ''}
                {parsed.isNew && parsed.poNumber && <> · <b>{parsed.poNumber}</b> is a new PO: everything is filled in below, check it and press Create PO.</>}</span>}
            </div>
            {parsed && (parsed.applied.length > 0 || parsed.warnings.length > 0 || parsed.projectName) && (
              <div className="space-y-1 text-xs">
                {parsed.applied.length > 0 && <p className="text-slate-600 dark:text-slate-400"><b>Instructions applied:</b> {parsed.applied.join(' · ')}</p>}
                {parsed.projectName && !parsed.projectMatched && <p className="text-amber-700 dark:text-amber-300">No project named "{parsed.projectName}". Pick the project below.</p>}
                {parsed.warnings.map((w, i) => <p key={i} className="text-amber-700 dark:text-amber-300">⚠ {w}</p>)}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="PO number" required error={errors.poNumber}><input className={`input ${errors.poNumber ? 'input-error' : ''}`} placeholder="PO-2027-001" value={form.poNumber} onChange={(e) => setForm({ ...form, poNumber: e.target.value })} /></Field>
        <Field label="Project" required error={errors.projectId} hint={client && !projects.length ? `${client.name} has no projects yet: add one in its Projects tab first.` : undefined}>
          <select className={`input ${errors.projectId ? 'input-error' : ''}`} value={form.projectId} onChange={(e) => {
            // the project's SPOC is the starting point when none is entered yet
            const p = projects.find((x) => String(x.id) === e.target.value)
            // and its client's default currency
            const cur = p?.clientId ? clientById.get(String(p.clientId))?.defaultCurrency : null
            setForm({ ...form, projectId: e.target.value, ...(cur ? { currency: cur } : {}), ...(!form.spocName && p?.spocName ? { spocName: p.spocName, spocEmail: p.spocEmail || '' } : {}) })
          }}>
            <option value="">Select a project…</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <PoPeriodFields start={form.startDate} end={form.endDate} errors={errors} onChange={(p) => setForm((f) => ({ ...f, ...p }))} />
        <Field label="Currency"><input className="input" maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} /></Field>
        <SpocFields clientId={projects.find((p) => String(p.id) === String(form.projectId))?.clientId ?? client?.id} name={form.spocName} email={form.spocEmail} errors={errors}
          onChange={(k, v) => setForm((f) => ({ ...f, [k]: v }))} />
      </div>
      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <p className="label mb-0">Line items</p>
          {errors.lineItems && <p className="text-xs text-rose-600">{errors.lineItems}</p>}
          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setLines((l) => [...l, { ...blankLine(), lineNumber: String((l.length + 1) * 10) }])}><Plus className="h-3 w-3" />Add line</button>
        </div>
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-6 gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-12 sm:border-0 sm:p-0 dark:border-slate-800">
              <input className="input col-span-2" placeholder="Line #" value={l.lineNumber} onChange={(e) => setLine(i, 'lineNumber', e.target.value)} />
              <input className="input col-span-4 sm:col-span-3" placeholder="Role / description" value={l.description} onChange={(e) => setLine(i, 'description', e.target.value)} />
              <input className="input col-span-2" type="number" min="0" placeholder="Rate/mo" value={l.monthlyRate} onChange={(e) => setLine(i, 'monthlyRate', e.target.value)} />
              <input className="input col-span-2 px-2 sm:col-span-1" type="number" min="0" step="any" placeholder="Qty" title={months ? `PO Qty (units): headcount = Qty ÷ ${months} months` : 'PO Qty (set the PO dates first)'}
                disabled={!months} value={l.qty ?? (months ? lineUnits(l.headcount, months) : '')}
                onChange={(e) => { const q = e.target.value; setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: q, qtyDriven: true, headcount: q === '' ? '' : String(Number((Number(q) / months).toFixed(6))) } : x))) }} />
              <input className="input col-span-2 px-2 sm:col-span-1" type="number" min="0" step="any" placeholder="Headcount" title="Headcount (decimals allowed)" value={l.headcount}
                onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, headcount: e.target.value, qty: undefined, qtyDriven: false } : x)))} />
              <div className="col-span-5 flex flex-col justify-center text-xs tabular-nums text-slate-500 sm:col-span-2 sm:text-right" title="Rate × headcount × PO months">
                <span className="font-semibold text-slate-700 dark:text-slate-200">{plainAmount(lineBudgetOf(l.monthlyRate, l.headcount, months))}</span>
                <span>budget</span>
              </div>
              <button className="btn-ghost col-span-1 px-0" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">Each line's budget is its monthly rate × headcount × PO months; the PO value is the sum of the lines. Enter the PO Qty (units) to set headcount = Qty ÷ PO months (decimals allowed).</p>
      </div>
    </Modal>
  )
}

/** Known SPOC names (from all POs and projects) for suggestions while typing. */
/** SPOC names already in use; clientId given = only those on that client's projects and POs. */
export function useSpocNames(clientId) {
  const [rows, setRows] = useState([])
  useEffect(() => {
    Promise.all([api.get('/api/purchase-orders'), api.get('/api/projects').catch(() => [])])
      .then(([list, prj]) => setRows([...list, ...prj].filter((p) => p.spocName)))
      .catch(() => {})
  }, [])
  return useMemo(() => [...new Set(rows.filter((p) => !clientId || String(p.clientId) === String(clientId)).map((p) => p.spocName))]
    .sort((a, b) => a.localeCompare(b)), [rows, clientId])
}

/** SPOC name + email inputs, with suggestions so the same person is typed the same way. */
/** Merge two POs: every line of the second (with its people, vacancies and rewards) moves into the first. */
export function MergePoModal({ open, onClose, pos, onDone }) {
  const toast = useToast()
  const [keepId, setKeepId] = useState('')
  const [goneId, setGoneId] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setKeepId(''); setGoneId(''); setConfirm(false) } }, [open])
  if (!open) return null
  const sorted = [...pos].sort((a, b) => a.poNumber.localeCompare(b.poNumber))
  const keep = pos.find((p) => String(p.id) === keepId), gone = pos.find((p) => String(p.id) === goneId)
  const clash = keep && gone ? gone.lineItems.filter((l) => keep.lineItems.some((k) => k.lineNumber === l.lineNumber)).map((l) => l.lineNumber) : []
  const problem = keep && gone && (keep.id === gone.id ? 'Choose two different POs.'
    : (keep.clientId ?? null) !== (gone.clientId ?? null) ? `${gone.poNumber} belongs to ${gone.clientName || 'no client'} and ${keep.poNumber} to ${keep.clientName || 'no client'}: POs of different clients can't be merged.`
    : keep.currency !== gone.currency ? `Different currencies (${keep.currency} and ${gone.currency}) can't be merged.` : null)
  const start = keep && gone ? (keep.startDate < gone.startDate ? keep.startDate : gone.startDate) : null
  const end = keep && gone ? (keep.endDate > gone.endDate ? keep.endDate : gone.endDate) : null
  const option = (p) => <option key={p.id} value={p.id}>{p.poNumber} · {p.projectName} · {p.lineItems.length} line{p.lineItems.length === 1 ? '' : 's'} · {p.status.toLowerCase()}</option>
  const run = async () => {
    setBusy(true)
    try {
      const r = await api.post('/api/purchase-orders/merge', { keepId: keep.id, removeId: gone.id })
      toast.success('POs merged', `${r.removed} → ${r.kept}: ${r.details.join('; ')}`)
      onDone(); onClose()
    } catch (e) { toast.error('Could not merge', errorText(e)); setConfirm(false) } finally { setBusy(false) }
  }
  return (
    <>
      <Modal open={!confirm} onClose={onClose} title="Merge two purchase orders" width="max-w-2xl"
        footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!keep || !gone || !!problem} onClick={() => setConfirm(true)}>Merge…</button></>}>
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">Every line of the second PO moves into the first, with the people, vacancies and rewards on it. The second PO is then deleted.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="PO to keep" required><select className="input" value={keepId} onChange={(e) => setKeepId(e.target.value)}><option value="">Choose…</option>{sorted.map(option)}</select></Field>
            <Field label="PO to merge in (then deleted)" required><select className="input" value={goneId} onChange={(e) => setGoneId(e.target.value)}><option value="">Choose…</option>{sorted.filter((p) => (!keep || (p.clientId ?? null) === (keep.clientId ?? null)) && String(p.id) !== keepId).map(option)}</select></Field>
          </div>
          {problem && <p className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-500/10 dark:text-rose-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{problem}</p>}
          {keep && gone && !problem && (
            <ul className="list-disc space-y-1 rounded-lg bg-slate-50 p-3 pl-8 text-sm dark:bg-slate-800/60">
              <li>{gone.lineItems.length} line{gone.lineItems.length === 1 ? '' : 's'} move from <b>{gone.poNumber}</b> to <b>{keep.poNumber}</b>.</li>
              {clash.length > 0 && <li>Line number{clash.length === 1 ? '' : 's'} {clash.join(', ')} already exist{clash.length === 1 ? 's' : ''} on {keep.poNumber}: {clash.length === 1 ? 'it gets' : 'they get'} the next free number.</li>}
              <li>The period becomes <b>{fmtDate(start)} → {fmtDate(end)}</b>; line budgets are recalculated for it.</li>
              {keep.projectId !== gone.projectId && <li>Different projects: people and positions from {gone.poNumber} stay under <b>{gone.projectName}</b>.</li>}
              <li>Refused if {gone.poNumber} is on an issued invoice (merge the other way round instead).</li>
            </ul>
          )}
        </div>
      </Modal>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={run} busy={busy} title="Merge and delete?" confirmLabel="Merge POs" requireText={gone?.poNumber}>
        <p><b>{gone?.poNumber}</b> is merged into <b>{keep?.poNumber}</b> and then deleted. This can't be undone from the app.</p>
      </ConfirmDialog>
    </>
  )
}

// ---- PO period: start + duration -> end date (and the other way round)

export function SpocFields({ name, email, errors, onChange, clientId, hint = 'Client contact responsible for this PO (optional)' }) {
  const names = useSpocNames(clientId)
  return (
    <>
      <Field label="Client SPOC" hint={hint} error={errors.spocName}>
        <input className="input" list="spoc-names" maxLength={150} value={name || ''} onChange={(e) => onChange('spocName', e.target.value)} placeholder="e.g. Mostafa Abotalb" />
        <datalist id="spoc-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      </Field>
      <Field label="SPOC email" hint="Optional" error={errors.spocEmail}>
        <input type="email" className={`input ${errors.spocEmail ? 'input-error' : ''}`} maxLength={200} value={email || ''} onChange={(e) => onChange('spocEmail', e.target.value)} />
      </Field>
    </>
  )
}
