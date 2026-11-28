import { useState } from 'react'
import { CalendarClock, RotateCcw, ChevronRight, Play } from 'lucide-react'
import { api } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { addDays, fmtDate } from '../format'

/**
 * System Date (daily cron simulator). Moving the date re-runs the lifecycle job on the server,
 * e.g. stepping past a Last Working Day turns RESIGNING into RESIGNED.
 */
export default function SystemDateBar() {
  const { date, setDate, refresh } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  if (!date) return <div className="text-sm text-slate-400">Connecting…</div>

  // Only administrators may move the date, and only while the simulator is on (Settings → Access & system).
  if (!can.admin || !date.simulationAllowed) {
    return (
      <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400" title="Today's date as used for resignations and invoices">
        <CalendarClock className="h-4 w-4" />
        <span className="hidden md:inline">Today</span>
        <span className="font-semibold text-slate-700 dark:text-slate-200">{fmtDate(date.systemDate)}</span>
        {date.simulated && <span className="rounded-md bg-amber-200/70 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">Simulated</span>}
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
    try {
      const r = await api.post('/api/system/lifecycle/run')
      if (r.messages.length) r.messages.forEach((m) => toast.info('Status transition', m))
      else toast.success('Daily job complete', 'No employees were due for a status change.')
      refresh()
    } catch (e) { toast.error('Job failed', e.message) }
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 ${
        date.simulated ? 'border-amber-400/60 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10' : 'border-slate-200 dark:border-slate-800'
      }`}>
        <CalendarClock className={`h-4 w-4 shrink-0 ${date.simulated ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'}`} />
        <span className="hidden text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 md:inline">System date</span>
        <input
          type="date"
          value={date.systemDate}
          disabled={busy || !date.simulationAllowed}
          onChange={(e) => setTo(e.target.value)}
          className="w-[8.5rem] bg-transparent text-sm font-semibold outline-none"
          aria-label="System date"
          title="Daily cron simulator: change the date to evaluate Last Working Days"
        />
        {date.simulated && <span className="hidden rounded-md bg-amber-200/70 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 sm:inline">Simulated</span>}
      </div>
      {date.simulationAllowed && (
        <div className="hidden items-center gap-1 sm:flex">
          <button className="btn-ghost px-2 py-1.5 text-xs" disabled={busy} onClick={() => setTo(addDays(date.systemDate, 1))} title="Advance one day">
            +1d <ChevronRight className="h-3 w-3" />
          </button>
          <button className="btn-ghost px-2 py-1.5 text-xs" disabled={busy} onClick={() => setTo(addDays(date.systemDate, 7))} title="Advance one week">
            +7d
          </button>
          <button className="btn-ghost px-2 py-1.5 text-xs" disabled={busy} onClick={runJob} title="Run the daily lifecycle job now">
            <Play className="h-3 w-3" /> Run job
          </button>
          {date.simulated && (
            <button className="btn-ghost px-2 py-1.5 text-xs" disabled={busy} onClick={reset} title={`Back to real date (${date.realDate})`}>
              <RotateCcw className="h-3 w-3" /> Today
            </button>
          )}
        </div>
      )}
    </div>
  )
}
