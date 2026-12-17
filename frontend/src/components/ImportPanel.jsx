import { useState } from 'react'
import { FileSpreadsheet, Upload, AlertTriangle, CheckCircle2, Database, FileDown, UserCheck } from 'lucide-react'
import PeopleSheetImport from './PeopleSheetImport'
import { api, errorText } from '../api'
import { useSystem, useToast } from '../context'
import { fmtDate, money } from '../format'
import { ConfirmDialog, Field, Spinner } from './ui'

const COUNT_LABELS = [
  ['projects', 'Projects'], ['purchaseOrders', 'Purchase orders'], ['lineItems', 'PO line items'],
  ['active', 'Working (Joined / Promoted)'], ['upcoming', 'Joining later (notice period)'], ['resigning', 'Resigning'],
  ['resigned', 'Resigned (history)'], ['vacant', 'Open vacancies'], ['cancelled', 'Closed vacancies'],
]

/** Admin > Data import: preview the HR Excel sheet, then replace all business data with it. */
function ReplaceImport() {
  const toast = useToast()
  const { refresh } = useSystem()
  const [file, setFile] = useState(null)
  const [poEndDate, setPoEndDate] = useState(() => {
    const d = new Date(); const y = d.getMonth() >= 3 ? d.getFullYear() + 1 : d.getFullYear()
    return `${y}-03-31`
  })
  const [clientName, setClientName] = useState('')
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const send = async (mode) => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('mode', mode)
    if (poEndDate) fd.append('poEndDate', poEndDate)
    if (clientName.trim()) fd.append('clientName', clientName.trim())
    if (mode === 'replace') fd.append('confirm', 'REPLACE')
    return api.form('/api/import/excel', fd)
  }

  const preview = async () => {
    setBusy(true); setReport(null)
    try { setReport(await send('preview')) } catch (e) { toast.error('Could not read the file', errorText(e)) } finally { setBusy(false) }
  }

  const replace = async () => {
    setBusy(true)
    try {
      const r = await send('replace')
      setReport(r); setConfirmOpen(false)
      toast.success('Data imported', `${r.counts.purchaseOrders} POs and ${r.counts.active + r.counts.upcoming + r.counts.resigning + r.counts.resigned} employees loaded.`)
      refresh()
    } catch (e) { toast.error('Import failed - nothing was changed', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-5">
      <section className="card p-5">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-semibold"><FileSpreadsheet className="h-4 w-4 text-indigo-500" />Import from Excel</h2>
          <button className="btn-secondary px-3 py-1.5 text-xs" title="An empty HR tracking sheet with every accepted column, a Status drop-down and a How to fill tab"
            onClick={() => api.download('/api/import/template?kind=full').catch((e) => toast.error('Download failed', errorText(e)))}>
            <FileDown className="h-3.5 w-3.5" />Blank sheet
          </button>
        </div>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          Upload the HR tracking sheet (one row per position). Columns are matched by their header names: <i>Status, Project, Hired Date, HR Code, Full Name, Short Name,
          Phone Number, Email Address, Expected Salary, Position Budget, Title, Team, Line Item, PO, Line No., Unit Price</i> and more. Preview first; nothing changes until you confirm.
        </p>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Excel file (.xlsx)" required>
            <label className="input flex cursor-pointer items-center gap-2 truncate">
              <Upload className="h-4 w-4 shrink-0 text-slate-400" />
              <span className="truncate">{file ? file.name : 'Choose file…'}</span>
              <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden"
                onChange={(e) => { setFile(e.target.files?.[0] || null); setReport(null) }} />
            </label>
          </Field>
          <Field label="End date for imported POs" hint="The sheet has no PO dates. Edit each PO later if needed.">
            <input type="date" className="input" value={poEndDate} onChange={(e) => { setPoEndDate(e.target.value); setReport(null) }} />
          </Field>
          <Field label="Client name" hint="Defaults to the sheet name">
            <input className="input" value={clientName} onChange={(e) => { setClientName(e.target.value); setReport(null) }} placeholder="e.g. Vodafone Egypt" />
          </Field>
        </div>
        <div className="mt-4 flex gap-2">
          <button className="btn-secondary" disabled={!file || busy} onClick={preview}>{busy && !confirmOpen ? <Spinner className="h-4 w-4" /> : <FileSpreadsheet className="h-4 w-4" />}Preview</button>
          <button className="btn-primary" disabled={!report || report.applied || busy} onClick={() => setConfirmOpen(true)}><Database className="h-4 w-4" />Replace all data…</button>
        </div>
      </section>

      {report && (
        <>
          <section className={`card p-5 ${report.applied ? 'border-emerald-300 dark:border-emerald-500/40' : ''}`}>
            <h3 className="mb-3 flex items-center gap-2 font-semibold">
              {report.applied ? <><CheckCircle2 className="h-4 w-4 text-emerald-500" />Imported</> : 'Preview'}
              <span className="text-sm font-normal text-slate-500">· sheet “{report.sheetName}” · client {report.clientName} · {report.currency} · {report.rowsRead} rows read{report.rowsSkipped ? `, ${report.rowsSkipped} skipped` : ''}</span>
            </h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {COUNT_LABELS.map(([k, label]) => (
                <div key={k} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
                  <p className="text-2xl font-bold tabular-nums">{report.counts[k] ?? 0}</p>
                  <p className="text-xs text-slate-500">{label}</p>
                </div>
              ))}
            </div>
            {!report.applied && (
              <p className="mt-4 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Replacing deletes what is in the system now: <b>{report.existing.projects}</b> projects, <b>{report.existing.purchaseOrders}</b> POs,{' '}
                  <b>{report.existing.employees}</b> employees, <b>{report.existing.vacancies}</b> vacancies and <b>{report.existing.invoices}</b> issued invoices.
                  Users, settings and the audit log are kept.</span>
              </p>
            )}
          </section>

          <section className="card overflow-hidden">
            <h3 className="p-5 pb-3 font-semibold">Purchase orders ({report.purchaseOrders.length})</h3>
            <div className="max-h-96 overflow-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-800">
                <thead className="sticky top-0 bg-white dark:bg-slate-900"><tr>
                  <th className="th">PO</th><th className="th">Project</th><th className="th">Period</th><th className="th text-right">Lines</th>
                  <th className="th text-right">Headcount</th><th className="th text-right">People</th><th className="th text-right">Vacancies</th><th className="th text-right">Monthly value</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {report.purchaseOrders.map((p) => (
                    <tr key={p.poNumber}>
                      <td className="td font-semibold">{p.poNumber}</td><td className="td">{p.projectName}</td>
                      <td className="td text-xs">{fmtDate(p.startDate)} – {fmtDate(p.endDate)}</td>
                      <td className="td text-right tabular-nums">{p.lineItems}</td><td className="td text-right tabular-nums">{p.headcount}</td>
                      <td className="td text-right tabular-nums">{p.employees}</td><td className="td text-right tabular-nums">{p.openVacancies}</td>
                      <td className="td text-right tabular-nums">{money(p.monthlyValue, report.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {report.warnings.length > 0 && (
            <section className="card overflow-hidden">
              <h3 className="flex items-center gap-2 p-5 pb-3 font-semibold"><AlertTriangle className="h-4 w-4 text-amber-500" />Things to check ({report.warnings.length})</h3>
              <ul className="max-h-80 divide-y divide-slate-100 overflow-auto text-sm dark:divide-slate-800">
                {report.warnings.map((w, i) => (
                  <li key={i} className="flex gap-3 px-5 py-2">
                    <span className="w-14 shrink-0 font-mono text-xs text-slate-400">{w.row ? `row ${w.row}` : '—'}</span><span>{w.message}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {report.columnsIgnored.length > 0 && (
            <p className="text-xs text-slate-500">Columns not used: {report.columnsIgnored.join(', ')}.</p>
          )}
        </>
      )}

      <ConfirmDialog open={confirmOpen} onClose={() => setConfirmOpen(false)} onConfirm={replace} busy={busy}
        title="Replace all data with this sheet?" confirmLabel="Replace all data" requireText="REPLACE">
        <p>All current projects, POs, line items, employees, vacancies and issued invoices are deleted and replaced with the {report?.counts.purchaseOrders} POs
          and {report ? report.counts.active + report.counts.upcoming + report.counts.resigning + report.counts.resigned : 0} employees from <b>{file?.name}</b>.</p>
        <p>Users, permissions, settings and the audit log stay. This can't be undone, so back up the database first if you might need the old data.</p>
      </ConfirmDialog>
    </div>
  )
}

const MODES = [
  { key: 'people', icon: UserCheck, label: 'Update people from a sheet', hint: 'Map any sheet\'s columns; change or fill in people\'s details. Safe: nothing is deleted.' },
  { key: 'replace', icon: Database, label: 'Replace all data', hint: 'Load the full HR tracking sheet; everything now in the system is replaced.' },
]

/** Admin > Data import: update people from any sheet (column mapping), or replace all business data with the HR sheet. */
export default function ImportPanel() {
  const [mode, setMode] = useState('people')
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Import type">
        {MODES.map((m) => (
          <button key={m.key} type="button" role="radio" aria-checked={mode === m.key} onClick={() => setMode(m.key)}
            className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${mode === m.key ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500 dark:bg-indigo-500/10' : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/60'}`}>
            <m.icon className={`mt-0.5 h-5 w-5 shrink-0 ${mode === m.key ? 'text-indigo-600 dark:text-indigo-300' : 'text-slate-400'}`} />
            <span><span className="block font-semibold">{m.label}</span><span className="block text-xs text-slate-500 dark:text-slate-400">{m.hint}</span></span>
          </button>
        ))}
      </div>
      {mode === 'people' ? <PeopleSheetImport /> : <ReplaceImport />}
    </div>
  )
}
