import { Suspense, lazy, useEffect, useState } from 'react'
import { Bell } from 'lucide-react'
import { useActions } from './useActions'

// the pop-up (with re-allocate, positions, approvals...) is only downloaded the first time the bell is opened
const ActionCenter = lazy(() => import('./ActionCenter'))

/** Top-bar bell: number of people/vacancies on closed, ended or soon-ending POs. */
export function NotificationBell() {
  const data = useActions(null)
  const [open, setOpen] = useState(false)
  // kept on screen a moment after closing, so the pop-up can ease out instead of vanishing
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    if (open) { setMounted(true); return undefined }
    const t = setTimeout(() => setMounted(false), 220)
    return () => clearTimeout(t)
  }, [open])
  // red when anyone is on a closed / ended PO or a line can't cover next month; amber for "soon" items
  const urgent = data ? data.closed + data.expired + (data.linesShort || 0) + (data.overLimit?.length || 0) : 0
  const given = data?.assigned?.length || 0
  const total = data ? data.items.length + (data.lines?.length || 0) + (data.overLimit?.length || 0) + (data.newIds?.length || 0) + (data.noPo?.length || 0) + (data.filled?.length || 0) + (data.changes?.length || 0) + (data.missingLwd?.length || 0) + (data.approvals?.length || 0) + (data.decisions?.length || 0) + given : 0
  // only news (position filled, changes): nothing to act on, so a calm blue badge
  const infoOnly = !!data && total > 0 && total === (data.filled?.length || 0) + (data.changes?.length || 0) + (data.decisions?.length || 0)
  return (
    <>
      <button onClick={() => setOpen(true)} className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-cyan-400/40 hover:bg-cyan-400/10 hover:text-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-400/50 dark:border-white/[.09] dark:bg-white/[.035] dark:text-slate-400 dark:hover:text-cyan-200" aria-label={`${total} item(s) need action`}
        title={total ? `${given ? `${given} given to you · ` : ''}${data.closed + data.expired} on closed / ended POs · ${data.endingSoon} on POs ending soon · ${data.overLimit?.length || 0} PO line(s) over their limit · ${data.linesShort || 0} PO line(s) can't cover next month · ${data.linesLow || 0} running out · ${data.newIds?.length || 0} joined with a temporary Employee ID · ${data.noPo?.length || 0} position(s) waiting for a PO · ${data.filled?.length || 0} position(s) filled · ${data.missingLwd?.length || 0} resigned without a last working day · ${data.changes?.length || 0} change(s) by others · ${data.approvals?.length || 0} blacklisted re-hire(s) to approve · ${data.decisions?.length || 0} answer(s) to your requests` : 'Nothing new'}>
        <Bell size={16} />
        {total > 0 && (
          <span className={`absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full border-2 border-white px-1 text-[10px] font-bold text-white dark:border-surface-side ${urgent ? 'bg-rose-500' : infoOnly ? 'bg-sky-500' : 'bg-amber-500'}`}>
            {total > 99 ? '99+' : total}
          </span>
        )}
      </button>
      {mounted && <Suspense fallback={null}><ActionCenter open={open} onClose={() => setOpen(false)} animateExit /></Suspense>}
    </>
  )
}
