import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { TrendingUp, Upload, FileSpreadsheet, CalendarClock, CheckCircle2, AlertTriangle, Ban } from 'lucide-react'
import { api, errorText } from '../api'
import { useSystem, useToast } from '../context'
import { fmtDate, plainAmount } from '../format'
import { ConfirmDialog, Field, Modal, Spinner, Tabs } from './ui'

/**
 * Admin: import a sheet of HR Code + increase %, choose the exact effective date (can be months ahead),
 * preview each person's new salary, then apply / schedule. Also lists and cancels scheduled increases.
 */
export default function AnnualIncreaseModal({ onClose }) {
  const [tab, setTab] = useState('import')
  return (
    <Modal open onClose={onClose} width="max-w-4xl" title="Annual salary increase"
      footer={<button className="btn-secondary" onClick={onClose}>Close</button>}>
      <div className="mb-4">
        <Tabs active={tab} onChange={setTab} tabs={[{ key: 'import', label: 'Import increases' }, { key: 'scheduled', label: 'Scheduled & applied' }]} />
      </div>
      {tab === 'import' ? <ImportTab onDone={() => setTab('scheduled')} /> : <ScheduledTab />}
    </Modal>
  )
}

function ImportTab({ onDone }) {
  const toast = useToast()
  const { date, refresh } = useSystem()
  const today = date?.systemDate || new Date().toISOString().slice(0, 10)
  const [file, setFile] = useState(null)
  const [effectiveDate, setEffectiveDate] = useState(today)
  const [report, setReport] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [show, setShow] = useState('all')

  const send = (mode) => {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('effectiveDate', effectiveDate)
    fd.append('mode', mode)
    return api.form('/api/salary-increases/import', fd)
  }
  const preview = async () => {
    setBusy(true); setReport(null)
    try { setReport(await send('preview')) } catch (e) { toast.error('Could not read the sheet', errorText(e)) } finally { setBusy(false) }
  }
  const apply = async () => {
    setBusy(true)
    try {
      const r = await send('apply')
      setConfirm(false)
      toast.success(r.scheduled ? 'Increases scheduled' : 'Increases applied',
        `${r.ready} salar${r.ready === 1 ? 'y' : 'ies'} ${r.scheduled ? `will change on ${fmtDate(r.effectiveDate)}` : 'updated'} (${r.batchId}).`)
      refresh(); onDone()
    } catch (e) { toast.error('Could not apply', errorText(e)); setConfirm(false) } finally { setBusy(false) }
  }

  const future = effectiveDate > today
  const daysAhead = Math.round((new Date(effectiveDate) - new Date(today)) / 86400000)
  const rows = (report?.rows || []).filter((r) => show === 'all' || (show === 'ready' ? r.result === 'READY' : r.result !== 'READY'))

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Upload an Excel sheet with an <b>HR Code</b> column (the Employee ID) and an <b>Increase %</b> column. Each person's
        <b> current salary in the system</b> goes up by that percentage on the date you choose. Pick a future date to prepare
        it ahead of the renewal: it is applied automatically on that day.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Excel sheet (.xlsx)" required hint="Columns: HR Code, Increase % (e.g. 10, 10% or 0.1)">
          <label className="input flex cursor-pointer items-center gap-2 truncate">
            <Upload className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="truncate">{file ? file.name : 'Choose file…'}</span>
            <input type="file" accept=".xlsx" className="hidden" onChange={(e) => { setFile(e.target.files?.[0] || null); setReport(null) }} />
          </label>
        </Field>
        <Field label="Effective date (day / month / year)" required
          hint={future ? `Scheduled: applied automatically in ${daysAhead} day${daysAhead === 1 ? '' : 's'}` : effectiveDate === today ? 'Applied today' : 'Back-dated: applied right away'}>
          <input type="date" className="input" value={effectiveDate} onChange={(e) => { setEffectiveDate(e.target.value); setReport(null) }} />
        </Field>
      </div>
      <div className="flex gap-2">
        <button className="btn-secondary" disabled={!file || !effectiveDate || busy} onClick={preview}>{busy && !confirm ? <Spinner className="h-4 w-4" /> : <FileSpreadsheet className="h-4 w-4" />}Preview</button>
        <button className="btn-primary" disabled={!report?.ready || busy} onClick={() => setConfirm(true)}>
          {future ? <><CalendarClock className="h-4 w-4" />Schedule {report?.ready ? report.ready + ' ' : ''}increase{report?.ready === 1 ? '' : 's'}</> : <><TrendingUp className="h-4 w-4" />Apply {report?.ready ? report.ready + ' ' : ''}increase{report?.ready === 1 ? '' : 's'}</>}
        </button>
      </div>

      {report && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Rows read" value={report.rowsRead} />
            <Stat label="Ready" value={report.ready} tone="text-emerald-600" />
            <Stat label="Skipped" value={report.skipped} tone={report.skipped ? 'text-amber-600' : ''} />
            <Stat label="Added to monthly salaries" value={plainAmount(report.monthlyIncrease)} />
          </div>
          <div className="flex gap-1.5">
            {[['all', 'All'], ['ready', 'Ready'], ['skipped', 'Skipped']].map(([k, label]) => (
              <button key={k} onClick={() => setShow(k)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${show === k ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{label}</button>
            ))}
          </div>
          <div className="max-h-80 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[34rem] table-fixed text-sm sm:min-w-0">
              <colgroup><col className="w-[34%]" /><col className="w-[18%]" /><col className="w-[12%]" /><col className="w-[18%]" /><col className="w-[18%]" /></colgroup>
              <thead className="sticky top-0 bg-white dark:bg-slate-900"><tr>
                <th className="th whitespace-normal">Employee</th><th className="th whitespace-normal text-right">Salary {future ? 'on that date' : 'now'}</th>
                <th className="th whitespace-normal text-right">Increase</th><th className="th whitespace-normal text-right">New salary</th><th className="th whitespace-normal">Result</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r) => (
                  <tr key={r.row} className={`align-top ${r.result === 'READY' ? '' : 'bg-amber-50/50 dark:bg-amber-500/5'}`}>
                    <td className="px-4 py-2">
                      {r.employeePk ? <Link to={`/employees/${r.employeePk}`} target="_blank" className="break-words font-medium hover:underline">{r.name}</Link> : <span className="text-slate-400">—</span>}
                      <p className="text-xs text-slate-500"><span className="font-mono">{r.hrCode || 'no code'}</span> · row {r.row}</p>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{r.currentSalary != null ? plainAmount(r.currentSalary) : '—'}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{r.pct != null ? `+${Number(r.pct)}%` : '—'}</td>
                    <td className="px-4 py-2 text-right font-semibold tabular-nums">{r.newSalary != null ? plainAmount(r.newSalary) : '—'}</td>
                    <td className="px-4 py-2 text-xs">
                      {r.result === 'READY'
                        ? <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" />Ready</span>
                        : <span className="inline-flex items-start gap-1 text-amber-700 dark:text-amber-300"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{r.message}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={apply} busy={busy} danger={false}
        title={future ? 'Schedule these increases?' : 'Apply these increases now?'} confirmLabel={future ? 'Schedule' : 'Apply now'}>
        <p><b>{report?.ready}</b> salar{report?.ready === 1 ? 'y' : 'ies'} will go up by the sheet's percentage
          {future ? <> on <b>{fmtDate(effectiveDate)}</b>. Until then nothing changes; you can cancel them under "Scheduled & applied".</> : <> now (effective {fmtDate(effectiveDate)}).</>}</p>
        <p>Monthly salaries rise by <b>{report && plainAmount(report.monthlyIncrease)}</b> in total. {report?.skipped ? `${report.skipped} row(s) are skipped.` : ''}</p>
      </ConfirmDialog>
    </div>
  )
}

function ScheduledTab() {
  const toast = useToast()
  const { version, refresh } = useSystem()
  const [rows, setRows] = useState(null)
  const [showApplied, setShowApplied] = useState(false)
  const [cancelling, setCancelling] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { api.get(`/api/salary-increases?includeApplied=${showApplied}`).then(setRows).catch(() => setRows([])) }, [version, showApplied])

  const batches = useMemo(() => {
    const m = new Map()
    ;(rows || []).forEach((r) => m.set(r.batchId, [...(m.get(r.batchId) || []), r]))
    return [...m.entries()]
  }, [rows])

  const cancel = async () => {
    setBusy(true)
    try {
      const q = cancelling.id ? `id=${cancelling.id}` : `batch=${encodeURIComponent(cancelling.batch)}`
      const r = await api.post(`/api/salary-increases/cancel?${q}`)
      toast.success('Increase cancelled', `${r.cancelled} scheduled increase(s) cancelled.`)
      setCancelling(null); refresh()
    } catch (e) { toast.error('Could not cancel', errorText(e)); setCancelling(null) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showApplied} onChange={(e) => setShowApplied(e.target.checked)} />Also show applied increases</label>
      {!rows ? <div className="flex justify-center p-6"><Spinner /></div> : batches.length === 0 ? (
        <p className="p-6 text-center text-sm text-slate-500">No {showApplied ? '' : 'scheduled '}increases.</p>
      ) : batches.map(([batch, list]) => {
        const pending = list.filter((r) => r.status === 'SCHEDULED')
        return (
          <section key={batch} className="rounded-xl border border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
              <p className="flex-1 text-sm"><b>{fmtDate(list[0].effectiveDate)}</b> · {list.length} people · <span className="font-mono text-xs text-slate-500">{batch}</span>
                {list[0].sourceFile && <span className="text-xs text-slate-500"> · {list[0].sourceFile}</span>}</p>
              {pending.length > 0 && <button className="btn-ghost px-2 py-1 text-xs text-rose-600" onClick={() => setCancelling({ batch, count: pending.length })}><Ban className="h-3.5 w-3.5" />Cancel all scheduled</button>}
            </div>
            <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto text-sm dark:divide-slate-800">
              {list.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                  <Link to={`/employees/${r.employeePk}`} className="min-w-0 flex-1 truncate hover:underline">{r.employeeName} <span className="font-mono text-xs text-slate-500">{r.employeeId}</span></Link>
                  <span className="tabular-nums">+{Number(r.increasePct)}%</span>
                  <span className="w-44 text-right text-xs tabular-nums text-slate-500">
                    {r.status === 'APPLIED' ? `${plainAmount(r.oldSalary)} → ${plainAmount(r.newSalary)}` : r.projectedSalary != null ? `→ ${plainAmount(r.projectedSalary)} (projected)` : ''}
                  </span>
                  <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${r.status === 'APPLIED' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300'}`}>
                    {r.status === 'APPLIED' ? 'Applied' : 'Scheduled'}
                  </span>
                  {r.status === 'SCHEDULED' && <button className="text-xs text-rose-600 hover:underline" onClick={() => setCancelling({ id: r.id, name: r.employeeName })}>Cancel</button>}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      <ConfirmDialog open={!!cancelling} onClose={() => setCancelling(null)} onConfirm={cancel} busy={busy} title="Cancel scheduled increase?" confirmLabel="Cancel increase">
        <p>{cancelling?.id ? <>The scheduled increase for <b>{cancelling.name}</b> will not be applied.</> : <>All <b>{cancelling?.count}</b> scheduled increases in this import will not be applied.</>} Applied increases are not affected.</p>
      </ConfirmDialog>
    </div>
  )
}

function Stat({ label, value, tone = '' }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
      <p className={`text-xl font-bold tabular-nums ${tone}`}>{value}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </div>
  )
}
