// Excel export from the Employees and Opened Positions pages: employees, opened positions or upcoming renewals; the selected
// rows or everything (all or some projects), on one sheet or one sheet per project. Only for users given "Excel exports".
import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Download, FileSpreadsheet } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { Field, Modal, Spinner } from './ui'

export const NO_PROJECT = 'No project'

const SOURCES = [['EMPLOYEES', 'Employees'], ['VACANCIES', 'Opened positions'], ['RENEWALS', 'Upcoming renewals']]
const STATUSES = {
  EMPLOYEES: [['HIRED', 'Hired'], ['WAITING_TO_JOIN', 'Waiting to join'], ['RESIGNING', 'Resigning'], ['RESIGNED', 'Resigned']],
  VACANCIES: [['OPEN', 'Open'], ['ON_HOLD', 'On hold'], ['FILLED', 'Filled'], ['CANCELLED', 'Cancelled']],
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
  // statuses to include; none ticked = every status
  const [statuses, setStatuses] = useState(() => new Set(initial === 'VACANCIES' ? ['OPEN'] : []))
  const [renewalType, setRenewalType] = useState(renewal?.type || 'CONTRACT')
  const [month, setMonth] = useState(renewal?.month || thisMonth)
  const [months, setMonths] = useState(renewal ? 1 : 3)
  const [overdue, setOverdue] = useState(renewal ? !!renewal.overdue : true)
  const [perProject, setPerProject] = useState(false)
  const [layout, setLayout] = useState(() => localStorage.getItem('poms:export-layout') || 'TABLE')
  const [fields, setFields] = useState(null) // { all, defaults } the user may export for this source
  const [columns, setColumns] = useState([]) // chosen, in column order
  const [busy, setBusy] = useState(false)
  const useSelection = onlySelected && selected.length > 0 && source === initial

  useEffect(() => {
    api.get('/api/projects').then((p) => setProjects([...p.map((x) => x.name), NO_PROJECT])).catch(() => setProjects([NO_PROJECT]))
  }, [])
  // the fields this role may export; the last choice for this source is remembered
  useEffect(() => {
    setFields(null)
    api.get(`/api/exports/excel/columns?source=${source}`).then((f) => {
      setFields(f)
      let saved = null
      try { saved = JSON.parse(localStorage.getItem(`poms:export-columns:${source}`))?.map((c) => (c === "Vacancy #" ? "Position ID" : c)) } catch { /* ignore */ }
      const kept = Array.isArray(saved) ? saved.filter((c) => f.all.includes(c)) : []
      setColumns(kept.length ? kept : f.defaults)
    }).catch(() => { setFields({ all: [], defaults: [] }); setColumns([]) })
  }, [source])
  const toggleColumn = (c) => setColumns((cs) => cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c])
  const moveColumn = (i, d) => setColumns((cs) => { const n = [...cs]; const j = i + d; if (j < 0 || j >= n.length) return cs; [n[i], n[j]] = [n[j], n[i]]; return n })

  const pickSource = (s) => { setSource(s); setStatuses(new Set(s === 'VACANCIES' ? ['OPEN'] : [])) }
  const toggleStatus = (k) => setStatuses((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })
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
        statuses: useSelection || source === 'RENEWALS' ? [] : [...statuses],
        renewalType, month, months: useSelection ? 1 : months, includeOverdue: overdue,
        perProject, columns, layout,
      })
      localStorage.setItem(`poms:export-columns:${source}`, JSON.stringify(columns))
      localStorage.setItem('poms:export-layout', layout)
      toast.success('Excel file ready', `${SOURCES.find(([k]) => k === source)[1]}${useSelection ? ` · ${selected.length} selected` : allProjects ? ' · all projects' : ` · ${picked.size} project(s)`}${perProject ? ' · one sheet per project' : ''}`)
      onClose()
    } catch (e) { toast.error('Could not export', errorText(e)) } finally { setBusy(false) }
  }

  const seg = (active) => `rounded-lg px-3 py-1.5 text-xs font-semibold transition ${active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`
  return (
    <Modal open onClose={onClose} title="Export to Excel" width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy || noProjects || !fields || columns.length === 0} onClick={download}>{busy ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" />}Download .xlsx</button></>}>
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
                      <label key={p} className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1 hover:bg-slate-50 dark:hover:bg-[#4e5058]/30">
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
                <p className="label">Status <span className="font-normal normal-case text-slate-500">(pick one or more)</span></p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={seg(statuses.size === 0)} onClick={() => setStatuses(new Set())}>{source === 'EMPLOYEES' ? 'Everyone' : 'All'}</button>
                  {STATUSES[source].map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={statuses.has(k)} className={`${seg(statuses.has(k))} inline-flex items-center gap-1`} onClick={() => toggleStatus(k)}>
                      {statuses.has(k) && <Check className="h-3 w-3" />}{l}
                    </button>
                  ))}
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
          <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="label mb-0 flex-1">Columns <span className="font-normal normal-case text-slate-500">(tick in the order you want them)</span></p>
            {fields && <div className="flex gap-3 text-xs">
              <button type="button" className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setColumns(fields.defaults)}>Default</button>
              <button type="button" className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setColumns(fields.all)}>All</button>
              <button type="button" className="font-semibold text-slate-500 hover:underline" onClick={() => setColumns([])}>None</button>
            </div>}
          </div>
          {!fields ? <div className="flex justify-center p-3"><Spinner /></div> : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {fields.all.map((c) => {
                  const at = columns.indexOf(c)
                  return (
                    <button key={c} type="button" aria-pressed={at >= 0} onClick={() => toggleColumn(c)} className={`${seg(at >= 0)} inline-flex items-center gap-1.5`}>
                      {at >= 0 && <span className="grid h-4 min-w-4 place-items-center rounded-full bg-white/25 px-1 text-[10px]">{at + 1}</span>}{c}
                    </button>
                  )
                })}
              </div>
              {columns.length > 0 ? (
                // preview of the header row, as it will look in Excel; arrows move a column
                <div className="mt-3 overflow-x-auto rounded-lg border border-slate-300 dark:border-slate-600">
                  <div className="border-b border-slate-300 bg-white py-1 text-center text-sm font-bold text-red-600 dark:border-slate-600 dark:bg-slate-900">Project name</div>
                  <div className="flex min-w-max bg-[#1F5C7E]">
                    {columns.map((c, i) => (
                      <div key={c} className="group flex items-center gap-1 border-r border-slate-300/60 px-2 py-1.5 text-xs font-bold text-white last:border-r-0">
                        <button type="button" className="opacity-40 hover:opacity-100 disabled:invisible" disabled={i === 0} onClick={() => moveColumn(i, -1)} aria-label={`Move ${c} left`}><ChevronLeft className="h-3.5 w-3.5" /></button>
                        <span className="whitespace-nowrap">{c}</span>
                        <button type="button" className="opacity-40 hover:opacity-100 disabled:invisible" disabled={i === columns.length - 1} onClick={() => moveColumn(i, 1)} aria-label={`Move ${c} right`}><ChevronRight className="h-3.5 w-3.5" /></button>
                      </div>
                    ))}
                  </div>
                </div>
              ) : <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">Choose at least one column.</p>}
            </>
          )}
        </div>

        <div>
          <p className="label">Layout</p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            <button type="button" className={seg(layout === 'TABLE')} onClick={() => setLayout('TABLE')}>Table per project (report)</button>
            <button type="button" className={seg(layout === 'LIST')} onClick={() => setLayout('LIST')}>Plain list with filters</button>
          </div>
          <div className="space-y-1.5">
            <label className="flex items-center gap-2"><input type="radio" checked={!perProject} onChange={() => setPerProject(false)} />
              {layout === 'TABLE' ? 'One sheet, a table for each project one under the other' : 'One sheet (sorted by project)'}</label>
            <label className="flex items-center gap-2"><input type="radio" checked={perProject} onChange={() => setPerProject(true)} />One sheet per project, plus a summary sheet</label>
          </div>
        </div>
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
          Only fields your role may see are offered (salary, position budget and contact details only if you can see them).
        </p>
      </div>
    </Modal>
  )
}
