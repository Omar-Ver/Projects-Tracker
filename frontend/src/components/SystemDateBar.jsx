import { useState } from 'react'
import { CalendarClock, Play, RotateCcw } from 'lucide-react'
import { api } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { addDays, fmtDate } from '../format'

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const shortDay = (d) => `${Number(d.slice(8))} ${MONTHS_SHORT[Number(d.slice(5, 7)) - 1]}`   // phones
const group = 'flex items-center gap-2 rounded-xl border border-slate-300 bg-white p-1.5 dark:border-white/[.14] dark:bg-white/[.05]'
const step = 'rounded-md px-2 py-1 text-[13px] font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-[#4e5058]/30 dark:hover:text-white'

/** Pulsing badge: cyan "Simulation" on the real date, amber "Simulated" when the date has been moved. */
function ModeBadge({ simulated, label }) {
  return (
    <span className={`ml-1 flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-bold uppercase tracking-wider ${simulated ? 'bg-amber-400/10 text-amber-600 dark:text-amber-200' : 'bg-cyan-400/10 text-cyan-700 dark:text-cyan-200'}`}
      title={simulated ? 'You are looking at a simulated date. Only you see it' : 'Real date in use'}>
      <span className={`h-1.5 w-1.5 animate-pulse rounded-full ${simulated ? 'bg-amber-300' : 'bg-cyan-300'}`} />{label}
    </span>
  )
}

/** Under the top bar while this user looks at another day. */
export function SimulatedBar() {
  const { date, setDate, refresh } = useSystem()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  if (!date?.simulated) return null
  const back = async () => {
    setBusy(true)
    try { const r = await api.del('/api/system/date'); setDate(r.date); refresh() } catch (e) { toast.error('Could not change date', e.message) } finally { setBusy(false) }
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-amber-300/60 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-400/20 dark:bg-[#33291a] dark:text-amber-100 sm:px-6" role="status">
      <CalendarClock className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 basis-56">You are looking at <b>{fmtDate(date.systemDate)}</b>. Only you see this date, and nothing can be saved until you go back.</span>
      <button type="button" disabled={busy} onClick={back} className="flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-400/70 px-3 py-1 font-semibold hover:bg-amber-100 disabled:opacity-60 dark:border-amber-300/40 dark:hover:bg-amber-400/10"><RotateCcw size={14} />Back to today</button>
    </div>
  )
}

/**
 * System Date (daily cron simulator). Moving the date shows this user, and nobody else, the app as of that day,
 * e.g. past a Last Working Day RESIGNING is RESIGNED. Nothing is saved.
 */
export default function SystemDateBar() {
  const { date, setDate, refresh } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [running, setRunning] = useState(false)

  if (!date) return <div className="text-[13px] text-slate-400">Connecting…</div>

  // Only administrators or people given "Simulate the system date" may move it, and only while the simulator is on (Settings → Access & system).
  if (!can.simulate || !date.simulationAllowed) {
    return (
      <div className={group} title="Today's date as used for resignations and invoices">
        <span className="hidden sm:block"><ModeBadge simulated={date.simulated} label={date.simulated ? 'Simulated' : 'Today'} /></span>
        <span className="whitespace-nowrap px-1 font-mono text-xs text-slate-600 dark:text-slate-300"><span className="sm:hidden">{shortDay(date.systemDate)}</span><span className="hidden sm:inline">{fmtDate(date.systemDate)}</span></span>
      </div>
    )
  }

  const apply = async (fn) => {
    setBusy(true)
    try {
      const res = await fn()
      setDate(res.date)
      const msgs = res.lifecycle?.messages || []
      if (msgs.length) msgs.forEach((m) => toast.info(res.date.simulated ? `By ${fmtDate(res.date.systemDate)}` : 'Status transition', m))
      else toast.success(res.date.simulated ? `You are looking at ${fmtDate(res.date.systemDate)}` : 'Back to today', res.date.simulated ? 'Only you see this date. Nobody changes status by then.' : 'You see the real date again.')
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
    setRunning(true)
    try {
      const r = await api.post('/api/system/lifecycle/run')
      if (r.messages.length) r.messages.forEach((m) => toast.info('Status transition', m))
      else toast.success('Simulation job completed', 'No employees were due for a status change.')
      refresh()
    } catch (e) { toast.error('Job failed', e.message) } finally { setRunning(false) }
  }

  return (
    <>
      {/* gives up parts as the bar narrows (step buttons, then the label, then the button text) instead of sliding under the icons */}
      <div className={`${group} hidden min-w-0 sm:flex`}>
        <span className="hidden lg:contents"><ModeBadge simulated={date.simulated} label={date.simulated ? 'Simulated' : 'Simulation'} /></span>
        <span className={`ml-1.5 h-2 w-2 shrink-0 animate-pulse rounded-full lg:hidden ${date.simulated ? 'bg-amber-400' : 'bg-cyan-400'}`} title={date.simulated ? 'Simulated date' : 'Simulation'} />
        <input aria-label="Simulation date" type="date" value={date.systemDate} disabled={busy}
          onChange={(e) => setTo(e.target.value)}
          title="Look at the app as of another day. Only you see it, and nothing is saved"
          className="w-[140px] bg-transparent px-1 font-mono text-[13px] font-medium text-slate-800 outline-none dark:text-slate-100 dark:[color-scheme:dark]" />
        <span className="hidden xl:contents">
          <span className="mx-1 h-4 w-px bg-slate-200 dark:bg-white/10" />
          <button className={step} disabled={busy} onClick={() => setTo(addDays(date.systemDate, 1))} title="Advance one day">+1d</button>
          <button className={step} disabled={busy} onClick={() => setTo(addDays(date.systemDate, 7))} title="Advance one week">+7d</button>
        </span>
        {date.simulated && (
          <button className={`${step} flex shrink-0 items-center gap-1`} disabled={busy} onClick={reset} title={`Back to the real date (${date.realDate})`} aria-label="Back to today">
            <RotateCcw size={13} /><span className="hidden xl:inline">Today</span>
          </button>
        )}
        {!date.simulated && <button onClick={runJob} disabled={running || busy}
          className="ml-1 flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-gradient-to-r from-cyan-500 to-sky-500 px-3 py-1.5 text-xs font-bold text-[#04111d] shadow-[0_0_18px_rgba(14,165,233,.18)] transition hover:brightness-110 disabled:opacity-60 dark:bg-none dark:bg-[#5865f2] dark:text-white dark:shadow-none dark:hover:bg-[#4752c4] dark:hover:brightness-100"
          title="Run the daily lifecycle job now" aria-label="Run job">
          <Play size={13} fill="currentColor" /><span className="hidden md:inline">{running ? 'Running…' : 'Run job'}</span>
        </button>}
      </div>
      {/* phones: badge + run job */}
      <div className="flex min-w-0 items-center gap-1.5 sm:hidden">
        <span className={`h-2 w-2 shrink-0 animate-pulse rounded-full max-[359px]:hidden ${date.simulated ? 'bg-amber-300' : 'bg-cyan-300'}`} />
        <span className="whitespace-nowrap font-mono text-xs font-semibold">{shortDay(date.systemDate)}</span>
        {!date.simulated && <button onClick={runJob} disabled={running} title="Run the daily lifecycle job now" aria-label="Run job"
          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-cyan-500 px-2 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-60 dark:bg-[#5865f2] dark:text-white">
          <Play size={12} fill="currentColor" /><span className="max-[389px]:hidden">{running ? 'Running…' : 'Run job'}</span>
        </button>}
      </div>
    </>
  )
}
