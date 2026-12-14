import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Search, CalendarClock, CalendarDays, RefreshCw, UserRound, Download, CheckCircle2, XCircle, AlertTriangle, ChevronLeft, ChevronRight,
  CircleAlert, Activity, Clock3, Copy, Check, X,
} from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, todayIso } from '../format'
import { Field, Modal, Spinner } from './ui'
import { ExcelExportButton } from './ExcelExport'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const SHORT = MONTHS.map((m) => m.slice(0, 3))
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`
const monthLabel = (s) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}` : '')
/** "Jan 04, 2027" for the monospace date columns. */
const monoDate = (iso) => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${SHORT[Number(m) - 1]} ${d}, ${y}` }
const cx = (...c) => c.filter(Boolean).join(' ')

/** Copy text; works on plain-http office deployments too, where navigator.clipboard is unavailable. */
async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return }
  const t = document.createElement('textarea')
  t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0'
  document.body.appendChild(t); t.select()
  const ok = document.execCommand('copy')
  t.remove()
  if (!ok) throw new Error('Copy is not available in this browser')
}

// design tokens (dark values from the command-center design; light values keep light mode usable)
const groupBox = 'flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-1.5 dark:border-white/[.09] dark:bg-[#0f1b30]/80 dark:backdrop-blur'
const pillSelect = 'rounded-lg bg-slate-100 px-3 py-2 text-[13px] text-slate-700 outline-none focus:ring-1 focus:ring-cyan-400 dark:bg-[#17253a] dark:text-slate-200'
const field = 'h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white text-[13px] text-slate-800 outline-none transition placeholder:text-slate-500 focus:border-cyan-400/50 focus:ring-2 focus:ring-cyan-400/10 dark:border-white/[.1] dark:bg-[#17253a]/90 dark:text-slate-200'
const toolBtn = 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[.12] dark:bg-white/[.025] dark:text-slate-300'

/** "Upcoming renewals" tab: who is due, select people, renew / not renewed in bulk, SPOC renewal list PDF. */
export default function Renewals() {
  const { version, refresh, date } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()

  const thisMonth = (date?.systemDate || todayIso()).slice(0, 7)
  const [month, setMonth] = useState(null)        // yyyy-MM; null = this month
  const shownMonth = month || thisMonth
  const year = Number(shownMonth.slice(0, 4)), mon = Number(shownMonth.slice(5, 7))
  const [view, setView] = useState('CONTRACT')   // CONTRACT = contracts ending, PO = POs ending
  const [late, setLate] = useState(false)        // list people overdue from earlier months instead
  const [filling, setFilling] = useState(false)
  const [data, setData] = useState(null)
  const [q, setQ] = useState('')
  const [project, setProject] = useState('')
  const [spoc, setSpoc] = useState('')
  const [selected, setSelected] = useState(() => new Set())
  const [dialog, setDialog] = useState(null)   // { kind: 'renew' | 'end' | 'pdf', rows }
  const [result, setResult] = useState(null)   // { title, data }
  const clear = () => setSelected(new Set())
  const step = (n) => { const d = new Date(Date.UTC(year, mon - 1 + n, 1)); setMonth(ym(d.getUTCFullYear(), d.getUTCMonth() + 1)); clear() }
  const pick = (y, m) => { setMonth(ym(y, m)); clear() }
  const thisYear = Number(thisMonth.slice(0, 4))
  const years = Array.from({ length: 7 }, (_, i) => thisYear - 2 + i)
  const switchView = (v, overdueList = false) => { setView(v); setLate(overdueList); clear() }

  useEffect(() => {
    setData(null)
    api.get('/api/employees/renewals' + qs({ month: shownMonth, type: view, overdue: late || undefined }))
      .then(setData).catch(() => setData({ rows: [], withoutDate: 0 }))
  }, [shownMonth, view, late, version])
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
  const someShownSelected = shown.some((r) => selected.has(r.id))
  const toggleAll = () => setSelected((s) => {
    const n = new Set(s)
    if (allShownSelected) shown.forEach((r) => n.delete(r.id)); else shown.forEach((r) => n.add(r.id))
    return n
  })
  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  const passed = rows.filter((r) => r.daysLeft < 0).length
  const copyPo = async (po) => {
    try { await copyText(po); toast.success('PO number copied', po) } catch (e) { toast.error('Could not copy', e.message) }
  }
  const bulk = (kind) => {
    if (!chosen.length) { toast.info('Select at least one employee first'); return }
    setDialog({ kind, rows: chosen })
  }

  const done = (title, res) => {
    setDialog(null)
    setResult({ title, data: res })
    if (res.succeeded) clear()
    refresh()
    if (res.failed === 0) toast.success(title, `${res.succeeded} done`)
    else toast.error(title, `${res.succeeded} done, ${res.failed} not done`)
  }

  const windowLabel = late ? `before ${monthLabel(shownMonth)} (overdue)` : monthLabel(shownMonth)

  return (
    <div className="space-y-5">
      {/* view + month */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className={groupBox} role="tablist" aria-label="Renewal type">
            {[['CONTRACT', 'Contracts ending'], ['PO', 'POs ending']].map(([k, label]) => (
              <button key={k} role="tab" aria-selected={view === k && !late} onClick={() => switchView(k)}
                className={cx('rounded-lg border px-3 py-2 text-[13px] font-semibold transition',
                  view === k && !late ? 'border-cyan-300/15 bg-cyan-400/10 text-cyan-700 dark:text-cyan-200' : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/[.04] dark:hover:text-slate-100')}>
                {label}
              </button>
            ))}
          </div>
          {late && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/20 bg-rose-400/10 px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-200">
              <CircleAlert size={14} />Overdue from earlier months
              <button onClick={() => switchView(view)} className="rounded-full p-0.5 hover:bg-rose-400/20" aria-label="Back to the month list"><X size={13} /></button>
            </span>
          )}
        </div>
        <div className={groupBox} aria-label="Month">
          <button className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/[.05] dark:hover:text-white" onClick={() => step(-1)} aria-label="Previous month"><ChevronLeft size={16} /></button>
          <select className={pillSelect} value={mon} onChange={(e) => pick(year, Number(e.target.value))} aria-label="Month">
            {MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
          </select>
          <select className={pillSelect} value={year} onChange={(e) => pick(Number(e.target.value), mon)} aria-label="Year">
            {(years.includes(year) ? years : [...years, year].sort()).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/[.05] dark:hover:text-white" onClick={() => step(1)} aria-label="Next month"><ChevronRight size={16} /></button>
          <button onClick={() => { setMonth(null); setLate(false); clear() }} disabled={shownMonth === thisMonth && !late}
            className="whitespace-nowrap rounded-lg border border-cyan-300/15 bg-cyan-400/10 px-3 py-2 text-xs font-semibold text-cyan-700 transition hover:bg-cyan-400/15 disabled:opacity-50 dark:text-cyan-200">This month</button>
        </div>
      </div>

      {/* KPI cards */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard icon={CalendarClock} tone="amber" label={`${isPo ? 'POs' : 'Contracts'} ending in ${monthLabel(shownMonth)}`}
          value={data ? (isPo ? data.poCount : data.contractCount) : '—'}
          detail={data && !late && rows.length ? `${rows.length - passed} still ahead · ${passed} already passed` : 'Due this month'}
          onClick={() => switchView(view)} />
        <KpiCard icon={CalendarDays} tone="cyan" label={`${isPo ? 'Contracts' : 'POs'} ending in ${monthLabel(shownMonth)}`}
          value={data ? (isPo ? data.contractCount : data.poCount) : '—'}
          detail={`See the ${isPo ? 'Contracts ending' : 'POs ending'} view`}
          onClick={() => switchView(isPo ? 'CONTRACT' : 'PO')} />
        <KpiCard icon={CircleAlert} tone="red" label={`Overdue from earlier months (${isPo ? 'PO ended' : 'contract ended'})`}
          value={data ? data.overdueEarlier : '—'} detail="Still working, not renewed yet"
          onClick={() => switchView(view, true)} />
        <KpiCard icon={Activity} tone="emerald" label="Active contracts"
          value={data ? data.activeContracts : '—'}
          detail={data ? `of ${data.activePeople} people still working${data.withoutDate ? ` · ${data.withoutDate} without a contract date` : ''}` : ''}
          onClick={() => navigate('/employees?tab=employees')} />
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/[.09] dark:bg-[#0d182a]/85 dark:shadow-[0_18px_55px_rgba(0,0,0,.18)] dark:backdrop-blur-md">
        {/* filters */}
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-white/[.08] xl:flex-row xl:items-center">
          <div className="relative min-w-0 flex-1">
            <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, HR code, title, team, project, PO or SPOC…"
              className={`${field} pl-10 pr-4`} aria-label="Search renewals" />
          </div>
          <div className="grid grid-cols-2 gap-2 xl:flex">
            <select value={project} onChange={(e) => setProject(e.target.value)} className={`${field} px-3 xl:w-48`} aria-label="Project">
              <option value="">All projects</option>{projects.map((p) => <option key={p}>{p}</option>)}
            </select>
            <select value={spoc} onChange={(e) => setSpoc(e.target.value)} className={`${field} px-3 xl:w-48`} aria-label="SPOC">
              <option value="">All SPOCs</option>{spocs.map((p) => <option key={p}>{p}</option>)}
            </select>
          </div>
        </div>

        {/* status + bulk actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-white/[.08]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500" aria-live="polite">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span className="font-mono">{shown.length}</span> records <span className="text-slate-300 dark:text-slate-700">/</span> Renewal window: {windowLabel}
            {chosen.length > 0 && <>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="font-semibold text-cyan-700 dark:text-cyan-200">{chosen.length} selected</span>
              <button className="text-slate-500 underline underline-offset-2 hover:text-slate-900 dark:hover:text-white" onClick={clear}>clear</button>
            </>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ExcelExportButton key={chosen.length} className={toolBtn} label={chosen.length ? `Export (${chosen.length})` : 'Export'} source="RENEWALS"
              selected={chosen.map((r) => ({ id: r.id, label: r.fullName }))} renewal={{ month: shownMonth, type: view, overdue: late }} />
            {can.emp.resign && <>
              <button onClick={() => bulk('renew')} className={`${toolBtn} hover:border-emerald-400/30 hover:bg-emerald-400/10 hover:text-emerald-700 dark:hover:text-emerald-200`}>
                <RefreshCw size={14} />Renew{chosen.length ? ` (${chosen.length})` : ''}
              </button>
              <button onClick={() => bulk('end')} className={`${toolBtn} hover:border-rose-400/30 hover:bg-rose-400/10 hover:text-rose-700 dark:hover:text-rose-200`}>
                <UserRound size={14} />Not renewed{chosen.length ? ` (${chosen.length})` : ''}
              </button>
            </>}
            <button disabled={!chosen.length && !shown.length} title={chosen.length ? 'PDF or Excel list of the selected people' : 'PDF or Excel list of everyone shown'}
              onClick={() => setDialog({ kind: 'pdf', rows: chosen.length ? chosen : shown })}
              className="inline-flex h-8 items-center gap-2 rounded-lg bg-gradient-to-r from-[#00b4d8] to-[#0ea5e9] px-3.5 text-xs font-bold text-[#03111c] shadow-[0_5px_20px_rgba(14,165,233,.15)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
              <Download size={15} />Renewal list{chosen.length ? ` (${chosen.length})` : ''}
            </button>
          </div>
        </div>

        {!isPo && data?.withoutDate > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-amber-400/15 bg-amber-400/[.06] px-4 py-2.5 text-xs text-amber-700 dark:text-amber-200">
            <AlertTriangle size={14} className="shrink-0" />
            <span className="min-w-0 flex-1">{data.withoutDate} active {data.withoutDate === 1 ? 'person has' : 'people have'} no contract end date, so they can't appear here. Set it on the profile, or from the hire date: one year from joining, renewed yearly (joined 1 Feb 2025 → ends 31 Jan 2026). Dates already set are kept.</span>
            {can.emp.resign && <button className={`${toolBtn} hover:border-amber-400/30`} disabled={filling} onClick={fillDates}>{filling ? 'Setting…' : 'Set from hire dates'}</button>}
          </div>
        )}

        {/* table (tablet and up: scrolls sideways inside the card when narrow) */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[1020px] border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-[.13em] text-slate-500 dark:border-white/[.08] dark:bg-white/[.018]">
                <th className="w-10 px-4 py-3"><Checkbox checked={allShownSelected} indeterminate={!allShownSelected && someShownSelected} onChange={toggleAll} label="Select all rows" /></th>
                <th className="px-3 py-3">Employee</th><th className="px-3 py-3">Project / PO line</th><th className="px-3 py-3">SPOC</th>
                <th className="px-3 py-3">{isPo ? 'PO end' : 'Contract end'}</th><th className="px-3 py-3">Days left</th><th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className={cx('group border-b border-slate-100 transition-colors last:border-0 dark:border-white/[.065]',
                  selected.has(r.id) ? 'bg-cyan-400/[.06]' : 'hover:bg-cyan-300/[.05] dark:hover:bg-cyan-300/[.035]')}>
                  <td className="px-4 py-4"><Checkbox checked={selected.has(r.id)} onChange={() => toggle(r.id)} label={`Select ${r.fullName}`} /></td>
                  <td className="px-3 py-4"><Person r={r} /></td>
                  <td className="px-3 py-4"><PoLine r={r} onCopy={copyPo} /></td>
                  <td className="px-3 py-4 text-[13px] text-slate-600 dark:text-slate-300">{r.spocName || <span className="text-slate-400 dark:text-slate-600">Not set</span>}</td>
                  <td className="px-3 py-4">
                    <div className="font-mono text-xs text-slate-600 dark:text-slate-300">{monoDate(r.dueDate)}</div>
                    <EndNote r={r} isPo={isPo} />
                  </td>
                  <td className="px-3 py-4"><StatusBadge daysLeft={r.daysLeft} /></td>
                  <td className="px-4 py-4"><RowActions show={can.emp.resign} onRenew={() => setDialog({ kind: 'renew', rows: [r] })} onEnd={() => setDialog({ kind: 'end', rows: [r] })} /></td>
                </tr>
              ))}
              {data && shown.length === 0 && <tr><td colSpan="7" className="px-4 py-12 text-center text-[13px] text-slate-500">{rows.length ? 'No employees match the current filters.' : late ? 'Nothing overdue from earlier months.' : `No ${isPo ? 'POs' : 'contracts'} end in ${monthLabel(shownMonth)}.`}</td></tr>}
              {!data && <tr><td colSpan="7" className="px-4 py-12"><div className="flex justify-center"><Spinner /></div></td></tr>}
            </tbody>
          </table>
        </div>

        {/* phones: one card per person */}
        <div className="divide-y divide-slate-100 md:hidden dark:divide-white/[.065]">
          {shown.length > 0 && (
            <label className="flex items-center gap-2.5 px-4 py-3 text-xs text-slate-500">
              <Checkbox checked={allShownSelected} indeterminate={!allShownSelected && someShownSelected} onChange={toggleAll} label="Select all rows" />Select all
            </label>
          )}
          {shown.map((r) => (
            <div key={r.id} className={cx('flex gap-3 p-4', selected.has(r.id) && 'bg-cyan-400/[.06]')}>
              <div className="pt-2.5"><Checkbox checked={selected.has(r.id)} onChange={() => toggle(r.id)} label={`Select ${r.fullName}`} /></div>
              <div className="min-w-0 flex-1 space-y-3">
                <div className="flex items-start justify-between gap-2"><Person r={r} /><StatusBadge daysLeft={r.daysLeft} /></div>
                <PoLine r={r} onCopy={copyPo} alwaysShowCopy />
                <div className="flex flex-wrap items-end justify-between gap-2 text-xs text-slate-500">
                  <div>
                    <div>SPOC <span className="text-slate-700 dark:text-slate-300">{r.spocName || 'not set'}</span></div>
                    <div>{isPo ? 'PO ends' : 'Contract ends'} <span className="font-mono text-slate-700 dark:text-slate-300">{monoDate(r.dueDate)}</span></div>
                    <EndNote r={r} isPo={isPo} />
                  </div>
                  <RowActions show={can.emp.resign} onRenew={() => setDialog({ kind: 'renew', rows: [r] })} onEnd={() => setDialog({ kind: 'end', rows: [r] })} />
                </div>
              </div>
            </div>
          ))}
          {data && shown.length === 0 && <div className="px-4 py-12 text-center text-[13px] text-slate-500">{rows.length ? 'No employees match the current filters.' : `Nothing due in ${windowLabel}.`}</div>}
          {!data && <div className="flex justify-center py-12"><Spinner /></div>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 text-[11px] text-slate-500 dark:border-white/[.08] dark:text-slate-600">
          <span>Showing {shown.length} of {rows.length} records</span>
          <span className="font-mono">ADVANSYS ESC <span className="text-slate-300 dark:text-slate-700">/</span> WORKFORCE CONTROL</span>
        </div>
      </section>

      {dialog?.kind === 'renew' && <RenewModal rows={dialog.rows} asOf={data?.asOf} onClose={() => setDialog(null)} onDone={(r) => done('Contracts renewed', r)} />}
      {dialog?.kind === 'end' && <EndModal rows={dialog.rows} asOf={data?.asOf} onClose={() => setDialog(null)} onDone={(r) => done('Not renewed', r)} />}
      {dialog?.kind === 'pdf' && <PdfModal rows={dialog.rows} onClose={() => setDialog(null)} />}
      {result && <ResultModal title={result.title} data={result.data} onClose={() => setResult(null)} />}
    </div>
  )
}

const TONES = {
  cyan: { line: 'from-cyan-400 to-blue-500', tile: 'bg-cyan-400/10 text-cyan-600 dark:text-cyan-200' },
  amber: { line: 'from-amber-400 to-orange-500', tile: 'bg-amber-400/10 text-amber-600 dark:text-amber-200' },
  red: { line: 'from-rose-400 to-red-500', tile: 'bg-rose-400/10 text-rose-600 dark:text-rose-200' },
  emerald: { line: 'from-emerald-400 to-teal-500', tile: 'bg-emerald-400/10 text-emerald-600 dark:text-emerald-200' },
}

/** KPI card from the design: 1px gradient top edge, icon tile on the right, "View details →" slides in on hover. */
function KpiCard({ icon: Icon, label, value, detail, tone = 'cyan', onClick }) {
  const t = TONES[tone]
  return (
    <button onClick={onClick}
      className="group relative min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm backdrop-blur-md transition duration-200 hover:-translate-y-0.5 hover:border-cyan-300/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/50 dark:border-white/[.09] dark:bg-[#0f1b30]/80 dark:shadow-[0_10px_35px_rgba(0,0,0,.12)] dark:hover:border-cyan-300/30 dark:hover:bg-[#12223a]">
      <div className={`absolute inset-x-0 top-0 h-px bg-gradient-to-r opacity-80 ${t.line}`} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-slate-500 dark:text-slate-400">{label}</div>
          <div className="mt-2 font-mono text-[27px] font-semibold leading-none tracking-tight text-slate-900 dark:text-white">{value}</div>
        </div>
        <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${t.tile}`}><Icon size={16} /></div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-500">
        <span className="min-w-0">{detail}</span>
        <span className="shrink-0 translate-x-1 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100">View details →</span>
      </div>
    </button>
  )
}

function Checkbox({ checked, indeterminate = false, onChange, label }) {
  return (
    <input type="checkbox" checked={checked} onChange={onChange} aria-label={label}
      ref={(el) => { if (el) el.indeterminate = indeterminate }}
      className="h-3.5 w-3.5 cursor-pointer accent-cyan-400" />
  )
}

const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()

function Person({ r }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-cyan-300/15 bg-gradient-to-br from-[#183d5b] to-[#14243a] text-xs font-bold text-cyan-100" aria-hidden="true">
        {initials(r.fullName || '?')}
      </div>
      <div className="min-w-0">
        <Link to={`/employees/${r.id}`} className="block max-w-[240px] truncate text-[13px] font-semibold text-slate-800 hover:text-cyan-600 dark:text-slate-100 dark:hover:text-cyan-200" title={r.fullName}>{r.fullName}</Link>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
          <span className="truncate">{r.role}</span>
          {r.team && <><span className="text-slate-300 dark:text-slate-700">·</span><span className="chip">{r.team}</span></>}
          <span className="text-slate-300 dark:text-slate-700">·</span><span className="font-mono">{r.hrCode}</span>
        </div>
      </div>
    </div>
  )
}

/** Project, then "PO · line · PO ends …" in mono with a copy button that fades in on row hover. */
function PoLine({ r, onCopy, alwaysShowCopy = false }) {
  const [copied, setCopied] = useState(false)
  if (!r.poNumber) return <div><div className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">{r.projectName || '—'}</div><div className="mt-1 text-[11px] text-slate-500">Not on a PO</div></div>
  const copy = async () => { await onCopy(r.poNumber); setCopied(true); setTimeout(() => setCopied(false), 1500) }
  return (
    <div className="min-w-0">
      <div className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">{r.projectName || '—'}</div>
      <div className="mt-1 flex items-center gap-1 font-mono text-[11px] text-slate-500" title={r.lineDescription ? `Line ${r.lineNumber}: ${r.lineDescription}` : undefined}>
        <span className="whitespace-nowrap">{r.poNumber} · L{r.lineNumber}{r.poEndDate ? ` · PO ends ${monoDate(r.poEndDate)}` : ''}</span>
        <button onClick={copy} title={`Copy PO number ${r.poNumber}`} aria-label={`Copy PO number ${r.poNumber}`}
          className={cx('ml-1 rounded p-1 text-slate-400 transition hover:bg-cyan-400/10 hover:text-cyan-600 focus:opacity-100 dark:text-slate-600 dark:hover:text-cyan-200',
            !alwaysShowCopy && 'opacity-0 group-hover:opacity-100')}>
          {copied ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
        </button>
      </div>
    </div>
  )
}

/** The other date: in Contracts, flag a PO that ends first; in POs, show the contract end. */
function EndNote({ r, isPo }) {
  if (isPo) return r.contractEndDate
    ? <div className="mt-1 text-[11px] text-slate-500">Contract ends <span className="font-mono">{monoDate(r.contractEndDate)}</span></div>
    : <div className="mt-1 text-[11px] text-amber-600 dark:text-amber-300">No contract end date</div>
  if (r.poEndDate && r.poEndDate < r.dueDate) return <div className="mt-1 text-[11px] text-amber-600 dark:text-amber-300" title="The PO ends before the contract: extend the PO or move them">PO ends first: <span className="font-mono">{monoDate(r.poEndDate)}</span></div>
  return null
}

/** Days-left badge: red when overdue, amber within 30 days, emerald otherwise. */
function StatusBadge({ daysLeft: d }) {
  const late = d < 0
  const soon = !late && d <= 30
  const cls = late ? 'border-rose-400/20 bg-rose-400/10 text-rose-600 dark:text-rose-200'
    : soon ? 'border-amber-400/20 bg-amber-400/10 text-amber-700 dark:text-amber-200'
    : 'border-emerald-400/20 bg-emerald-400/10 text-emerald-700 dark:text-emerald-200'
  const text = late ? `${-d} ${-d === 1 ? 'day' : 'days'} overdue` : d === 0 ? 'Today' : `${d} ${d === 1 ? 'day' : 'days'}`
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 font-mono text-xs font-semibold ${cls}`}>
      {late ? <CircleAlert size={13} /> : <Clock3 size={13} />}{text}
    </span>
  )
}

function RowActions({ show, onRenew, onEnd }) {
  if (!show) return null
  return (
    <div className="flex justify-end gap-1.5">
      <button onClick={onRenew} className="rounded-lg border border-transparent px-2.5 py-1.5 text-xs font-semibold text-cyan-700 transition hover:border-emerald-400/20 hover:bg-emerald-400/10 hover:text-emerald-700 dark:text-cyan-200 dark:hover:text-emerald-200">Renew</button>
      <button onClick={onEnd} className="rounded-lg border border-transparent px-2.5 py-1.5 text-xs font-semibold text-slate-500 transition hover:border-rose-400/20 hover:bg-rose-400/10 hover:text-rose-700 dark:text-slate-400 dark:hover:text-rose-200">End</button>
    </div>
  )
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
        items: items.map((x) => ({ employeeId: x.id, lastWorkingDay: x.lwd, keepPosition: x.keep, reason: (x.reason || '').trim() || null })),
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
          Each person gets a last working day and the status <b>Contract ending</b> (then <b>Contract ended</b>; they are counted with the resigned).
          The reason is "Contract not renewed" unless you type another one. Because they sit on a PO line item, choose what happens to their position:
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
            <span className="ml-2">Reason</span>
            <input className="input w-48 py-1 text-xs" placeholder="Contract not renewed" maxLength={500} onChange={(e) => setAll({ reason: e.target.value })} aria-label="Reason for everyone" />
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead><tr className="text-left text-xs text-slate-500">
              <th className="py-1.5 pr-2">Candidate</th><th className="py-1.5 pr-2">PO line</th><th className="py-1.5 pr-2">Last working day</th><th className="py-1.5 pr-2">Reason</th><th className="py-1.5">Position after they leave</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((x) => (
                <tr key={x.id}>
                  <td className="py-2 pr-2"><p className="font-medium">{x.fullName}</p><p className="text-xs text-slate-500">{x.hrCode} · {x.role}</p></td>
                  <td className="py-2 pr-2 text-xs text-slate-500">{x.poNumber ? <>{x.poNumber} · L{x.lineNumber}<br />{x.lineDescription}</> : 'Not on a PO'}</td>
                  <td className="py-2 pr-2"><input type="date" className="input w-40 py-1" value={x.lwd} onChange={(e) => set(x.id, { lwd: e.target.value })} aria-label={`Last working day for ${x.fullName}`} /></td>
                  <td className="py-2 pr-2"><input className="input w-48 py-1" placeholder="Contract not renewed" maxLength={500} value={x.reason || ''}
                    onChange={(e) => set(x.id, { reason: e.target.value })} aria-label={`Reason for ${x.fullName}`} title="Leave empty for &quot;Contract not renewed&quot;" /></td>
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

const XLSX_FIELDS_KEY = 'poms.renewal.xlsx.fields'   // remembered per browser
const readFields = () => { try { return JSON.parse(localStorage.getItem(XLSX_FIELDS_KEY) || 'null') || {} } catch { return {} } }

/** Renewal list download: PDF (one section per SPOC) or Excel (HR renewal sheet). */
function PdfModal({ rows, onClose }) {
  const toast = useToast()
  const [format, setFormat] = useState('pdf')
  const [heading, setHeading] = useState('')
  const [fields, setFields] = useState(() => ({ businessUnit: '', department: '', directManager: '', ...readFields() }))
  const [busy, setBusy] = useState(false)
  const groups = useMemo(() => {
    const m = new Map()
    rows.forEach((r) => { const k = r.spocName || 'No SPOC set'; m.set(k, (m.get(k) || 0) + 1) })
    return [...m.entries()].sort()
  }, [rows])
  const ids = rows.map((r) => r.id).join(',')
  const setField = (k) => (e) => setFields((x) => ({ ...x, [k]: e.target.value }))
  const download = async () => {
    setBusy(true)
    try {
      if (format === 'pdf') await api.download('/api/employees/renewals/pdf' + qs({ ids, spoc: heading.trim() }))
      else {
        try { localStorage.setItem(XLSX_FIELDS_KEY, JSON.stringify(fields)) } catch { /* not remembered */ }
        await api.download('/api/employees/renewals/xlsx' + qs({ ids, businessUnit: fields.businessUnit.trim(), department: fields.department.trim(), directManager: fields.directManager.trim() }))
      }
      onClose()
    } catch (e) { toast.error(`Could not create the ${format === 'pdf' ? 'PDF' : 'Excel sheet'}`, errorText(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={`Renewal list · ${rows.length} ${rows.length === 1 ? 'candidate' : 'candidates'}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={download}><Download size={16} />{busy ? 'Creating…' : format === 'pdf' ? 'Download PDF' : 'Download Excel'}</button></>}>
      <div className="space-y-4 text-sm">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-white/10 dark:bg-white/[.03]" role="radiogroup" aria-label="Format">
          {[['pdf', 'PDF'], ['xlsx', 'Excel sheet']].map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={format === k} onClick={() => setFormat(k)}
              className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition ${format === k ? 'bg-white text-slate-900 shadow-sm dark:bg-cyan-400/10 dark:text-cyan-200 dark:shadow-none' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100'}`}>{label}</button>
          ))}
        </div>
        {format === 'pdf' ? <>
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
        </> : <>
          <p className="text-slate-600 dark:text-slate-300">
            One sheet in the HR renewal format: Project, HR Code, Full Name, Short Name, Business Unit, Department, Team, Direct Manager,
            Title, Hiring Date and Contract End Date, in hiring-date order.
          </p>
          <p className="text-xs text-slate-500">Business unit, department and direct manager aren't stored per person, so they're filled in for every row from here (remembered on this computer).</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Business unit"><input className="input" value={fields.businessUnit} onChange={setField('businessUnit')} placeholder="e.g. Business Solutions" /></Field>
            <Field label="Department"><input className="input" value={fields.department} onChange={setField('department')} placeholder="e.g. Offshoring Services" /></Field>
            <Field label="Direct manager"><input className="input" value={fields.directManager} onChange={setField('directManager')} placeholder="e.g. Ahmed Osman" /></Field>
          </div>
        </>}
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

