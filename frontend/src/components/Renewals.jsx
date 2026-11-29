import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Search, CalendarClock, RefreshCw, UserX, FileDown, CheckCircle2, XCircle, AlertTriangle, ChevronLeft, ChevronRight,
  FileText, BarChart3, Clock, Copy, Check, ArrowRight, X, CalendarDays,
} from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, todayIso } from '../format'
import { Empty, Field, Modal, Spinner } from './ui'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const SHORT = MONTHS.map((m) => m.slice(0, 3))
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`
const monthLabel = (s) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}` : '')
/** "Jan 04, 2027" for the monospace date columns. */
const monoDate = (iso) => { if (!iso) return '—'; const [y, m, d] = iso.split('-'); return `${SHORT[Number(m) - 1]} ${d}, ${y}` }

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

/** "Upcoming renewals" tab: who is due, select people, renew / not renewed in bulk, SPOC renewal list PDF. */
export default function Renewals() {
  const { version, refresh, date } = useSystem()
  const { can } = useAuth()
  const toast = useToast()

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

  const done = (title, res) => {
    setDialog(null)
    setResult({ title, data: res })
    if (res.succeeded) clear()
    refresh()
    if (res.failed === 0) toast.success(title, `${res.succeeded} done`)
    else toast.error(title, `${res.succeeded} done, ${res.failed} not done`)
  }

  const listLabel = late ? `overdue from before ${monthLabel(shownMonth)}` : `due in ${monthLabel(shownMonth)}`
  const dueTitle = isPo ? 'POs ending in' : 'Contracts ending in'
  const otherTitle = isPo ? 'Contracts ending in' : 'POs ending in'

  return (
    <div className="space-y-5">
      {/* view + month */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-white/10 dark:bg-white/[0.03]" role="tablist" aria-label="Renewal type">
            {[['CONTRACT', 'Contracts ending'], ['PO', 'POs ending']].map(([k, label]) => (
              <button key={k} role="tab" aria-selected={view === k} onClick={() => switchView(k)}
                className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${view === k ? 'bg-white text-slate-900 shadow-sm dark:bg-cyan-500/15 dark:text-white dark:shadow-[inset_0_0_0_1px_rgba(0,180,216,0.3)]' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'}`}>
                {label}
              </button>
            ))}
          </div>
          {late && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-600 dark:text-rose-300">
              Showing overdue from earlier months
              <button onClick={() => switchView(view)} className="rounded-full p-0.5 hover:bg-rose-500/20" aria-label="Back to the month list"><X className="h-3 w-3" /></button>
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2" aria-label="Month">
          <CalendarDays className="h-4 w-4 text-slate-400" />
          <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">Due in</span>
          <button className="btn-secondary h-9 w-9 p-0" onClick={() => step(-1)} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></button>
          <select className="input h-9 w-36 py-1" value={mon} onChange={(e) => pick(year, Number(e.target.value))} aria-label="Month">
            {MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
          </select>
          <select className="input h-9 w-24 py-1 font-mono" value={year} onChange={(e) => pick(Number(e.target.value), mon)} aria-label="Year">
            {(years.includes(year) ? years : [...years, year].sort()).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button className="btn-secondary h-9 w-9 p-0" onClick={() => step(1)} aria-label="Next month"><ChevronRight className="h-4 w-4" /></button>
          {shownMonth !== thisMonth && <button className="btn-ghost h-9 px-2.5 text-xs" onClick={() => { setMonth(null); clear() }}>This month</button>}
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
        <Kpi edge="#f59e0b" icon={CalendarClock} tone="amber" title={<>{dueTitle} {monthLabel(shownMonth)}</>}
          value={data ? (late ? (isPo ? data.poCount : data.contractCount) : rows.length) : '—'}
          sub={data && !late ? (rows.length ? `${rows.length - passed} still ahead · ${passed} already passed` : 'Nothing due this month') : `${isPo ? 'POs' : 'Contracts'} ending this month`}
          action={late ? { label: 'Show this month', onClick: () => switchView(view) } : null} big={CalendarClock} />
        <Kpi edge="#00b4d8" icon={FileText} tone="cyan" title={<>{otherTitle} {monthLabel(shownMonth)}</>}
          value={data ? (isPo ? data.contractCount : data.poCount) : '—'}
          action={{ label: `See the ${isPo ? 'Contracts ending' : 'POs ending'} view`, onClick: () => switchView(isPo ? 'CONTRACT' : 'PO') }} big={CalendarDays} />
        <Kpi edge="#ef4444" icon={AlertTriangle} tone="coral" title={<>Overdue from earlier months <span className="text-xs font-normal text-slate-400">({isPo ? 'PO ended' : 'contract ended'})</span></>}
          value={data ? data.overdueEarlier : '—'} sub="Still working, not renewed yet"
          action={data?.overdueEarlier && !late ? { label: 'View them', onClick: () => switchView(view, true) } : null} big={Clock} />
        <Kpi edge="#10b981" icon={BarChart3} tone="emerald" title="Active contracts"
          value={data ? data.activeContracts : '—'}
          sub={data ? `of ${data.activePeople} people still working${data.withoutDate ? ` · ${data.withoutDate} without a contract date` : ''}` : null}
          big={CheckCircle2} />
      </div>

      <div className="card overflow-hidden">
        {/* filters */}
        <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input h-11 pl-10" placeholder="Search by name, HR code, title, team, project, PO or SPOC…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search renewals" />
          </div>
          <select className="input h-11 lg:w-56" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
            <option value="">All projects</option>{projects.map((p) => <option key={p}>{p}</option>)}
          </select>
          <select className="input h-11 lg:w-56" value={spoc} onChange={(e) => setSpoc(e.target.value)} aria-label="SPOC">
            <option value="">All SPOCs</option>{spocs.map((p) => <option key={p}>{p}</option>)}
          </select>
        </div>

        {/* selection + bulk actions */}
        <div className="flex flex-col gap-3 px-4 pb-4 md:flex-row md:items-center md:justify-between">
          <p className="text-xs text-slate-500" aria-live="polite">
            {chosen.length ? <><b className="text-slate-800 dark:text-slate-100">{chosen.length} selected</b> · </> : null}
            <span className="font-mono">{shown.length}</span> of <span className="font-mono">{rows.length}</span> people {listLabel}
            {chosen.length > 0 && <button className="ml-2 font-semibold text-cyan-600 hover:underline dark:text-cyan-400" onClick={clear}>Clear selection</button>}
          </p>
          <div className="flex flex-wrap gap-2">
            {can.employees && <>
              <button className="btn-secondary h-11 px-4 dark:text-cyan-300" disabled={!chosen.length} onClick={() => setDialog({ kind: 'renew', rows: chosen })}>
                <RefreshCw className="h-4 w-4" />Renew{chosen.length ? ` (${chosen.length})` : ''}
              </button>
              <button className="btn-secondary h-11 px-4" disabled={!chosen.length} onClick={() => setDialog({ kind: 'end', rows: chosen })}>
                <UserX className="h-4 w-4" />Not renewed{chosen.length ? ` (${chosen.length})` : ''}
              </button>
            </>}
            <button className="btn-primary h-11 px-4" disabled={!chosen.length && !shown.length}
              title={chosen.length ? 'PDF of the selected people' : 'PDF of everyone shown'}
              onClick={() => setDialog({ kind: 'pdf', rows: chosen.length ? chosen : shown })}>
              <FileDown className="h-4 w-4" />Renewal list PDF{chosen.length ? ` (${chosen.length})` : ''}
            </button>
          </div>
        </div>

        {!isPo && data?.withoutDate > 0 && (
          <p className="flex flex-wrap items-start gap-2 border-t border-amber-500/20 bg-amber-500/[0.07] px-4 py-2.5 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1">{data.withoutDate} active {data.withoutDate === 1 ? 'person has' : 'people have'} no contract end date, so they can't appear here. Set it on the profile, or from the hire date: one year from joining, renewed yearly (joined 1 Feb 2025 → ends 31 Jan 2026). Dates already set are kept.</span>
            {can.employees && <button className="btn-secondary shrink-0 px-2 py-1 text-xs" disabled={filling} onClick={fillDates}>{filling ? 'Setting…' : 'Set from hire dates'}</button>}
          </p>
        )}

        {!data ? <div className="flex justify-center border-t border-slate-200 p-10 dark:border-white/[0.06]"><Spinner /></div> : shown.length === 0 ? (
          <div className="border-t border-slate-200 dark:border-white/[0.06]">
            <Empty icon={CalendarClock} title={late ? 'Nothing overdue' : 'No renewals due'}>
              {late ? 'Everyone from earlier months has been handled.' : <>{isPo ? 'No POs end in ' : 'No contracts end in '}{monthLabel(shownMonth)}. Try another month.</>}
            </Empty>
          </div>
        ) : (
          <>
            <table className="hidden w-full table-fixed border-t border-slate-200 xl:table dark:border-white/[0.06]">
              <colgroup>
                <col className="w-14" /><col className="w-[24%]" /><col className="w-[24%]" /><col className="w-[13%]" /><col className="w-[13%]" /><col className="w-[11%]" /><col className="w-[15%]" />
              </colgroup>
              <thead className="border-b border-slate-200 dark:border-white/[0.06]">
                <tr>
                  <th className="th pl-5"><Checkbox checked={allShownSelected} indeterminate={!allShownSelected && someShownSelected} onChange={toggleAll} label="Select all shown" /></th>
                  <th className="th">Employee</th><th className="th">Project / PO line</th><th className="th">SPOC</th>
                  <th className="th">{isPo ? 'PO end' : 'Contract end'}</th><th className="th">Days left</th><th className="th text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05]">
                {shown.map((r) => (
                  <tr key={r.id} className={`transition ${selected.has(r.id) ? 'bg-cyan-50/70 dark:bg-cyan-500/[0.06]' : 'hover:bg-slate-50 dark:hover:bg-white/[0.02]'}`}>
                    <td className="py-4 pl-5 pr-4"><Checkbox checked={selected.has(r.id)} onChange={() => toggle(r.id)} label={`Select ${r.fullName}`} /></td>
                    <td className="px-4 py-4"><Person r={r} /></td>
                    <td className="px-4 py-4"><PoCell r={r} onCopy={copyPo} /></td>
                    <td className="px-4 py-4 text-[15px] text-slate-700 dark:text-slate-100"><p className="truncate">{r.spocName || <span className="text-sm text-slate-400">Not set</span>}</p></td>
                    <td className="px-4 py-4">
                      <p className="font-mono text-[14px] text-slate-800 dark:text-slate-100">{monoDate(r.dueDate)}</p>
                      <EndNote r={r} isPo={isPo} />
                    </td>
                    <td className="px-4 py-4"><DaysLeft d={r.daysLeft} /></td>
                    <td className="px-4 py-4">
                      {can.employees && (
                        <div className="flex justify-center gap-2">
                          <button className="h-9 rounded-lg border border-cyan-500/40 px-3.5 text-sm font-semibold text-cyan-700 transition hover:bg-cyan-500/10 hover:shadow-[0_0_16px_-6px_rgba(0,180,216,0.8)] dark:text-white" onClick={() => setDialog({ kind: 'renew', rows: [r] })}>Renew</button>
                          <button className="h-9 rounded-lg border border-slate-300 px-3.5 text-sm font-semibold text-slate-700 transition hover:border-rose-500/50 hover:bg-rose-500/10 hover:text-rose-600 dark:border-white/15 dark:text-slate-200 dark:hover:text-rose-300" onClick={() => setDialog({ kind: 'end', rows: [r] })}>End</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* phones and tablets */}
            <div className="divide-y divide-slate-100 border-t border-slate-200 xl:hidden dark:divide-white/[0.05] dark:border-white/[0.06]">
              <label className="flex items-center gap-2.5 px-4 py-2.5 text-xs text-slate-500">
                <Checkbox checked={allShownSelected} indeterminate={!allShownSelected && someShownSelected} onChange={toggleAll} label="Select all shown" />Select all shown
              </label>
              {shown.map((r) => (
                <div key={r.id} className={`flex gap-3 p-4 ${selected.has(r.id) ? 'bg-cyan-50/70 dark:bg-cyan-500/[0.06]' : ''}`}>
                  <div className="pt-2"><Checkbox checked={selected.has(r.id)} onChange={() => toggle(r.id)} label={`Select ${r.fullName}`} /></div>
                  <div className="min-w-0 flex-1 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <Person r={r} />
                      <DaysLeft d={r.daysLeft} />
                    </div>
                    <PoCell r={r} onCopy={copyPo} />
                    <div className="flex flex-wrap items-end justify-between gap-2 text-xs text-slate-500">
                      <div>
                        <p>SPOC <span className="text-slate-700 dark:text-slate-200">{r.spocName || 'not set'}</span></p>
                        <p>{isPo ? 'PO ends' : 'Contract ends'} <span className="font-mono text-slate-700 dark:text-slate-200">{monoDate(r.dueDate)}</span></p>
                        <EndNote r={r} isPo={isPo} />
                      </div>
                      {can.employees && (
                        <div className="flex gap-2">
                          <button className="h-9 rounded-lg border border-cyan-500/40 px-3 text-sm font-semibold text-cyan-700 dark:text-white" onClick={() => setDialog({ kind: 'renew', rows: [r] })}>Renew</button>
                          <button className="h-9 rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-700 dark:border-white/15 dark:text-slate-200" onClick={() => setDialog({ kind: 'end', rows: [r] })}>End</button>
                        </div>
                      )}
                    </div>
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

const TONES = {
  amber: 'bg-amber-500/15 text-amber-500 ring-amber-500/30',
  cyan: 'bg-cyan-500/15 text-cyan-500 ring-cyan-500/30',
  coral: 'bg-rose-500/15 text-rose-500 ring-rose-500/30',
  emerald: 'bg-emerald-500/15 text-emerald-500 ring-emerald-500/30',
}

/** KPI card: coloured top edge, icon tile, monospace figure, optional "view" action and a faint illustrative icon. */
function Kpi({ edge, icon: Icon, tone, title, value, sub, action, big: Big }) {
  return (
    <div className="kpi p-5" style={{ '--edge': edge }}>
      <Big className="pointer-events-none absolute right-4 top-1/2 h-14 w-14 -translate-y-1/2 opacity-[0.14]" style={{ color: edge }} strokeWidth={1.4} aria-hidden="true" />
      <div className="relative flex items-start gap-3.5">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ${TONES[tone]}`}><Icon className="h-5 w-5" /></span>
        <div className="min-w-0 pr-10">
          <p className="text-[15px] font-medium leading-snug text-slate-700 dark:text-slate-100">{title}</p>
          <p className="mt-2 font-mono text-[34px] font-bold leading-none tracking-tight text-slate-900 dark:text-white">{value}</p>
          {sub && <p className="mt-2.5 text-[13px] text-slate-500 dark:text-slate-400">{sub}</p>}
          {action && (
            <button onClick={action.onClick} className="mt-2.5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-cyan-600 transition hover:gap-2 dark:text-cyan-400">
              {action.label}<ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function Checkbox({ checked, indeterminate = false, onChange, label }) {
  return (
    <input type="checkbox" checked={checked} onChange={onChange} aria-label={label}
      ref={(el) => { if (el) el.indeterminate = indeterminate }}
      className="h-[18px] w-[18px] cursor-pointer rounded-[5px] accent-cyan-500" />
  )
}

const AVATAR = ['from-sky-500 to-cyan-500', 'from-violet-500 to-indigo-500', 'from-emerald-500 to-teal-500', 'from-amber-500 to-orange-500', 'from-rose-500 to-pink-500', 'from-blue-500 to-sky-600']
const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()
const hue = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % AVATAR.length

function Person({ r }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-sm font-bold text-white shadow-[0_0_16px_-6px_rgba(0,180,216,0.7)] ${AVATAR[hue(r.fullName || '')]}`} aria-hidden="true">
        {initials(r.fullName || '?')}
      </span>
      <div className="min-w-0">
        <Link to={`/employees/${r.id}`} className="block truncate text-[15px] font-semibold text-slate-900 hover:text-cyan-600 dark:text-slate-100 dark:hover:text-cyan-400" title={r.fullName}>{r.fullName}</Link>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="chip max-w-full truncate" title={[r.role, r.team].filter(Boolean).join(' · ')}>{r.role}{r.team ? ` · ${r.team}` : ''}</span>
          <span className="font-mono text-[11px] text-slate-500">{r.hrCode}</span>
        </div>
      </div>
    </div>
  )
}

function PoCell({ r, onCopy }) {
  const [copied, setCopied] = useState(false)
  if (!r.poNumber) return <p className="text-sm text-slate-500">{r.projectName || '—'}<br /><span className="text-xs">Not on a PO</span></p>
  const copy = async () => { await onCopy(r.poNumber); setCopied(true); setTimeout(() => setCopied(false), 1500) }
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold text-slate-900 dark:text-slate-100">{r.projectName || '—'}</p>
        <p className="mt-0.5 break-words font-mono text-[12px] text-slate-500 dark:text-slate-400 xl:truncate" title={`${r.poNumber} · L${r.lineNumber}${r.lineDescription ? ` (${r.lineDescription})` : ''}${r.poEndDate ? ` · PO ends ${monoDate(r.poEndDate)}` : ''}`}>
          {r.poNumber} · L{r.lineNumber}{r.poEndDate ? ` · PO ends ${monoDate(r.poEndDate)}` : ''}
        </p>
      </div>
      <button onClick={copy} className="shrink-0 rounded-lg p-1.5 text-slate-400 transition hover:bg-cyan-500/10 hover:text-cyan-500" title={`Copy PO number ${r.poNumber}`} aria-label={`Copy PO number ${r.poNumber}`}>
        {copied ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
      </button>
    </div>
  )
}

/** The other date: in Contracts, flag a PO that ends first; in POs, show the contract end. */
function EndNote({ r, isPo }) {
  if (isPo) return r.contractEndDate
    ? <p className="mt-0.5 text-xs text-slate-500">Contract ends <span className="font-mono">{monoDate(r.contractEndDate)}</span></p>
    : <p className="mt-0.5 text-xs text-amber-600">No contract end date</p>
  if (r.poEndDate && r.poEndDate < r.dueDate) return <p className="mt-0.5 text-xs text-amber-600 dark:text-amber-400" title="The PO ends before the contract: extend the PO or move them">PO ends first: <span className="font-mono">{monoDate(r.poEndDate)}</span></p>
  if (!r.poNumber) return <p className="mt-0.5 text-xs text-slate-500">Not on a PO</p>
  return null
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

/** Days-left badge: coral overdue, amber within 30 days, emerald otherwise. */
function DaysLeft({ d }) {
  const late = d < 0
  const soon = !late && d <= 30
  const Icon = late ? AlertTriangle : soon ? Clock : CheckCircle2
  const cls = late ? 'border-rose-500/30 bg-rose-500/[0.12] text-rose-600 dark:text-rose-300'
    : soon ? 'border-amber-500/30 bg-amber-500/[0.12] text-amber-700 dark:text-amber-300'
    : 'border-emerald-500/30 bg-emerald-500/[0.12] text-emerald-700 dark:text-emerald-300'
  const text = late ? `${-d} ${-d === 1 ? 'day' : 'days'} overdue` : d === 0 ? 'Today' : `${d} ${d === 1 ? 'day' : 'days'}`
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 font-mono text-[13px] font-semibold ${cls}`}>
      <Icon className="h-3.5 w-3.5" />{text}
    </span>
  )
}
