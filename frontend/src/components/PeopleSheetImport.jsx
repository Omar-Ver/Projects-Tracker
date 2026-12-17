import { useMemo, useState } from 'react'
import { FileSpreadsheet, Upload, AlertTriangle, CheckCircle2, FileDown, UserCheck, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api, errorText } from '../api'
import { useSystem, useToast } from '../context'
import { ConfirmDialog, Field, Spinner } from './ui'

const MATCH_HINT = {
  hr: 'Safest: HR codes are unique.',
  phone: 'Mobiles match whatever the prefix (01…, +20…, 0020…).',
  name: 'Full or short name, ignoring case. Rows whose name two people share are skipped.',
}

/**
 * Admin > Data import > Update people: upload any sheet, say which column is which field and which one finds the
 * person (HR code, mobile or name), preview the changes, then apply. Nobody is added or deleted; empty cells never clear.
 */
export default function PeopleSheetImport() {
  const toast = useToast()
  const { refresh } = useSystem()
  const [file, setFile] = useState(null)
  const [cols, setCols] = useState(null)          // { sheetName, sheets, headerRow, dataRows, columns, fields }
  const [sheet, setSheet] = useState('')
  const [mapping, setMapping] = useState({})      // column index -> field key ('' = not used)
  const [matchBy, setMatchBy] = useState('hr')
  const [onlyEmpty, setOnlyEmpty] = useState(false)
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const readColumns = async (f, sheetName = '') => {
    setBusy(true); setReport(null)
    try {
      const fd = new FormData(); fd.append('file', f)
      if (sheetName) fd.append('sheet', sheetName)
      const c = await api.form('/api/import/people/columns', fd)
      setCols(c); setSheet(c.sheetName)
      const m = {}; c.columns.forEach((col) => { m[col.index] = col.suggested || '' })
      setMapping(m)
      const has = (k) => c.columns.some((col) => col.suggested === k)
      setMatchBy(has('hr') ? 'hr' : has('phone') ? 'phone' : has('name') ? 'name' : 'hr')
    } catch (e) { setCols(null); toast.error('Could not read the file', errorText(e)) } finally { setBusy(false) }
  }

  const fields = cols?.fields || []
  const labelOf = (k) => fields.find((f) => f.key === k)?.label || k
  const used = useMemo(() => new Set(Object.values(mapping).filter(Boolean)), [mapping])
  const matchCol = cols?.columns.find((c) => mapping[c.index] === matchBy)
  const toChange = Object.values(mapping).filter((k) => k && k !== matchBy).length
  const problem = !cols ? null : !matchCol ? `Pick the column that holds the ${labelOf(matchBy).toLowerCase()} (rows find people by it).`
    : toChange === 0 ? 'Pick at least one column to change.' : null

  const setField = (index, key) => {
    setReport(null)
    setMapping((m) => {
      const next = { ...m }
      // a field goes on one column only: picking it here frees it elsewhere
      if (key) Object.keys(next).forEach((i) => { if (next[i] === key) next[i] = '' })
      next[index] = key
      return next
    })
  }

  const send = (mode) => {
    const fd = new FormData()
    fd.append('file', file)
    if (sheet) fd.append('sheet', sheet)
    fd.append('mapping', JSON.stringify(Object.fromEntries(Object.entries(mapping).filter(([, v]) => v))))
    fd.append('matchBy', matchBy)
    fd.append('onlyEmpty', String(onlyEmpty))
    fd.append('mode', mode)
    return api.form('/api/import/people', fd)
  }
  const preview = async () => {
    setBusy(true); setReport(null)
    try { setReport(await send('preview')) } catch (e) { toast.error('Could not check the sheet', errorText(e)) } finally { setBusy(false) }
  }
  const apply = async () => {
    setBusy(true)
    try {
      const r = await send('apply')
      setReport(r); setConfirmOpen(false)
      toast.success('People updated', `${r.fieldsChanged} values changed for ${r.peopleChanged} people.`)
      refresh()
    } catch (e) { toast.error('Update failed - nothing was changed', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-5">
      <section className="card p-5">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-semibold"><UserCheck className="h-4 w-4 text-indigo-500" />Update people from a sheet</h2>
          <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => api.download('/api/import/template?kind=people').catch((e) => toast.error('Download failed', errorText(e)))}>
            <FileDown className="h-3.5 w-3.5" />Blank sheet
          </button>
        </div>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          Upload any Excel sheet, then say which column is which field and how rows find each person. Only the columns you pick are changed:
          nobody is added or deleted, and an empty cell never clears a value. Preview first; nothing changes until you apply.
        </p>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Excel file (.xlsx)" required>
            <label className="input flex cursor-pointer items-center gap-2 truncate">
              <Upload className="h-4 w-4 shrink-0 text-slate-400" />
              <span className="truncate">{file ? file.name : 'Choose file…'}</span>
              <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0] || null; e.target.value = ''; setFile(f); setCols(null); setReport(null); if (f) readColumns(f) }} />
            </label>
          </Field>
          {cols && cols.sheets.length > 1 && (
            <Field label="Sheet">
              <select className="input" value={sheet} onChange={(e) => readColumns(file, e.target.value)}>
                {cols.sheets.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
          )}
          {cols && (
            <p className="self-end pb-2 text-xs text-slate-500">Headers on row {cols.headerRow} · {cols.dataRows} rows · {cols.columns.length} columns</p>
          )}
        </div>
        {busy && !cols && <p className="mt-4 flex items-center gap-2 text-sm text-slate-500"><Spinner className="h-4 w-4" />Reading the sheet…</p>}
      </section>

      {cols && (
        <section className="card p-5">
          <h3 className="mb-3 font-semibold">1 · Find people by</h3>
          <div className="flex flex-wrap gap-2" role="radiogroup">
            {fields.filter((f) => f.matchable).map((f) => (
              <button key={f.key} type="button" role="radio" aria-checked={matchBy === f.key} onClick={() => { setMatchBy(f.key); setReport(null) }}
                className={`rounded-lg border px-3 py-2 text-sm ${matchBy === f.key ? 'border-indigo-500 bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200' : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'}`}>
                {f.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">{MATCH_HINT[matchBy]}{' '}
            {matchCol ? <>Using column <b>{matchCol.header}</b>.</> : <span className="text-amber-700 dark:text-amber-300">Set one column below to “{labelOf(matchBy)}”.</span>}</p>

          <h3 className="mb-2 mt-5 font-semibold">2 · What each column is</h3>
          <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full table-fixed text-sm">
              <colgroup><col className="w-1/4" /><col /><col className="w-64" /></colgroup>
              <thead className="bg-slate-50 dark:bg-slate-800/50"><tr>
                <th className="th">Sheet column</th><th className="th">Sample values</th><th className="th">Use as</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cols.columns.map((c) => {
                  const k = mapping[c.index] || ''
                  return (
                    <tr key={c.index} className={k ? '' : 'text-slate-400'}>
                      <td className="td break-words font-medium">{c.header}</td>
                      <td className="td break-words text-xs">{c.samples.length ? c.samples.join(' · ') : <i>empty</i>}</td>
                      <td className="td">
                        <select className="input py-1.5 text-sm" value={k} onChange={(e) => setField(c.index, e.target.value)} aria-label={`Use column ${c.header} as`}>
                          <option value="">Don't use</option>
                          {fields.map((f) => (
                            <option key={f.key} value={f.key}>{f.label}{f.key === matchBy ? ' (finds the person)' : used.has(f.key) && f.key !== k ? ' (on another column)' : ''}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <h3 className="mb-2 mt-5 font-semibold">3 · How to change</h3>
          <div className="flex flex-col gap-2 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={!onlyEmpty} onChange={() => { setOnlyEmpty(false); setReport(null) }} />Change values to what the sheet says</label>
            <label className="flex items-center gap-2"><input type="radio" checked={onlyEmpty} onChange={() => { setOnlyEmpty(true); setReport(null) }} />Only fill in empty fields (keep what is already there)</label>
          </div>

          {problem && <p className="mt-4 flex items-center gap-2 text-sm text-amber-700 dark:text-amber-300"><AlertTriangle className="h-4 w-4" />{problem}</p>}
          <div className="mt-4 flex gap-2">
            <button className="btn-secondary" disabled={!!problem || busy} onClick={preview}>{busy && !confirmOpen ? <Spinner className="h-4 w-4" /> : <Search className="h-4 w-4" />}Preview changes</button>
            <button className="btn-primary" disabled={!report || report.applied || !report.fieldsChanged || busy} onClick={() => setConfirmOpen(true)}><CheckCircle2 className="h-4 w-4" />Apply…</button>
          </div>
        </section>
      )}

      {report && <PeopleReport report={report} />}

      <ConfirmDialog open={confirmOpen} onClose={() => setConfirmOpen(false)} onConfirm={apply} busy={busy}
        title="Apply these changes?" confirmLabel="Apply changes">
        <p>{report?.fieldsChanged} values change for {report?.peopleChanged} people, found by {labelOf(matchBy).toLowerCase()}. Each change is in their change history.</p>
      </ConfirmDialog>
    </div>
  )
}

function PeopleReport({ report }) {
  const stats = [
    ['Rows read', report.rowsRead], ['People found', report.matched], ['People changed', report.peopleChanged],
    ['Values changed', report.fieldsChanged], ['Not found', report.notFound.length],
    ...(report.keptExisting ? [['Kept (already filled)', report.keptExisting]] : []),
  ]
  return (
    <>
      <section className={`card p-5 ${report.applied ? 'border-emerald-300 dark:border-emerald-500/40' : ''}`}>
        <h3 className="mb-3 flex items-center gap-2 font-semibold">
          {report.applied ? <><CheckCircle2 className="h-4 w-4 text-emerald-500" />Updated</> : <><FileSpreadsheet className="h-4 w-4 text-indigo-500" />Preview</>}
          <span className="text-sm font-normal text-slate-500">· sheet “{report.sheetName}”{report.applied ? '' : ' · nothing is saved yet'}</span>
        </h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {stats.map(([label, n]) => (
            <div key={label} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
              <p className="text-2xl font-bold tabular-nums">{n}</p>
              <p className="text-xs text-slate-500">{label}</p>
            </div>
          ))}
        </div>
      </section>

      {report.changes.length > 0 && (
        <section className="card overflow-hidden">
          <h3 className="p-5 pb-3 font-semibold">{report.applied ? 'Changed' : 'Will change'} ({report.changes.length})</h3>
          <div className="max-h-[28rem] overflow-auto">
            <table className="w-full table-fixed text-sm">
              <colgroup><col className="w-16" /><col className="w-1/4" /><col className="w-40" /><col /><col /></colgroup>
              <thead className="sticky top-0 bg-white dark:bg-slate-900"><tr>
                <th className="th">Row</th><th className="th">Person</th><th className="th">Field</th><th className="th">Now</th><th className="th">New</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.changes.map((c, i) => (
                  <tr key={i}>
                    <td className="td font-mono text-xs text-slate-400">{c.row}</td>
                    <td className="td break-words"><Link to={`/employees/${c.employeeId}`} className="font-medium hover:underline">{c.name}</Link> <span className="text-xs text-slate-400">{c.employeeCode}</span></td>
                    <td className="td">{c.field}</td>
                    <td className="td break-words text-slate-500">{c.from ?? <i className="text-slate-400">empty</i>}</td>
                    <td className="td break-words font-medium text-emerald-700 dark:text-emerald-300">{c.to}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {[['Not found in the system', report.notFound], ['Things to check', report.warnings]].map(([title, list]) => list.length > 0 && (
        <section key={title} className="card overflow-hidden">
          <h3 className="flex items-center gap-2 p-5 pb-3 font-semibold"><AlertTriangle className="h-4 w-4 text-amber-500" />{title} ({list.length})</h3>
          <ul className="max-h-72 divide-y divide-slate-100 overflow-auto text-sm dark:divide-slate-800">
            {list.map((w, i) => (
              <li key={i} className="flex gap-3 px-5 py-2"><span className="w-14 shrink-0 font-mono text-xs text-slate-400">row {w.row}</span><span>{w.message}</span></li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
