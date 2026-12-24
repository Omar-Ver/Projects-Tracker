import { Suspense, lazy, useEffect, useState } from 'react'
import { Bell } from 'lucide-react'
import { useActions } from './useActions'

// the pop-up (with re-allocate, positions, approvals...) is only downloaded the first time the bell is opened
const ActionCenter = lazy(() => import('./ActionCenter'))

const PLAIN = 'border-slate-300 bg-white text-slate-700 hover:border-cyan-400/40 hover:bg-cyan-400/10 hover:text-cyan-600 dark:border-white/[.14] dark:bg-white/[.05] dark:text-slate-200 dark:hover:text-cyan-200'
// red: urgent, amber: soon, blue: only news. The button is tinted from tablets up; phones keep it plain, with a badge
const TONES = {
  red: { badge: 'bg-[#e5344b]', button: `${PLAIN} sm:border-[#e5344b]/55 sm:bg-[#e5344b]/15 sm:text-[#be1f37] sm:hover:border-[#e5344b] sm:hover:bg-[#e5344b]/25 sm:hover:text-[#be1f37] sm:dark:border-[#e5344b]/60 sm:dark:bg-[#e5344b]/20 sm:dark:text-[#ff9aa8] sm:dark:hover:text-[#ff9aa8]` },
  amber: { badge: 'bg-[#c26a05]', button: `${PLAIN} sm:border-[#d97706]/55 sm:bg-[#d97706]/15 sm:text-[#9a5200] sm:hover:border-[#d97706] sm:hover:bg-[#d97706]/25 sm:hover:text-[#9a5200] sm:dark:border-[#d97706]/60 sm:dark:bg-[#d97706]/20 sm:dark:text-[#ffc76b] sm:dark:hover:text-[#ffc76b]` },
  blue: { badge: 'bg-[#0284c7]', button: `${PLAIN} sm:border-[#0284c7]/55 sm:bg-[#0284c7]/15 sm:text-[#036a9e] sm:hover:border-[#0284c7] sm:hover:bg-[#0284c7]/25 sm:hover:text-[#036a9e] sm:dark:border-[#0284c7]/60 sm:dark:bg-[#0284c7]/25 sm:dark:text-[#8fd8ff] sm:dark:hover:text-[#8fd8ff]` },
}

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
  const tone = urgent ? 'red' : infoOnly ? 'blue' : 'amber'
  const count = total > 99 ? '99+' : total
  return (
    <>
      <button onClick={() => setOpen(true)} className={`relative inline-flex h-10 items-center justify-center rounded-xl border transition focus:outline-none focus:ring-2 focus:ring-cyan-400/50 ${total ? `w-10 sm:w-auto sm:gap-[7px] sm:px-2.5 ${TONES[tone].button}` : `w-10 ${PLAIN}`}`} aria-label={`${total} item(s) need action`}
        title={total ? `${given ? `${given} given to you · ` : ''}${data.closed + data.expired} on closed / ended POs · ${data.endingSoon} on POs ending soon · ${data.overLimit?.length || 0} PO line(s) over their limit · ${data.linesShort || 0} PO line(s) can't cover next month · ${data.linesLow || 0} running out · ${data.newIds?.length || 0} joined with a temporary Employee ID · ${data.noPo?.length || 0} position(s) waiting for a PO · ${data.filled?.length || 0} position(s) filled · ${data.missingLwd?.length || 0} resigned without a last working day · ${data.changes?.length || 0} change(s) by others · ${data.approvals?.length || 0} blacklisted re-hire(s) to approve · ${data.decisions?.length || 0} answer(s) to your requests` : 'Nothing new'}>
        <Bell size={18} className="shrink-0" />
        {/* the number beside the bell; on phones, where the bar is tight, on its corner */}
        {total > 0 && <>
          <span className="hidden text-sm font-bold leading-none tabular-nums sm:inline">{count}</span>
          <span className={`absolute -right-[7px] -top-[7px] grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold leading-none tabular-nums text-white ring-2 ring-white dark:ring-surface-side sm:hidden ${TONES[tone].badge}`}>{count}</span>
        </>}
      </button>
      {mounted && <Suspense fallback={null}><ActionCenter open={open} onClose={() => setOpen(false)} animateExit /></Suspense>}
    </>
  )
}
