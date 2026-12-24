// Open positions (vacancies) opened by hand: on a PO line, or on a project before its PO arrives ("PO missing").
// Used by Projects, Purchase orders, the vacancies list and the action center.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, FileWarning, Link2, Plus, Trash2, UserPlus } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money, plainAmount, posId } from '../format'
import { PositionBudget } from './PositionBudget'
import { Field, IconButton, Modal } from './ui'
import { DeleteVacancyDialog } from './VacancyEdit'
import { TeamInput } from './Teams'
import { SeniorityInput, levelInTitle } from './Seniority'
import { useClients } from './Clients'

/** Amber "PO missing" tag for positions waiting for their PO. */
export function PoMissingBadge({ className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-800 ring-1 ring-inset ring-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300 ${className}`}
      title="Opened before its PO arrived. Assign a PO line to hire and bill on it.">
      <FileWarning className="h-3 w-3" />PO missing
    </span>
  )
}

/** Projects + active POs with their lines, for the pickers. */
export function usePickData(open) {
  const { version } = useSystem()
  const [projects, setProjects] = useState([])
  const [pos, setPos] = useState([])
  useEffect(() => {
    if (!open) return
    Promise.all([api.get('/api/projects'), api.get('/api/purchase-orders')])
      .then(([p, o]) => { setProjects(p); setPos(o.filter((x) => x.status === 'ACTIVE')) })
      .catch(() => {})
  }, [open, version])
  return { projects, pos }
}

const onProject = (po, id) => po.projectId === Number(id) || (po.sharedProjectIds || []).includes(Number(id))

/**
 * PO -> line picker. Only POs of the project's client are offered (the project's own first); lines without a free slot
 * are disabled. With no project picked yet, every active PO is listed under its client.
 */
export function PoLinePicker({ pos, projectId, poId, lineId, onPo, onLine, allowNone, errors }) {
  const { clientOf } = useClients()
  const projClient = projectId ? clientOf(projectId) : null
  const mine = projectId ? pos.filter((p) => (p.clientId ?? null) === projClient) : pos
  const own = projectId ? mine.filter((p) => onProject(p, projectId)) : []
  const other = projectId ? mine.filter((p) => !onProject(p, projectId)) : []
  const byClient = projectId ? [] : [...new Set(pos.map((p) => p.clientName || 'No client'))].sort().map((c) => [c, pos.filter((p) => (p.clientName || 'No client') === c)])
  const po = pos.find((p) => String(p.id) === String(poId))
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="PO number" error={errors?.poId} hint={allowNone && !poId ? 'No PO yet? Leave it: the position is marked "PO missing" until you assign one.' : undefined}>
        <select className="input" value={poId} onChange={(e) => onPo(e.target.value)}>
          <option value="">{allowNone ? 'No PO yet (add it later)' : 'Choose a PO…'}</option>
          {byClient.map(([c, list]) => <optgroup key={c} label={c}>{list.map((p) => <option key={p.id} value={p.id}>{p.poNumber} · {p.projectName}</option>)}</optgroup>)}
          {own.length > 0 && <optgroup label="This project">
            {own.map((p) => <option key={p.id} value={p.id}>{p.poNumber}{p.projectId !== Number(projectId) && projectId ? ` (shared · ${p.projectName})` : ''}</option>)}
          </optgroup>}
          {other.length > 0 && <optgroup label={`Other projects of ${other[0].clientName || 'no client'}`}>
            {other.map((p) => <option key={p.id} value={p.id}>{p.poNumber} · {p.projectName}</option>)}
          </optgroup>}
        </select>
      </Field>
      <Field label="PO line" error={errors?.lineItemId}>
        <select className="input" value={lineId} disabled={!po} onChange={(e) => onLine(e.target.value, po?.lineItems.find((l) => String(l.id) === e.target.value))}>
          <option value="">{po ? 'Choose a line…' : 'Pick a PO first'}</option>
          {[...(po?.lineItems || [])].sort((a, b) => String(a.lineNumber).localeCompare(String(b.lineNumber), undefined, { numeric: true })).map((l) => (
            <option key={l.id} value={l.id} disabled={l.availableSlots <= 0}>
              Line {l.lineNumber} · {l.description}{l.availableSlots > 0 ? ` · ${l.availableSlots} free` : ' · full'}
            </option>
          ))}
        </select>
      </Field>
    </div>
  )
}

/**
 * Open a position. projectId / poId / lineItemId pre-fill the form (from a project or a PO line).
 * The PO is optional: a position can be opened as soon as the client asks for it.
 */
/** client: opened inside a client's page - only its projects are offered (also when opened from one of its PO lines). */
export function PositionModal({ open, onClose, onSaved, projectId: presetProject, poId: presetPo, lineItemId: presetLine, client }) {
  const toast = useToast()
  const { can } = useAuth()
  const { refresh } = useSystem()
  const { projects: allProjects, pos: allPos } = usePickData(open)
  // the client in scope: the page's, else the pre-filled PO's (undefined = any)
  const scope = client ? client.id : presetPo ? allPos.find((p) => String(p.id) === String(presetPo))?.clientId ?? undefined : undefined
  const projects = scope === undefined ? allProjects : allProjects.filter((p) => (p.clientId ?? null) === (scope ?? null))
  // also before a project is picked, and when the client has no project or PO yet
  const pos = useMemo(() => (scope === undefined ? allPos : allPos.filter((p) => (p.clientId ?? null) === (scope ?? null))), [allPos, scope])
  const blank = { projectId: '', role: '', poId: '', lineItemId: '', monthlyRate: '', availableFrom: '', positionBudget: '', notes: '', team: '', seniority: '' }
  const [f, setF] = useState(blank)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [dup, setDup] = useState(null) // the chosen line already has an open vacancy: ask before opening another
  const set = (k, v) => { setDup(null); setF((s) => ({ ...s, [k]: v })) }

  useEffect(() => {
    if (open) { setF({ ...blank, projectId: presetProject ? String(presetProject) : '', poId: presetPo ? String(presetPo) : '', lineItemId: presetLine ? String(presetLine) : '' }); setErrors({}); setDup(null) }
  }, [open]) // eslint-disable-line
  // pre-filled line: take its rate, budget and title once the POs are loaded
  useEffect(() => {
    if (!open || !presetLine || !pos.length) return
    const po = pos.find((p) => String(p.id) === String(presetPo))
    const li = po?.lineItems.find((l) => String(l.id) === String(presetLine))
    if (li) setF((s) => ({ ...s, projectId: s.projectId || String(po.projectId), monthlyRate: s.monthlyRate || String(li.monthlyRate),
      ...lineBudgetFor(s, li), role: s.role || li.description }))
  }, [open, pos]) // eslint-disable-line

  // the line's budget is filled in until one is typed; another line then brings its own
  const lineBudgetFor = (s, li) => {
    if (s.positionBudget !== '' && s.positionBudget !== s.autoBudget) return {}
    const next = li?.positionBudget != null ? String(li.positionBudget) : ''
    return { positionBudget: next, autoBudget: next }
  }
  const pickLine = (id, li) => setDup(null) || setF((s) => ({ ...s, lineItemId: id, monthlyRate: li ? String(li.monthlyRate) : s.monthlyRate,
    ...lineBudgetFor(s, li), role: s.role || li?.description || '' }))
  const noPo = !f.lineItemId

  const save = async (allowDuplicate = false) => {
    const e = {}
    if (!f.projectId) e.projectId = 'Choose the project'
    if (!f.role.trim()) e.role = 'Job title is required'
    if (f.poId && !f.lineItemId) e.lineItemId = 'Choose the PO line, or set the PO back to "No PO yet"'
    setErrors(e)
    if (Object.keys(e).length) return
    setSaving(true)
    try {
      const v = await api.post('/api/vacancies', {
        projectId: Number(f.projectId), role: f.role.trim(), lineItemId: f.lineItemId ? Number(f.lineItemId) : null,
        monthlyRate: f.monthlyRate === '' ? null : Number(f.monthlyRate), availableFrom: f.availableFrom || null,
        positionBudget: f.positionBudget === '' ? null : Number(f.positionBudget), notes: f.notes || null,
        team: f.team.trim() || null, seniority: f.seniority.trim() || null, allowDuplicate,
      })
      toast.success('Position opened', v.poMissing ? `${v.role} · ${v.projectName} · PO missing: you'll be reminded until a PO is assigned` : `${v.role} · PO ${v.poNumber} line ${v.lineNumber}`)
      setDup(null); onClose(); onSaved?.(v); refresh()
    } catch (err) {
      if (err.fieldErrors?.duplicateVacancy) { setDup(err.fieldErrors.duplicateVacancy); return }
      setErrors(err.fieldErrors || {}); toast.error('Could not open position', errorText(err))
    } finally { setSaving(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="Open a position" width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        {dup
          ? <button className="btn-primary" disabled={saving} onClick={() => save(true)}><Plus className="h-4 w-4" />{saving ? 'Saving…' : 'Open another anyway'}</button>
          : <button className="btn-primary" disabled={saving} onClick={() => save()}><Plus className="h-4 w-4" />{saving ? 'Saving…' : 'Open position'}</button>}</>}>
      <div className="space-y-4">
        {dup && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{dup} If that vacancy already covers this need, cancel and fill it instead.</span>
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Project" required error={errors.projectId} hint={client && allProjects.length > 0 && projects.length === 0 ? `${client.name} has no projects yet: add one with New project first.` : undefined}>
            <select className="input" value={f.projectId} onChange={(e) => setF((s) => ({ ...s, projectId: e.target.value, poId: '', lineItemId: '' }))}>
              <option value="">Choose a project…</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Job title" required error={errors.role}>
            <input className="input" value={f.role} maxLength={150} placeholder="e.g. QA Engineer" onChange={(e) => set('role', e.target.value)} />
          </Field>
          <Field label="Seniority" error={errors.seniority} hint={levelInTitle(f.role) ? `Empty: ${levelInTitle(f.role)}, from the title` : 'Whoever is hired for it comes in at this level'}>
            <SeniorityInput value={f.seniority} onChange={(v) => set('seniority', v)} />
          </Field>
          {can.teams && (
            <Field label="Team" error={errors.team} hint="Optional">
              <TeamInput value={f.team} onChange={(v) => set('team', v)} id="position-team-names" />
            </Field>
          )}
        </div>
        <PoLinePicker pos={pos} projectId={f.projectId} poId={f.poId} lineId={f.lineItemId} allowNone errors={errors}
          onPo={(v) => setF((s) => ({ ...s, poId: v, lineItemId: '', ...lineBudgetFor(s, null) }))} onLine={pickLine} />
        {noPo && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>Without a PO the position is marked <b>PO missing</b>: it shows on the project and the Purchase orders page, and the bell reminds
            you until a PO line is assigned. Nobody can be hired onto it before that.</span>
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Monthly rate" error={errors.monthlyRate} hint={noPo ? 'Optional until the PO arrives' : 'From the PO line; change if different'}>
            <input type="number" min="0" step="0.01" className="input" value={f.monthlyRate} onChange={(e) => set('monthlyRate', e.target.value)} />
          </Field>
          {can.see.budget && (
            <Field label="Position budget" error={errors.positionBudget} hint={noPo ? 'Can be set now: when the PO arrives you keep it or change it' : 'Taken from the PO line when it has one; change if different'}>
              <input type="number" min="0" step="0.01" className="input" value={f.positionBudget} onChange={(e) => set('positionBudget', e.target.value)} />
            </Field>
          )}
          <Field label="Needed from" error={errors.availableFrom} hint="Optional">
            <input type="date" className="input" value={f.availableFrom} onChange={(e) => set('availableFrom', e.target.value)} />
          </Field>
        </div>
        <Field label="Notes" error={errors.notes} hint="e.g. who asked for it, interview stage, expected PO date">
          <textarea className="input" rows={2} maxLength={500} value={f.notes} onChange={(e) => set('notes', e.target.value)} />
        </Field>
      </div>
    </Modal>
  )
}

/** Put a "PO missing" position on a PO line once the PO has arrived. */
export function AssignPoModal({ vacancy, onClose, onSaved }) {
  const toast = useToast()
  const { can } = useAuth()
  const { refresh } = useSystem()
  const open = !!vacancy
  const { pos } = usePickData(open)
  const [poId, setPoId] = useState('')
  const [lineId, setLineId] = useState('')
  const [rate, setRate] = useState('')
  const [budget, setBudget] = useState('')
  const [autoBudget, setAutoBudget] = useState('')   // what the chosen line filled in, replaced by the next line's unless it was changed
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) { setPoId(''); setLineId(''); setRate(vacancy.monthlyRate != null ? String(vacancy.monthlyRate) : ''); setBudget(vacancy.positionBudget != null ? String(vacancy.positionBudget) : ''); setAutoBudget(''); setErrors({}) } }, [open]) // eslint-disable-line
  // someone already works on it without a PO: from now on they are billed the line's own price, not the temporary one
  const hired = vacancy?.filledByName
  const po = pos.find((p) => String(p.id) === String(poId))
  const line = po?.lineItems.find((l) => String(l.id) === String(lineId))
  // the position keeps its budget; with none, the line's is used. Either can be changed here (someone already hired has their own)
  const ownBudget = vacancy?.positionBudget ?? null, lineBudget = line?.positionBudget ?? null
  const pickBudget = can.see.budget && !hired
  const fromLine = (li) => {
    if (ownBudget != null || (budget !== '' && budget !== autoBudget)) return
    const next = li?.positionBudget != null ? String(li.positionBudget) : ''
    setBudget(next); setAutoBudget(next)
  }
  // only one PO on the project: pick it
  const own = useMemo(() => (open && vacancy.projectId ? pos.filter((p) => onProject(p, vacancy.projectId)) : []), [pos, open]) // eslint-disable-line
  useEffect(() => { if (own.length === 1 && !poId) setPoId(String(own[0].id)) }, [own]) // eslint-disable-line

  const save = async () => {
    if (!lineId) { setErrors({ lineItemId: 'Choose the PO line' }); return }
    setSaving(true)
    try {
      const v = await api.put(`/api/vacancies/${vacancy.vacancyId ?? vacancy.id}/po`, { lineItemId: Number(lineId), monthlyRate: hired || rate === '' ? null : Number(rate),
        positionBudget: !pickBudget || budget === '' ? null : Number(budget) })
      toast.success('PO assigned', `${v.role} · PO ${v.poNumber} line ${v.lineNumber}. ${hired ? `${hired} is on it now, at the line's price.` : 'You can now hire onto it.'}`)
      onClose(); onSaved?.(v); refresh()
    } catch (err) { setErrors(err.fieldErrors || {}); toast.error('Could not assign PO', errorText(err)) } finally { setSaving(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="Assign a PO to this position" width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={saving} onClick={save}><Link2 className="h-4 w-4" />{saving ? 'Saving…' : 'Assign PO'}</button></>}>
      {vacancy && (
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
            <p className="flex flex-wrap items-center gap-2 font-semibold">{vacancy.role} <PoMissingBadge /></p>
            <p className="mt-0.5 text-xs text-slate-500">{vacancy.projectName} · vacancy {posId(vacancy.vacancyId ?? vacancy.id)}{vacancy.availableFrom ? ` · needed from ${fmtDate(vacancy.availableFrom)}` : ''}</p>
          </div>
          {pos.length === 0
            ? <p className="text-sm text-slate-500">There are no active POs yet. Create the PO on the Purchase orders page first.</p>
            : <PoLinePicker pos={pos} projectId={vacancy.projectId} poId={poId} lineId={lineId} errors={errors}
                onPo={(v) => { setPoId(v); setLineId(''); fromLine(null) }} onLine={(id, li) => { setLineId(id); if (li && (rate === '' || vacancy.monthlyRate == null)) setRate(String(li.monthlyRate)); fromLine(li) }} />}
          {hired ? (line && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm dark:bg-white/[.04]">
              {line.monthlyRate != null && <p><b>{hired}</b> will be billed the line's price: <b className="tabular-nums">{plainAmount(line.monthlyRate)} / month</b>
                {vacancy.monthlyRate != null && Number(vacancy.monthlyRate) !== Number(line.monthlyRate) && <> instead of the temporary {plainAmount(vacancy.monthlyRate)}</>}.</p>}
              {vacancy.filledAt && po.startDate > vacancy.filledAt && (
                <p className="flex items-start gap-1.5 text-amber-700 dark:text-amber-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>They have worked since {fmtDate(vacancy.filledAt)}, but this PO starts on {fmtDate(po.startDate)}. The days before that can't be billed on it; they stay listed in Monthly Invoices as not covered by a PO.</span></p>
              )}
            </div>
          )) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Monthly rate" error={errors.monthlyRate} hint="Billed on this line from when someone fills the position">
                <input type="number" min="0" step="0.01" className="input" value={rate} onChange={(e) => setRate(e.target.value)} />
              </Field>
              {pickBudget && (
                <div>
                  <Field label="Position budget" error={errors.positionBudget}
                    hint={ownBudget != null ? (budget === '' ? `Empty: it keeps ${money(ownBudget, po?.currency)}` : Number(budget) === Number(ownBudget) ? "The position's own budget: keep it or change it" : `It was ${money(ownBudget, po?.currency)}`)
                      : lineBudget != null && (budget === '' || Number(budget) === Number(lineBudget)) ? (budget === '' ? `Empty: the line's ${money(lineBudget, po.currency)} is used` : 'From the PO line; change if different') : 'Optional'}>
                    <input type="number" min="0" step="0.01" className="input" value={budget} onChange={(e) => setBudget(e.target.value)} />
                  </Field>
                  {ownBudget != null && lineBudget != null && Number(ownBudget) !== Number(lineBudget) && (
                    <button type="button" className="mt-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      onClick={() => setBudget(String(Number(budget) === Number(lineBudget) ? ownBudget : lineBudget))}>
                      {Number(budget) === Number(lineBudget) ? `Keep the position's ${money(ownBudget, po.currency)}` : `Use the line's ${money(lineBudget, po.currency)}`}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

/**
 * Open positions of one project (or all projects) with "PO missing" ones first, and the actions for each.
 * rows: VacancyDto list (status OPEN).
 */
export function OpenPositionsList({ rows, onAssign, compact }) {
  const { can } = useAuth()
  const [deleting, setDeleting] = useState(null)
  if (!rows.length) return <p className="text-sm text-slate-500">No open positions.</p>
  const sorted = [...rows].sort((a, b) => Number(b.poMissing) - Number(a.poMissing))
  return (
    <>
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
      {sorted.map((v) => (
        <li key={v.id} className={`flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm ${v.poMissing ? 'bg-amber-50/50 dark:bg-amber-500/5' : ''}`}>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{v.role}</span>
              {v.team && <span className="chip">{v.team}</span>}
              {v.poMissing ? <PoMissingBadge /> : <span className="text-xs text-slate-500">PO <b>{v.poNumber}</b> · line {v.lineNumber}</span>}
            </p>
            <p className="text-xs text-slate-500">
              {posId(v.id)}{!compact && v.projectName ? ` · ${v.projectName}` : ''}{v.availableFrom ? ` · needed from ${fmtDate(v.availableFrom)}` : ''}
              {v.monthlyRate != null ? ` · ${plainAmount(v.monthlyRate)}/mo` : ''}{v.vacatedByEmployeeId ? ` · replaces ${v.vacatedByEmployeeId}` : ''}
            </p>
            <PositionBudget v={v} className="mt-0.5 text-left" />
            {v.notes && <p className="text-xs text-slate-500 [overflow-wrap:anywhere]">{v.notes}</p>}
          </div>
          {v.poMissing
            ? can.po.assign && <button className="btn-primary px-2.5 py-1.5 text-xs" onClick={() => onAssign(v)}><Link2 className="h-3.5 w-3.5" />Assign PO</button>
            : can.emp.fill && <Link to={`/add?vacancy=${v.id}`} className="btn-secondary px-2.5 py-1.5 text-xs"><UserPlus className="h-3.5 w-3.5" />Hire</Link>}
          {can.deletePositions && <IconButton icon={Trash2} label={`Delete position ${posId(v.id)}`} danger onClick={() => setDeleting(v)} />}
        </li>
      ))}
    </ul>
    <DeleteVacancyDialog vacancy={deleting} onClose={() => setDeleting(null)} />
    </>
  )
}
