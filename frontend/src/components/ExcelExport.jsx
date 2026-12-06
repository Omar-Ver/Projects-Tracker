// Excel export from the Employees / Candidates page: employees, vacant positions or upcoming renewals; the selected
// rows or everything (all or some projects), on one sheet or one sheet per project. Only for users given "Excel exports".
import { useEffect, useMemo, useState } from 'react'
import { Download, FileSpreadsheet } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { Field, Modal, Spinner } from './ui'

export const NO_PROJECT = 'No project'

const SOURCES = [['EMPLOYEES', 'Employees'], ['VACANCIES', 'Vacant positions'], ['RENEWALS', 'Upcoming renewals']]
const STATUSES = {
  EMPLOYEES: [['', 'Everyone'], ['HIRED', 'Hired'], ['RESIGNING', 'Resigning'], ['RESIGNED', 'Resigned']],
  VACANCIES: [['OPEN', 'Open'], ['ON_HOLD', 'On hold'], ['FILLED', 'Filled'], ['CANCELLED', 'Cancelled'], ['', 'All']],
}

/** The "Export to Excel" button: shown only to users with the permission. */
export function ExcelExportButton({ className = 'btn-secondary justify-center', label = 'Export to Excel', ...modalProps }) {
  const { can } = useAuth()
  const [open, setOpen] = useState(false)
  if (!can.exportExcel) return null
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}><FileSpreadsheet className="h-4 w-4" />{label}</button>
      {open && <ExcelExportModal {...modalProps} onClose={() => setOpen(false)} />}
    </>
  )
}

/**
 * source: what to start on. selected: [{ id, label }] rows picked in that list (then "only the selected" is offered).
 * renewal: { month, type, overdue } of the renewals view, used when exporting the selected renewals.
 */
export default function ExcelExportModal({ source: initial = 'EMPLOYEES', selected = [], renewal, onClose }) {
  const toast = useToast()
  const { date } = useSystem()
  const thisMonth = (date?.systemDate || new Date().toISOString()).slice(0, 7)
  const [source, setSource] = useState(initial)
  const [onlySelected, setOnlySelected] = useState(selected.length > 0)
  const [allProjects, setAllProjects] = useState(true)
  const [projects, setProjects] = useState(null)
  const [picked, setPicked] = useState(() => new Set())
  const [status, setStatus] = useState(initial === 'VACANCIES' ? 'OPEN' : '')
  const [renewalType, setRenewalType] = useState(renewal?.type || 'CONTRACT')
  const [month, setMonth] = useState(renewal?.month || thisMonth)
  const [months, setMonths] = useState(renewal ? 1 : 3)
  const [overdue, setOverdue] = useState(renewal ? !!renewal.overdue : true)
  const [perProject, setPerProject] = useState(false)
  const [busy, setBusy] = useState(false)
  const useSelection = onlySelected && selected.length > 0 && source === initial

  useEffect(() => {
    api.get('/api/projects').then((p) => setProjects([...p.map((x) => x.name), NO_PROJECT])).catch(() => setProjects([NO_PROJECT]))
  }, [])
  const pickSource = (s) => { setSource(s); setStatus(s === 'VACANCIES' ? 'OPEN' : '') }
  const toggle = (name) => setPicked((s) => { const n = new Set(s); n.has(name) ? n.delete(name) : n.add(name); return n })
  const projectList = useMemo(() => [...(projects || [])].sort((a, b) => (a === NO_PROJECT) - (b === NO_PROJECT) || a.localeCompare(b)), [projects])
  const noProjects = !useSelection && !allProjects && picked.size === 0

  const download = async () => {
    setBusy(true)
    try {
      await api.download('/api/exports/excel', {
        source,
        ids: useSelection ? selected.map((r) => r.id) : [],
        projects: useSelection || allProjects ? [] : [...picked],
        status: useSelection || source === 'RENEWALS' ? null : status || null,
        renewalType, month, months: useSelection ? 1 : months, includeOverdue: overdue,
        perProject,
      })
      toast.success('Excel file ready', `${SOURCES.find(([k]) => k === source)[1]}${useSelection ? ` · ${selected.length} selected` : allProjects ? ' · all projects' : ` · ${picked.size} project(s)`}${perProject ? ' · one sheet per project' : ''}`)
      onClose()
    } catch (e) { toast.error('Could not export', errorText(e)) } finally { setBusy(false) }
  }

  const seg = (active) => `rounded-lg px-3 py-1.5 text-xs font-semibold transition ${active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`
  return (
    <Modal open onClose={onClose} title="Export to Excel" width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy || noProjects} onClick={download}>{busy ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" />}Download .xlsx</button></>}>
      <div className="space-y-5 text-sm">
        <div>
          <p className="label">What to export</p>
          <div className="flex flex-wrap gap-1.5">
            {SOURCES.map(([k, l]) => <button key={k} type="button" className={seg(source === k)} onClick={() => pickSource(k)}>{l}</button>)}
          </div>
        </div>

        {selected.length > 0 && source === initial && (
          <div>
            <p className="label">Rows</p>
            <div className="space-y-1.5">
              <label className="flex items-center gap-2"><input type="radio" checked={onlySelected} onChange={() => setOnlySelected(true)} />Only the <b>{selected.length}</b> selected</label>
              <label className="flex items-center gap-2"><input type="radio" checked={!onlySelected} onChange={() => setOnlySelected(false)} />All the data (choose projects below)</label>
            </div>
          </div>
        )}

        {!useSelection && (
          <>
            <div>
              <p className="label">Projects</p>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={seg(allProjects)} onClick={() => setAllProjects(true)}>All projects</button>
                <button type="button" className={seg(!allProjects)} onClick={() => setAllProjects(false)}>Choose projects</button>
              </div>
              {!allProjects && (
                !projects ? <div className="flex justify-center p-3"><Spinner /></div> : (
                  <div className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-slate-200 p-2 dark:border-slate-700">
                    <div className="mb-1 flex gap-3 px-1 text-xs">
                      <button type="button" className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setPicked(new Set(projectList))}>Select all</button>
                      <button type="button" className="font-semibold text-slate-500 hover:underline" onClick={() => setPicked(new Set())}>None</button>
                    </div>
                    {projectList.map((p) => (
                      <label key={p} className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50 dark:hover:bg-white/5">
                        <input type="checkbox" className="accent-indigo-600" checked={picked.has(p)} onChange={() => toggle(p)} />
                        <span className={p === NO_PROJECT ? 'italic text-slate-500' : ''}>{p}</span>
                      </label>
                    ))}
                  </div>
                )
              )}
              {noProjects && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">Choose at least one project.</p>}
            </div>

            {STATUSES[source] && (
              <div>
                <p className="label">Status</p>
                <div className="flex flex-wrap gap-1.5">
                  {STATUSES[source].map(([k, l]) => <button key={k || 'all'} type="button" className={seg(status === k)} onClick={() => setStatus(k)}>{l}</button>)}
                </div>
              </div>
            )}

            {source === 'RENEWALS' && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Due by">
                  <select className="input" value={renewalType} onChange={(e) => setRenewalType(e.target.value)}>
                    <option value="CONTRACT">Contract end</option><option value="PO">PO end</option>
                  </select>
                </Field>
                <Field label="From month">
                  <input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value || thisMonth)} />
                </Field>
                <Field label="For">
                  <select className="input" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
                    {[1, 2, 3, 6, 12].map((n) => <option key={n} value={n}>{n} month{n > 1 ? 's' : ''}</option>)}
                  </select>
                </Field>
                <label className="flex items-center gap-2 sm:col-span-3"><input type="checkbox" className="accent-indigo-600" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />
                  Also include overdue ones (the date passed before that month)</label>
              </div>
            )}
          </>
        )}

        <div>
          <p className="label">Layout</p>
          <div className="space-y-1.5">
            <label className="flex items-center gap-2"><input type="radio" checked={!perProject} onChange={() => setPerProject(false)} />One sheet (sorted by project)</label>
            <label className="flex items-center gap-2"><input type="radio" checked={perProject} onChange={() => setPerProject(true)} />One sheet per project, plus a summary sheet</label>
          </div>
        </div>
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
          Columns follow what your role may see (salary, position budget and contact details only if you can see them).
        </p>
      </div>
    </Modal>
  )
}
