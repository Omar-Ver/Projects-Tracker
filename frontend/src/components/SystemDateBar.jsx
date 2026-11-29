import { useRef, useState } from 'react'
import { CalendarDays, RotateCcw, Play, ChevronDown } from 'lucide-react'
import { api } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { addDays, fmtDate } from '../format'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const longDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${MONTHS[m - 1]} ${d}, ${y}` }

/** Green pulse = the real date is in use; amber = a simulated date. */
function LiveDot({ simulated }) {
  return (
    <span className={`h-2 w-2 shrink-0 rounded-full ${simulated ? 'bg-amber-400' : 'animate-pulse-dot bg-emerald-400'}`}
      title={simulated ? 'Simulated date in use' : 'Live: real date in use'} aria-hidden="true" />
  )
}

const pill = 'flex h-10 items-center rounded-xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.03]'

/**
 * System Date (daily cron simulator). Moving the date re-runs the lifecycle job on the server,
 * e.g. stepping past a Last Working Day turns RESIGNING into RESIGNED.
 */
export default function SystemDateBar() {
  const { date, setDate, refresh } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const input = useRef(null)

  if (!date) return <div className="text-sm text-slate-400">Connecting…</div>

  // Only administrators may move the date, and only while the simulator is on (Settings → Access & system).
  if (!can.admin || !date.simulationAllowed) {
    return (
      <div className={`${pill} gap-2.5 px-3 text-sm`} title="Today's date as used for resignations and invoices">
        <CalendarDays className="h-4 w-4 text-slate-400" />
        <span className="font-medium text-slate-700 dark:text-slate-100">{fmtDate(date.systemDate)}</span>
        {date.simulated && <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-600 dark:text-amber-300">Simulated</span>}
        <LiveDot simulated={date.simulated} />
      </div>
    )
  }

  const apply = async (fn) => {
    setBusy(true)
    try {
      const res = await fn()
      setDate(res.date)
      const msgs = res.lifecycle?.messages || []
      if (msgs.length) msgs.forEach((m) => toast.info('Status transition', m))
      else toast.success('System date updated', `Daily job ran for ${fmtDate(res.date.systemDate)} — no transitions.`)
      refresh()
    } catch (e) {
      toast.error('Could not change date', e.message)
    } finally {
      setBusy(false)
    }
  }

  const setTo = (d) => d && apply(() => api.put('/api/system/date', { date: d }))
  const reset = () => apply(() => api.del('/api/system/date'))
  const runJob = async () => {
    setBusy(true)
    try {
      const r = await api.post('/api/system/lifecycle/run')
      if (r.messages.length) r.messages.forEach((m) => toast.info('Status transition', m))
      else toast.success('Daily job complete', 'No employees were due for a status change.')
      refresh()
    } catch (e) { toast.error('Job failed', e.message) } finally { setBusy(false) }
  }
  const openPicker = () => { try { input.current?.showPicker() } catch { input.current?.focus() } }

  const stepBtn = 'h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:border-indigo-400 disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-100 dark:hover:border-cyan-500/40 dark:hover:bg-cyan-500/[0.06]'

  return (
    <div className="flex min-w-0 items-center gap-2">
      {/* date picker: the formatted date opens the native picker */}
      <div className={`${pill} relative shrink-0 gap-2 px-2.5 sm:gap-2.5 sm:px-3 ${date.simulated ? '!border-amber-400/50' : ''}`}>
        <CalendarDays className={`h-[18px] w-[18px] shrink-0 ${date.simulated ? 'text-amber-500' : 'text-slate-400 dark:text-slate-300'}`} />
        <button type="button" onClick={openPicker} disabled={busy} className="flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100"
          title="System date (daily cron simulator): change it to evaluate Last Working Days" aria-label={`System date ${longDate(date.systemDate)}. Change`}>
          <span className="whitespace-nowrap"><span className="xl:hidden">{fmtDate(date.systemDate)}</span><span className="hidden xl:inline">{longDate(date.systemDate)}</span></span>
          <ChevronDown className="hidden h-4 w-4 text-slate-400 sm:block" />
        </button>
        <input ref={input} type="date" value={date.systemDate} disabled={busy} onChange={(e) => setTo(e.target.value)}
          className="pointer-events-none absolute inset-0 opacity-0" tabIndex={-1} aria-hidden="true" />
        {date.simulated && <span className="hidden rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-600 dark:text-amber-300 xl:inline">Simulated</span>}
      </div>
      <div className="hidden items-center gap-1.5 lg:flex">
        <button className={stepBtn} disabled={busy} onClick={() => setTo(addDays(date.systemDate, 1))} title="Advance one day">+1d</button>
        <button className={stepBtn} disabled={busy} onClick={() => setTo(addDays(date.systemDate, 7))} title="Advance one week">+7d</button>
      </div>
      <span className="mx-1 hidden h-7 w-px bg-slate-200 dark:bg-white/10 lg:block" />
      <button className="hidden h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:text-slate-100 dark:hover:bg-white/[0.05] sm:flex"
        disabled={busy} onClick={runJob} title="Run the daily lifecycle job now" aria-label="Run the daily lifecycle job now">
        <Play className="h-4 w-4 fill-cyan-500 text-cyan-500" /><span className="hidden xl:inline">Run job</span><LiveDot simulated={date.simulated} />
      </button>
      {date.simulated && (
        <button className="hidden h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-amber-600 hover:bg-amber-500/10 dark:text-amber-300 lg:flex"
          disabled={busy} onClick={reset} title={`Back to the real date (${date.realDate})`}>
          <RotateCcw className="h-3.5 w-3.5" /> Today
        </button>
      )}
    </div>
  )
}
