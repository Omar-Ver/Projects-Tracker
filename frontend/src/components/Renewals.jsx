import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, CalendarClock, RefreshCw, UserX, FileDown, CheckCircle2, XCircle, AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, todayIso } from '../format'
import { Empty, Field, Modal, Spinner } from './ui'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`
const monthLabel = (s) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}` : '')

/** "Upcoming renewals" tab: who is due, select people, renew / not renewed in bulk, SPOC renewal list PDF. */
export default function Renewals() {
  const { version, refresh, date } = useSystem()
  const { can } = useAuth()
  const toast = useToast()

  const thisMonth = (date?.today || todayIso()).slice(0, 7)
  const [month, setMonth] = useState(null)        // yyyy-MM; null = this month
  const shownMonth = month || thisMonth
  const year = Number(shownMonth.slice(0, 4)), mon = Number(shownMonth.slice(5, 7))
  const step = (n) => { const d = new Date(Date.UTC(year, mon - 1 + n, 1)); setMonth(ym(d.getUTCFullYear(), d.getUTCMonth() + 1)); setSelected(new Set()) }
  const pick = (y, m) => { setMonth(ym(y, m)); setSelected(new Set()) }
  const thisYear = Number(thisMonth.slice(0, 4))
  const years = Array.from({ length: 7 }, (_, i) => thisYear - 2 + i)
  const [view, setView] = useState('CONTRACT')   // CONTRACT = contracts ending, PO = POs ending
  const [filling, setFilling] = useState(false)
  const [data, setData] = useState(null)
  const [q, setQ] = useState('')
  const [project, setProject] = useState('')
  const [spoc, setSpoc] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [dialog, setDialog] = useState(null)   // { kind: 'renew' | 'end' | 'pdf', rows }
  const [result, setResult] = useState(null)   // { title, data }

  useEffect(() => {
    setData(null)
    api.get('/api/employees/renewals' + qs({ month: shownMonth, type: view })).then(setData).catch(() => setData({ rows: [], withoutDate: 0 }))
  }, [shownMonth, view, version])
  const isPo = view === 'PO'

  const fillDates = async () => {
    setFilling(true)
    try {
      const r = await api.post('/api/employees/renewals/fill-contract-dates')
      toast.success('Contract end dates set', `${r.filled} set from hire dates (one year from joining, renewed yearly)`)
      refresh()
    } catch (e) { toast.error('Could not set the dates', errorText(e)) } finally { setFilling(false) }
  }

  const rows = data?.rows || []
  const projects = useMemo(() => [...new Set(rows.map((r) => r.projectName).filter(Boolean))].sort(), [rows])
  const spocs = useMemo(() => [...new Set(rows.map((r) => r.spocName || 'No SPOC set'))].sort(), [rows])
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return rows.filter((r) => (!project || r.projectName === project)
      && (!spoc || (r.spocName || 'No SPOC set') === spoc)
      && (!needle || [r.fullName, r.hrCode, r.role, r.team, r.projectName, r.poNumber, r.spocName, r.lineDescription]
        .some((x) => x && String(x).toLowerCase().includes(needle))))
  }, [rows, q, project, spoc])

  // keep the selection to people still in the list
  useEffect(() => {
    setSelected((s) => new Set([...s].filter((id) => rows.some((r) => r.id === id))))
  }, [rows])

  const chosen = rows.filter((r) => selected.has(r.id))
  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.id))
  const toggleAll = () => setSelected((s) => {
    const n = new Set(s)
    if (allShownSelected) shown.forEach((r) => n.delete(r.id)); else shown.forEach((r) => n.add(r.id))
    return n
  })
  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  const overdue = rows.filter((r) => r.daysLeft < 0).length
  const upcoming = rows.length - overdue

  const done = (title, res) => {
    setDialog(null)
    setResult({ title, data: res })
    if (res.succeeded) setSelected(new Set())
    refresh()
    if (res.failed === 0) toast.success(title, `${res.succeeded} done`)
    else toast.error(title, `${res.succeeded} done, ${res.failed} not done`)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900" role="tablist" aria-label="Renewal type">
          {[['CONTRACT', 'Contracts ending', data?.contractCount], ['PO', 'POs ending', data?.poCount]].map(([k, label, n]) => (
            <button key={k} role="tab" aria-selected={view === k} onClick={() => { setView(k); setSelected(new Set()) }}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${view === k ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'}`}>
              {label}{n !== undefined && <span className="ml-1.5 rounded-full bg-slate-200 px-1.5 text-xs dark:bg-slate-800">{n}</span>}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">{isPo
          ? 'People whose PO ends in the chosen month: extend the PO, move them to another PO, or end their contract.'
          : 'Contracts ending in the chosen month, by contract end date (one year from joining, renewed yearly).'}</p>
      </div>
      <div className="card flex flex-wrap items-center gap-2 p-3">
        <CalendarClock className="h-4 w-4 text-slate-400" />
        <span className="text-sm font-semibold">Due in</span>
        <button className="btn-ghost px-2 py-1" onClick={() => step(-1)} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button>
        <select className="input w-36 py-1.5" value={mon} onChange={(e) => pick(year, Number(e.target.value))} aria-label="Month">
          {MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
        </select>
        <select className="input w-24 py-1.5" value={year} onChange={(e) => pick(Number(e.target.value), mon)} aria-label="Year">
          {(years.includes(year) ? years : [...years, year].sort()).map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <button className="btn-ghost px-2 py-1" onClick={() => step(1)} aria-label="Next month"><ChevronRight className="h-4 w-4" /></button>
        {shownMonth !== thisMonth && <button className="btn-secondary px-2.5 py-1 text-xs" onClick={() => { setMonth(null); setSelected(new Set()) }}>This month</button>}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label={`Due in ${monthLabel(shownMonth)}`} value={rows.length} tone={rows.length ? 'text-amber-600' : ''}
          sub={rows.length ? `${upcoming} still ahead · ${overdue} already passed` : null} />
        <Stat label={`${isPo ? 'Contracts' : 'POs'} ending in ${monthLabel(shownMonth)}`} value={isPo ? (data?.contractCount ?? 0) : (data?.poCount ?? 0)}
          sub={`See the ${isPo ? 'Contracts ending' : 'POs ending'} view`} />
        <Stat label={isPo ? 'Overdue from earlier months (PO ended)' : 'Overdue from earlier months (contract ended)'} value={data?.overdueEarlier ?? 0}
          tone={data?.overdueEarlier ? 'text-rose-600' : ''} sub="Still working, not renewed yet" />
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-slate-800 xl:flex-row xl:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search by name, HR code, title, team, project, PO or SPOC…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search renewals" />
          </div>
          <select className="input xl:w-44" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
            <option value="">All projects</option>{projects.map((p) => <option key={p}>{p}</option>)}
          </select>
          <select className="input xl:w-44" value={spoc} onChange={(e) => setSpoc(e.target.value)} aria-label="SPOC">
            <option value="">All SPOCs</option>{spocs.map((p) => <option key={p}>{p}</option>)}
          </select>
        </div>

        {/* selection bar */}
        <div className="flex flex-col gap-2 border-b border-slate-100 px-4 py-2.5 text-sm dark:border-slate-800 md:flex-row md:items-center md:justify-between">
          <p className="text-xs text-slate-500">
            {chosen.length ? <><b className="text-slate-800 dark:text-slate-100">{chosen.length} selected</b> · </> : null}
            {shown.length} of {rows.length} people due in {monthLabel(shownMonth)}
            {chosen.length > 0 && <button className="ml-2 text-indigo-600 hover:underline" onClick={() => setSelected(new Set())}>Clear selection</button>}
          </p>
          <div className="flex flex-wrap gap-2">
            {can.employees && <>
              <button className="btn-secondary" disabled={!chosen.length} onClick={() => setDialog({ kind: 'renew', rows: chosen })}>
                <RefreshCw className="h-4 w-4" />Renew{chosen.length ? ` (${chosen.length})` : ''}
              </button>
              <button className="btn-secondary text-rose-600" disabled={!chosen.length} onClick={() => setDialog({ kind: 'end', rows: chosen })}>
                <UserX className="h-4 w-4" />Not renewed{chosen.length ? ` (${chosen.length})` : ''}
              </button>
            </>}
            <button className="btn-primary" disabled={!chosen.length && !shown.length}
              title={chosen.length ? 'PDF of the selected people' : 'PDF of everyone shown'}
              onClick={() => setDialog({ kind: 'pdf', rows: chosen.length ? chosen : shown })}>
              <FileDown className="h-4 w-4" />Renewal list PDF{chosen.length ? ` (${chosen.length})` : ''}
            </button>
          </div>
        </div>

        {!isPo && data?.withoutDate > 0 && (
          <p className="flex items-start gap-2 border-b border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="flex-1">{data.withoutDate} active {data.withoutDate === 1 ? 'person has' : 'people have'} no contract end date, so they can't appear here. Set it on the profile, or from the hire date: one year from joining, renewed yearly (joined 1 Feb 2025 → ends 31 Jan 2026). Dates already set are kept.</span>
            {can.employees && <button className="btn-secondary shrink-0 px-2 py-1 text-xs" disabled={filling} onClick={fillDates}>{filling ? 'Setting…' : 'Set from hire dates'}</button>}
          </p>
        )}

        {!data ? <div className="flex justify-center p-10"><Spinner /></div> : shown.length === 0 ? (
          <Empty icon={CalendarClock} title="No renewals due">{isPo ? 'No POs end in ' : 'No contracts end in '}{monthLabel(shownMonth)}. Try another month.</Empty>
        ) : (
          <>
            <table className="hidden w-full table-fixed divide-y divide-slate-200 xl:table dark:divide-slate-800">
              <colgroup>
                <col className="w-10" /><col className="w-[23%]" /><col className="w-[22%]" /><col className="w-[15%]" /><col className="w-[15%]" /><col className="w-[11%]" /><col className="w-[14%]" />
              </colgroup>
              <thead className="bg-slate-50 dark:bg-slate-900/50">
                <tr>
                  <th className="th"><input type="checkbox" checked={allShownSelected} onChange={toggleAll} aria-label="Select all shown" /></th>
                  <th className="th">Candidate</th><th className="th">Project / PO line</th><th className="th">SPOC</th>
                  <th className="th">{isPo ? 'PO end' : 'Contract end'}</th><th className="th text-right">Days left</th><th className="th text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {shown.map((r) => (
                  <tr key={r.id} className={selected.has(r.id) ? 'bg-indigo-50/60 dark:bg-indigo-950/20' : 'hover:bg-slate-50 dark:hover:bg-slate-900/40'}>
                    <td className="px-4 py-3"><input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.fullName}`} /></td>
                    <td className="px-4 py-3 text-sm">
                      <Link to={`/employees/${r.id}`} className="font-medium text-slate-900 hover:text-indigo-600 dark:text-slate-100">{r.fullName}</Link>
                      <p className="truncate text-xs text-slate-500">{r.hrCode} · {r.role}{r.team ? ` · ${r.team}` : ''}</p>
                    </td>
                    <td className="px-4 py-3 text-sm">
                      <p className="truncate">{r.projectName || '—'}</p>
                      <p className="truncate text-xs text-slate-500">{r.poNumber ? `${r.poNumber} · L${r.lineNumber}` : 'Not on a PO'}{r.poEndDate ? ` · PO ends ${fmtDate(r.poEndDate)}` : ''}</p>
                    </td>
                    <td className="px-4 py-3 text-sm"><p className="truncate">{r.spocName || <span className="text-slate-400">Not set</span>}</p></td>
                    <td className="px-4 py-3 text-sm">
                      {fmtDate(r.dueDate)}
                      <EndNote r={r} isPo={isPo} />
                    </td>
                    <td className="px-4 py-3 text-right text-sm"><DaysLeft d={r.daysLeft} /></td>
                    <td className="px-4 py-3 text-right">
                      {can.employees && (
                        <div className="flex justify-end gap-1">
                          <button className="btn-ghost px-2 py-1 text-xs text-indigo-600" onClick={() => setDialog({ kind: 'renew', rows: [r] })}>Renew</button>
                          <button className="btn-ghost px-2 py-1 text-xs text-rose-600" onClick={() => setDialog({ kind: 'end', rows: [r] })}>End</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* phones and tablets */}
            <div className="divide-y divide-slate-100 xl:hidden dark:divide-slate-800">
              <label className="flex items-center gap-2 px-4 py-2 text-xs text-slate-500">
                <input type="checkbox" checked={allShownSelected} onChange={toggleAll} />Select all shown
              </label>
              {shown.map((r) => (
                <div key={r.id} className={`flex gap-3 p-4 ${selected.has(r.id) ? 'bg-indigo-50/60 dark:bg-indigo-950/20' : ''}`}>
                  <input type="checkbox" className="mt-1" checked={selected.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.fullName}`} />
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <Link to={`/employees/${r.id}`} className="font-medium">{r.fullName}</Link>
                      <DaysLeft d={r.daysLeft} />
                    </div>
                    <p className="text-xs text-slate-500">{r.hrCode} · {r.role}{r.team ? ` · ${r.team}` : ''}</p>
                    <p className="mt-1 text-xs text-slate-500">{r.projectName || '—'}{r.poNumber ? ` · ${r.poNumber} L${r.lineNumber}` : ''} · SPOC {r.spocName || 'not set'}</p>
                    <div className="text-xs">{isPo ? 'PO ends' : 'Contract ends'} {fmtDate(r.dueDate)}<EndNote r={r} isPo={isPo} /></div>
                    {can.employees && (
                      <div className="mt-2 flex gap-2">
                        <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setDialog({ kind: 'renew', rows: [r] })}>Renew</button>
                        <button className="btn-secondary px-2 py-1 text-xs text-rose-600" onClick={() => setDialog({ kind: 'end', rows: [r] })}>Not renewed</button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {dialog?.kind === 'renew' && <RenewModal rows={dialog.rows} asOf={data?.asOf} onClose={() => setDialog(null)} onDone={(r) => done('Contracts renewed', r)} />}
      {dialog?.kind === 'end' && <EndModal rows={dialog.rows} asOf={data?.asOf} onClose={() => setDialog(null)} onDone={(r) => done('Not renewed', r)} />}
      {dialog?.kind === 'pdf' && <PdfModal rows={dialog.rows} onClose={() => setDialog(null)} />}
      {result && <ResultModal title={result.title} data={result.data} onClose={() => setResult(null)} />}
    </div>
  )
}

function Stat({ label, value, tone = '', sub }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </div>
  )
}

/** The other date: in Contracts, flag a PO that ends first; in POs, show the contract end. */
function EndNote({ r, isPo }) {
  if (isPo) return r.contractEndDate
    ? <p className="text-xs text-slate-500">Contract ends {fmtDate(r.contractEndDate)}</p>
    : <p className="text-xs text-amber-600">No contract end date</p>
  if (r.poEndDate && r.poEndDate < r.dueDate) return <p className="text-xs text-amber-600" title="The PO ends before the contract: extend the PO or move them">PO ends first: {fmtDate(r.poEndDate)}</p>
  if (!r.poNumber) return <p className="text-xs text-slate-500">Not on a PO</p>
  return null
}

function DaysLeft({ d }) {
  if (d < 0) return <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">{-d} {-d === 1 ? 'day' : 'days'} overdue</span>
  if (d === 0) return <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">Today</span>
  const tone = d <= 30 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${tone}`}>{d} {d === 1 ? 'day' : 'days'}</span>
}

function PeopleList({ rows }) {
  return (
    <ul className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 text-sm dark:border-slate-800">
      {rows.map((r) => (
        <li key={r.id} className="flex justify-between gap-2 border-b border-slate-100 px-3 py-1.5 last:border-0 dark:border-slate-800">
          <span className="truncate">{r.fullName} <span className="text-xs text-slate-500">{r.hrCode}</span></span>
          <span className="shrink-0 text-xs text-slate-500">ends {fmtDate(r.dueDate)}</span>
        </li>
      ))}
    </ul>
  )
}

function RenewModal({ rows, asOf, onClose, onDone }) {
  const [mode, setMode] = useState('months')
  const [months, setMonths] = useState(12)
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const past = rows.filter((r) => r.poEndDate && (mode === 'months'
    ? newEndFor(r.dueDate, months) > r.poEndDate
    : date && date > r.poEndDate))
  const submit = async () => {
    setBusy(true); setError('')
    try {
      const body = { employeeIds: rows.map((r) => r.id), ...(mode === 'months' ? { months: Number(months) } : { newEndDate: date }) }
      onDone(await api.post('/api/employees/renewals/renew', body))
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Renew ${rows.length === 1 ? rows[0].fullName : `${rows.length} contracts`}`} width="max-w-xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy || (mode === 'months' ? !(months > 0) : !date)} onClick={submit}>{busy ? 'Renewing…' : 'Renew'}</button></>}>
      <div className="space-y-4">
        <PeopleList rows={rows} />
        <div className="space-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" checked={mode === 'months'} onChange={() => setMode('months')} />
            Extend each contract by
            <select className="input w-28 py-1" value={months} onChange={(e) => { setMonths(Number(e.target.value)); setMode('months') }}>
              {[3, 6, 9, 12, 18, 24].map((m) => <option key={m} value={m}>{m} months</option>)}
            </select>
            <span className="text-xs text-slate-500">from its current end date</span>
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" checked={mode === 'date'} onChange={() => setMode('date')} />
            Renew everyone until
            <input type="date" className="input w-44 py-1" min={asOf} value={date} onChange={(e) => { setDate(e.target.value); setMode('date') }} />
          </label>
        </div>
        {past.length > 0 && (
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>The new end date runs past the PO end for {past.length === 1 ? past[0].fullName : `${past.length} people`} ({[...new Set(past.map((r) => r.poNumber))].join(', ')}). The renewal is still saved; extend the PO or move them before it ends.</span>
          </p>
        )}
        {error && <p className="text-sm text-rose-600">{error}</p>}
      </div>
    </Modal>
  )
}

function newEndFor(iso, months) {
  const [y, m, d] = iso.split('-').map(Number)
  const target = new Date(Date.UTC(y, m - 1 + Number(months), 1))
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(d, last))
  return target.toISOString().slice(0, 10)
}

function EndModal({ rows, asOf, onClose, onDone }) {
  // keep: null = not decided yet. The position decision is required for everyone.
  const [items, setItems] = useState(() => rows.map((r) => ({ ...r, lwd: r.dueDate && r.dueDate >= (asOf || '') ? r.dueDate : (asOf || r.dueDate || ''), keep: null })))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (id, patch) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const setAll = (patch) => setItems((xs) => xs.map((x) => ({ ...x, ...patch })))
  const undecided = items.filter((x) => x.keep === null || !x.lwd).length
  const submit = async () => {
    setBusy(true); setError('')
    try {
      onDone(await api.post('/api/employees/renewals/terminate', {
        items: items.map((x) => ({ employeeId: x.id, lastWorkingDay: x.lwd, keepPosition: x.keep })),
      }))
    } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Not renewing ${rows.length === 1 ? rows[0].fullName : `${rows.length} contracts`}`} width="max-w-4xl"
      footer={<><span className="mr-auto self-center text-xs text-slate-500">{undecided ? `${undecided} still need a decision` : 'Ready'}</span>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-danger" disabled={busy || undecided > 0} onClick={submit}>{busy ? 'Saving…' : `Set last working day${rows.length > 1 ? 's' : ''}`}</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-300">
          Each person gets a last working day (reason "Contract not renewed"). Because they sit on a PO line item, choose what happens to their position:
          <b> keep it</b> to open a vacancy on the same line for a replacement, or <b>close it</b> to release the slot.
          You can undo this from the person's profile by removing the last working day.
        </p>
        {rows.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-900/50">
            <span className="font-semibold">Apply to all:</span>
            <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setAll({ keep: true })}>Keep all positions</button>
            <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setAll({ keep: false })}>Close all positions</button>
            <span className="ml-2">Last working day</span>
            <input type="date" className="input w-40 py-1 text-xs" onChange={(e) => e.target.value && setAll({ lwd: e.target.value })} aria-label="Last working day for everyone" />
            <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setItems((xs) => xs.map((x) => ({ ...x, lwd: x.dueDate || x.lwd })))}>Use each contract end</button>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="text-left text-xs text-slate-500">
              <th className="py-1.5 pr-2">Candidate</th><th className="py-1.5 pr-2">PO line</th><th className="py-1.5 pr-2">Last working day</th><th className="py-1.5">Position after they leave</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((x) => (
                <tr key={x.id}>
                  <td className="py-2 pr-2"><p className="font-medium">{x.fullName}</p><p className="text-xs text-slate-500">{x.hrCode} · {x.role}</p></td>
                  <td className="py-2 pr-2 text-xs text-slate-500">{x.poNumber ? <>{x.poNumber} · L{x.lineNumber}<br />{x.lineDescription}</> : 'Not on a PO'}</td>
                  <td className="py-2 pr-2"><input type="date" className="input w-40 py-1" value={x.lwd} onChange={(e) => set(x.id, { lwd: e.target.value })} aria-label={`Last working day for ${x.fullName}`} /></td>
                  <td className="py-2">
                    <div className="inline-flex rounded-lg border border-slate-200 p-0.5 text-xs dark:border-slate-700" role="radiogroup" aria-label={`Position for ${x.fullName}`}>
                      <button role="radio" aria-checked={x.keep === true} disabled={!x.poNumber}
                        className={`rounded-md px-2.5 py-1 font-semibold ${x.keep === true ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
                        onClick={() => set(x.id, { keep: true })}>Remains (vacancy)</button>
                      <button role="radio" aria-checked={x.keep === false}
                        className={`rounded-md px-2.5 py-1 font-semibold ${x.keep === false ? 'bg-rose-600 text-white' : 'text-slate-600 dark:text-slate-300'}`}
                        onClick={() => set(x.id, { keep: false })}>Closed</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {error && <p className="text-rose-600">{error}</p>}
      </div>
    </Modal>
  )
}

function PdfModal({ rows, onClose }) {
  const toast = useToast()
  const [heading, setHeading] = useState('')
  const [busy, setBusy] = useState(false)
  const groups = useMemo(() => {
    const m = new Map()
    rows.forEach((r) => { const k = r.spocName || 'No SPOC set'; m.set(k, (m.get(k) || 0) + 1) })
    return [...m.entries()].sort()
  }, [rows])
  const download = async () => {
    setBusy(true)
    try {
      await api.download('/api/employees/renewals/pdf' + qs({ ids: rows.map((r) => r.id).join(','), spoc: heading.trim() }))
      onClose()
    } catch (e) { toast.error('Could not create the PDF', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Renewal list PDF · ${rows.length} ${rows.length === 1 ? 'candidate' : 'candidates'}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={download}><FileDown className="h-4 w-4" />{busy ? 'Creating…' : 'Download PDF'}</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-300">
          Columns: project, candidate name, HR code, job title, team and renewal date (when the current contract ends). Each SPOC gets their own section, headed
          "For SPOC: name", taken from the SPOC on each person's PO.
        </p>
        <ul className="rounded-lg border border-slate-200 text-sm dark:border-slate-800">
          {groups.map(([name, n]) => (
            <li key={name} className="flex justify-between border-b border-slate-100 px-3 py-1.5 last:border-0 dark:border-slate-800">
              <span className={name === 'No SPOC set' ? 'text-amber-600' : ''}>{name}</span><span className="text-xs text-slate-500">{n} {n === 1 ? 'person' : 'people'}</span>
            </li>
          ))}
        </ul>
        <Field label="Heading SPOC (optional)" hint="Fill in to put everyone in one list for this SPOC instead of grouping by PO SPOC">
          <input className="input" value={heading} onChange={(e) => setHeading(e.target.value)} placeholder={groups.length === 1 && groups[0][0] !== 'No SPOC set' ? groups[0][0] : 'e.g. Ahmed Ali'} />
        </Field>
      </div>
    </Modal>
  )
}

function ResultModal({ title, data, onClose }) {
  return (
    <Modal open onClose={onClose} title={`${title}: ${data.succeeded} done${data.failed ? `, ${data.failed} not done` : ''}`} width="max-w-2xl"
      footer={<button className="btn-primary" onClick={onClose}>Close</button>}>
      <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {data.results.map((r) => (
          <li key={r.employeeId} className="flex gap-2 py-2">
            {r.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />}
            <div><p className="font-medium">{r.fullName || `#${r.employeeId}`} <span className="text-xs text-slate-500">{r.hrCode}</span></p>
              <p className={`text-xs ${r.ok ? 'text-slate-500' : 'text-rose-600'}`}>{r.message}</p></div>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
