// PO dates and the "ending soon" warning, shared by the Project SPOC pages.
import { CalendarClock } from 'lucide-react'
import { fmtDate } from '../format'

/** Same window as the notifications' "PO ends soon". */
export const ENDING_SOON_DAYS = 30

/** Days until an active PO ends, when that is within the window (0 = ends today); otherwise null. */
export function endsInDays(po, today) {
  if (!po?.endDate || po.status !== 'ACTIVE' || !today) return null
  const days = Math.round((Date.parse(`${po.endDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000)
  return days >= 0 && days <= ENDING_SOON_DAYS ? days : null
}

/** Row highlight for a PO that ends soon. */
export const endingSoonRow = 'bg-amber-50/80 shadow-[inset_3px_0_0_#f59e0b] hover:!bg-amber-100/70 dark:bg-amber-500/10 dark:hover:!bg-amber-500/15'

/** "01 Feb 2026 → 31 Jan 2028", plus "Ends in 12 days" when it ends soon. */
export function PoDates({ po, today, className = '' }) {
  const days = endsInDays(po, today)
  return (
    <span className={`inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs ${className}`}>
      <span className="whitespace-nowrap tabular-nums text-slate-500">{fmtDate(po.startDate)} → {fmtDate(po.endDate)}</span>
      {days !== null && (
        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
          <CalendarClock className="h-3 w-3" />{days === 0 ? 'Ends today' : `Ends in ${days} day${days === 1 ? '' : 's'}`}
        </span>
      )}
    </span>
  )
}

const STATE = {
  ENDED: { label: 'PO ended', tone: 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200' },
  CLOSED: { label: 'PO closed', tone: 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200' },
  CONTINUES: { label: 'PO ended · still invoiced', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200' },
  WAITING: { label: 'Waiting for a PO', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200' },
}

/** The state of someone's current PO (a profile's currentAssignment): ENDED, CLOSED, CONTINUES, or null while it is active. */
export function poStateOf(cur, today) {
  if (!cur || !today) return null
  if (cur.poClosed) return 'CLOSED'
  if (!cur.poEndDate || cur.poEndDate >= today) return null
  return cur.pastEndUntil && cur.pastEndUntil >= today ? 'CONTINUES' : 'ENDED'
}

/** Beside someone's PO when it is no longer active; nothing while it is. */
export function PoStateTag({ state, className = '' }) {
  const s = STATE[state]
  return s ? <span className={`inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${s.tone} ${className}`}>{s.label}</span> : null
}
