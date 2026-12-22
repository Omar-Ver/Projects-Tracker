import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Building2, FileText, CalendarDays, UserPlus } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { addDays, fmtDate, money, posId } from '../format'
import { Field, Modal, Spinner } from './ui'

/**
 * Re-allocation pop-up: pick the project (same or different), the PO number, the position on that PO
 * (a free slot or an open vacancy) and the date the person starts there.
 *
 * emp: { id, employeeId, fullName, hireDate, positionBudget }
 * current: { poNumber, projectName, lineNumber, lineItemId, startDate?, monthlyRate, currency } or null
 */
export default function ReallocateModal({ open, onClose, emp, current, onSaved }) {
  const { can } = useAuth()
  const toast = useToast()
  const { date } = useSystem()
  const [options, setOptions] = useState(null)
  const [poMeta, setPoMeta] = useState({}) // poNumber -> projects sharing the PO
  const [projectIds, setProjectIds] = useState({}) // project name -> id
  const [clientOfProject, setClientOfProject] = useState({}) // project name -> client name
  const [projectMode, setProjectMode] = useState('same')
  const [project, setProject] = useState('')
  const [po, setPo] = useState('')
  const [slot, setSlot] = useState('')
  const [effectiveDate, setEffectiveDate] = useState('')
  const [backfill, setBackfill] = useState(false)
  const [budget, setBudget] = useState('')
  // where the budget came from: the new PO line / vacancy, or the person's current one
  const [budgetFrom, setBudgetFrom] = useState('')
  // salary on the new PO: must be answered (keep or change) by those who see salaries
  const [person, setPerson] = useState(null)
  const [salaryMode, setSalaryMode] = useState('')
  const [newSalary, setNewSalary] = useState('')
  const [reason, setReason] = useState('')
  // job title after the move: keep the current one, or take the new position's (asked when they differ)
  const [titleMode, setTitleMode] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setOptions(null); setErrors({}); setSlot(''); setPo(''); setReason(''); setBackfill(false); setSalaryMode(''); setNewSalary(''); setPerson(null); setBudgetFrom(''); setTitleMode('')
    setProjectMode(current ? 'same' : 'different')
    setProject(current?.projectName || '')
    setEffectiveDate(date?.systemDate || '')
    setBudget(emp?.positionBudget ?? '')
    // the profile gives the current salary and budget whichever page opened this
    if (emp?.id) api.get(`/api/employees/${emp.id}`).then((d) => { setPerson(d); if (emp.positionBudget == null && d.positionBudget != null) setBudget(d.positionBudget) }).catch(() => {})
    Promise.all([api.get('/api/allocation-options'), api.get('/api/purchase-orders'), api.get('/api/projects')])
      .then(([o, list, prj]) => {
        setPoMeta(Object.fromEntries(list.map((p) => [p.poNumber, p.sharedProjectNames || []])))
        setProjectIds(Object.fromEntries(prj.map((p) => [p.name, p.id])))
        setClientOfProject(Object.fromEntries(prj.map((p) => [p.name, p.clientName || 'No client'])))
        setOptions(o.filter((x) => x.lineItemId !== current?.lineItemId))
      })
      .catch(() => setOptions([]))
  }, [open, emp?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // an option belongs to its PO's project and to every project sharing that PO (e.g. Cash 25-2 on a Cash PO)
  const inProject = (o, name) => o.projectName === name || (poMeta[o.poNumber] || []).includes(name)
  const projects = useMemo(() => [...new Set((options || []).flatMap((o) => [o.projectName, ...(poMeta[o.poNumber] || [])]))].sort(), [options, poMeta])
  const chosenProject = projectMode === 'same' ? current?.projectName : project
  const pos = useMemo(() => {
    const m = new Map()
    ;(options || []).filter((o) => inProject(o, chosenProject)).forEach((o) => {
      const p = m.get(o.poNumber) || { poNumber: o.poNumber, free: 0, vacancies: 0 }
      if (o.type === 'VACANCY') p.vacancies++; else p.free += o.availableSlots
      m.set(o.poNumber, p)
    })
    return [...m.values()].sort((a, b) => a.poNumber.localeCompare(b.poNumber))
  }, [options, chosenProject, poMeta]) // eslint-disable-line react-hooks/exhaustive-deps
  const slots = (options || []).filter((o) => inProject(o, chosenProject) && o.poNumber === po)
  const keyOf = (o) => (o.type === 'VACANCY' ? `v${o.vacancyId}` : `l${o.lineItemId}`)
  const target = slots.find((o) => keyOf(o) === slot)

  // reset dependent choices
  useEffect(() => { setPo('') }, [chosenProject])
  useEffect(() => { setSlot('') }, [po])
  useEffect(() => { if (pos.length === 1) setPo(pos[0].poNumber) }, [pos])
  useEffect(() => { if (slots.length === 1) setSlot(keyOf(slots[0])) }, [po, options]) // eslint-disable-line react-hooks/exhaustive-deps
  // the position budget follows the chosen position: the vacancy's or the PO line's, else the person's current one
  const ownBudget = emp?.positionBudget ?? person?.positionBudget ?? ''
  useEffect(() => {
    if (target?.positionBudget != null) { setBudget(target.positionBudget); setBudgetFrom(target.type === 'VACANCY' ? `vacancy ${posId(target.vacancyId)}` : `${target.poNumber} line ${target.lineNumber}`) }
    else { setBudget(ownBudget); setBudgetFrom('') }
  }, [slot, po, ownBudget]) // eslint-disable-line react-hooks/exhaustive-deps

  // the title question: only when the new position's title differs from the person's current one
  const currentTitle = person?.role ?? emp?.role ?? ''
  const positionTitle = (target?.title || target?.description || '').trim()
  const titleAsked = !!target && !!positionTitle && positionTitle.toLowerCase() !== currentTitle.trim().toLowerCase()
  useEffect(() => { setTitleMode('') }, [slot])
  const titleOk = !titleAsked || titleMode !== ''

  const currentSalary = person?.monthlySalary
  const salaryAsked = can.see.salary
  const salaryOk = !salaryAsked || salaryMode === 'keep' || (salaryMode === 'change' && newSalary !== '' && Number(newSalary) >= 0)

  const save = async () => {
    setSaving(true); setErrors({})
    try {
      await api.post(`/api/employees/${emp.id}/transfer`, {
        lineItemId: target.type === 'LINE_ITEM' ? target.lineItemId : null,
        vacancyId: target.type === 'VACANCY' ? target.vacancyId : null,
        projectId: projectIds[chosenProject] ?? null,
        effectiveDate,
        backfillOldPosition: !!current && backfill,
        positionBudget: budget === '' ? null : Number(budget),
        reason: reason || null,
        newSalary: salaryAsked && salaryMode === 'change' ? Number(newSalary) : null,
        newRole: titleAsked && titleMode === 'position' ? positionTitle : null,
      })
      toast.success(current ? 'Re-allocated' : 'Assigned to PO',
        `${emp.fullName} → ${target.poNumber} line ${target.lineNumber} from ${fmtDate(effectiveDate)}.`)
      onSaved?.(); onClose()
    } catch (e) {
      setErrors(e.fieldErrors || {})
      toast.error(current ? 'Re-allocation failed' : 'Assignment failed', errorText(e))
    } finally { setSaving(false) }
  }

  const ready = target && effectiveDate && salaryOk && titleOk
  const crossProject = current && chosenProject && chosenProject !== current.projectName

  return (
    <Modal open={open} onClose={onClose} width="max-w-2xl"
      title={current ? `Re-allocate ${emp?.fullName}` : `Assign ${emp?.fullName} to a PO`}
      footer={<>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!ready || saving} onClick={save}>{current ? 'Re-allocate' : 'Assign'}</button>
      </>}>
      {!options ? <div className="flex justify-center p-8"><Spinner /></div> : (
        <div className="space-y-5">
          {current && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
              <span className="text-slate-500">Now:</span>
              <b>{current.projectName}</b> · PO <b>{current.poNumber}</b> · line {current.lineNumber}
              {current.startDate && <span className="text-slate-500">since {fmtDate(current.startDate)}</span>}
              {current.monthlyRate != null && <span className="text-slate-500">· {money(current.monthlyRate, current.currency)}/mo</span>}
            </div>
          )}

          {/* 1. Project */}
          <Step n={1} icon={Building2} title="Project">
            {current && (
              <div className="mb-2 grid gap-2 sm:grid-cols-2">
                <Choice active={projectMode === 'same'} onClick={() => setProjectMode('same')}
                  title="Same project" sub={current.projectName} />
                <Choice active={projectMode === 'different'} onClick={() => setProjectMode('different')}
                  title="Different project" sub="Move to another project" />
              </div>
            )}
            {projectMode === 'different' && (
              <select className="input" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
                <option value="">Select the project…</option>
                {/* grouped by client: the PO list then only shows that client's POs */}
                {[...new Set(projects.map((p) => clientOfProject[p] || 'No client'))].sort().map((c) => (
                  <optgroup key={c} label={c}>
                    {projects.filter((p) => (clientOfProject[p] || 'No client') === c && (!current || p !== current.projectName)).map((p) => <option key={p}>{p}</option>)}
                  </optgroup>
                ))}
              </select>
            )}
          </Step>

          {/* 2. PO */}
          <Step n={2} icon={FileText} title="PO number">
            {!chosenProject ? <p className="text-sm text-slate-500">Choose the project first.</p>
              : pos.length === 0 ? <p className="text-sm text-amber-700 dark:text-amber-300">No free slots or open vacancies on {chosenProject}'s active POs. Add a line item, raise a headcount, or open a vacancy on the Purchase Orders page first.</p>
                : (
                  <select className="input" value={po} onChange={(e) => setPo(e.target.value)} aria-label="PO number">
                    <option value="">Select the PO…</option>
                    {pos.map((p) => <option key={p.poNumber} value={p.poNumber}>{p.poNumber} — {[p.free && `${p.free} free slot${p.free > 1 ? 's' : ''}`, p.vacancies && `${p.vacancies} open vacanc${p.vacancies > 1 ? 'ies' : 'y'}`].filter(Boolean).join(', ')}</option>)}
                  </select>
                )}
          </Step>

          {/* 3. Position */}
          {po && (
            <Step n={3} icon={UserPlus} title="Position on this PO" error={errors.lineItemId}>
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {slots.map((o) => (
                  <label key={keyOf(o)} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-2.5 text-sm transition ${slot === keyOf(o)
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10' : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'}`}>
                    <input type="radio" className="mt-0.5" checked={slot === keyOf(o)} onChange={() => setSlot(keyOf(o))} />
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">Line {o.lineNumber}</span> · {o.description}
                      <span className="block text-xs text-slate-500">
                        {o.type === 'VACANCY'
                          ? <>Open vacancy {posId(o.vacancyId)}{o.vacatedByEmployeeId ? ` (replacing ${o.vacatedByEmployeeId})` : ''}{o.availableFrom ? ` · from ${fmtDate(o.availableFrom)}` : ''}</>
                          : <>{o.availableSlots} free slot{o.availableSlots > 1 ? 's' : ''}</>}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums">{money(o.monthlyRate, o.currency)}/mo</span>
                  </label>
                ))}
              </div>
            </Step>
          )}

          {/* 4. Start date */}
          <Step n={po ? 4 : 3} icon={CalendarDays} title={current ? 'Re-allocation start date' : 'Start date on this PO'} error={errors.effectiveDate}>
            <div className="grid gap-3 sm:grid-cols-2">
              <input type="date" className={`input ${errors.effectiveDate ? 'input-error' : ''}`} min={current?.startDate ? addDays(current.startDate, 1) : emp?.hireDate}
                value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} aria-label="Start date" />
              <p className="text-xs text-slate-500">{current ? 'First day billed on the new PO. Past or future dates both work.' : `Can't be before the hire date (${fmtDate(emp?.hireDate)}).`}</p>
            </div>
          </Step>

          {titleAsked && (
            <div>
              <p className="mb-2 text-sm font-semibold">Job title after the move <span className="text-rose-600">*</span></p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Choice active={titleMode === 'keep'} onClick={() => setTitleMode('keep')}
                  title="Keep the current title" sub={currentTitle || 'No title on file'} />
                <Choice active={titleMode === 'position'} onClick={() => setTitleMode('position')}
                  title={target.type === 'VACANCY' ? "Use the vacancy's title" : "Use the line item's title"} sub={positionTitle} />
              </div>
              {!titleMode && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Choose whether the title stays the same or follows the new position.</p>}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            {can.see.budget && (
            <Field label="Position budget on the new PO" error={errors.positionBudget}
              hint={budgetFrom ? `Filled in from ${budgetFrom}; you can change it.` : target ? 'No budget set on this position: the current one is kept unless you change it.' : 'What we pay for the position after our margin.'}>
              <input type="number" min="0" className="input" value={budget} onChange={(e) => { setBudget(e.target.value); setBudgetFrom('') }} />
            </Field>
            )}
            <Field label="Reason / note" hint="Shown in the change history.">
              <input className="input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Client request" />
            </Field>
          </div>
          {salaryAsked && (
            <div>
              <p className="mb-2 text-sm font-semibold">Salary on the new PO <span className="text-rose-600">*</span></p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Choice active={salaryMode === 'keep'} onClick={() => setSalaryMode('keep')}
                  title="Keep the same salary" sub={currentSalary != null ? `${money(currentSalary, target?.currency || current?.currency)}/mo` : 'No salary on file'} />
                <Choice active={salaryMode === 'change'} onClick={() => setSalaryMode('change')}
                  title="Change the salary" sub="Enter the new monthly salary" />
              </div>
              {salaryMode === 'change' && (
                <Field label="New monthly salary" hint={`From ${fmtDate(effectiveDate) || 'the re-allocation date'}. Saved in the change history.`} error={errors.newSalary}>
                  <input type="number" min="0" className="input mt-2" autoFocus value={newSalary} onChange={(e) => setNewSalary(e.target.value)}
                    placeholder={currentSalary != null ? String(currentSalary) : ''} />
                </Field>
              )}
              {!salaryMode && target && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Choose whether the salary stays the same or changes.</p>}
            </div>
          )}
          {current && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={backfill} onChange={(e) => setBackfill(e.target.checked)} />
              <span>Open a <b>backfill vacancy</b> on {current.poNumber} line {current.lineNumber} for the position this person leaves.</span>
            </label>
          )}

          {ready && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
              <p className="flex flex-wrap items-center gap-1.5 font-semibold">
                {current && <>{current.poNumber}<ArrowRight className="h-3.5 w-3.5" /></>}{target.poNumber} line {target.lineNumber}
                {crossProject && <span className="rounded bg-amber-100 px-1.5 text-xs font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">different project: {chosenProject}</span>}
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {current && <li><b>{current.poNumber}</b> is billed up to <b>{fmtDate(addDays(effectiveDate, -1))}</b>.</li>}
                <li><b>{target.poNumber}</b> is billed from <b>{fmtDate(effectiveDate)}</b> at {money(target.monthlyRate, target.currency)}/mo.</li>
                {current && <li>The month of the change shows both POs, each pro-rated by its days.</li>}
                {target.type === 'VACANCY' && <li>Fills open vacancy {posId(target.vacancyId)}.</li>}
                <li>{titleAsked && titleMode === 'position'
                  ? <>Title changes{currentTitle && <> from <b>{currentTitle}</b></>} to <b>{positionTitle}</b>.</>
                  : <>Title stays <b>{currentTitle || 'as it is'}</b>.</>}</li>
                {salaryAsked && <li>{salaryMode === 'change'
                  ? <>Salary changes{currentSalary != null && <> from <b>{money(currentSalary, target.currency)}</b></>} to <b>{money(newSalary, target.currency)}</b>.</>
                  : 'Salary stays the same.'}</li>}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

function Step({ n, icon: Icon, title, error, children }) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] text-white">{n}</span>
        <Icon className="h-4 w-4 text-slate-400" />{title}
      </p>
      {children}
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </div>
  )
}

function Choice({ active, onClick, title, sub }) {
  return (
    <button type="button" onClick={onClick}
      className={`rounded-lg border p-2.5 text-left text-sm transition ${active ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500 dark:bg-indigo-500/10' : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'}`}>
      <span className="block font-semibold">{title}</span>
      <span className="block truncate text-xs text-slate-500">{sub}</span>
    </button>
  )
}
