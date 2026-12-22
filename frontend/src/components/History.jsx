import { useEffect, useState } from 'react'
import { History as HistoryIcon, User, Cpu } from 'lucide-react'
import { api } from '../api'
import { useSystem } from '../context'
import { fmtDateTime } from '../format'
import { SectionSkeleton } from './ui'
import { OnBehalf } from './Delegation'

const NAMES = { PO_CORRECTED: 'PO corrected (allocated by mistake)', PO_HISTORY_REMOVED: 'PO removed (entered by mistake)', PO_HISTORY_CHANGED: 'PO history corrected', PO_HISTORY_ADDED: 'Past PO work added', PO_END_CONTINUED: 'Still invoiced after the PO end', PO_END_WAITING: 'PO ended: waiting for a new one', PO_END_UNDONE: 'PO end answer undone', FINGERPRINT_ADDED: 'Fingerprint sign-in added', FINGERPRINT_REMOVED: 'Fingerprint sign-in removed' }
export const actionLabel = (a) => NAMES[a] || a.toLowerCase().replaceAll('_', ' ').replace(/^\w/, (c) => c.toUpperCase())

export const actionTone = (a) =>
  a.includes('DELETED') || a.includes('FAILED') || a.includes('REVOKED') ? 'bg-rose-500'
    : a.includes('CREATED') || a.includes('ONBOARDED') || a.includes('ASSIGNED') || a.includes('ADDED') ? 'bg-emerald-500'
      : a.includes('RESIGN') || a.includes('LWD') || a.includes('RELEASED') || a.includes('STATUS') ? 'bg-amber-500'
        : 'bg-indigo-500'

/**
 * Change-history timeline of one record (type = Project | PurchaseOrder | Employee | User | Invoice).
 * Reads /api/history, which every signed-in user may see.
 */
export default function HistoryTimeline({ type, id, compact = false }) {
  const { version } = useSystem()
  const [rows, setRows] = useState(null)
  useEffect(() => {
    if (!id) return
    api.get(`/api/history?type=${type}&id=${id}`).then(setRows).catch(() => setRows([]))
  }, [type, id, version])

  if (!rows) return <SectionSkeleton lines={4} />
  if (rows.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        <HistoryIcon className="h-4 w-4" />No changes recorded yet. Changes made from now on appear here.
      </p>
    )
  }
  return (
    <ol className={`relative space-y-4 border-l border-slate-200 pl-5 dark:border-slate-700 ${compact ? 'max-h-80 overflow-y-auto pr-2' : ''}`}>
      {rows.map((r) => (
        <li key={r.id} className="relative">
          <span className={`absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-white dark:ring-slate-900 ${actionTone(r.action)}`} />
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-semibold">{actionLabel(r.action)}</span>
            {r.entityRef && <span className="font-mono text-xs text-slate-500">{r.entityRef}</span>}
          </div>
          {r.details && <p className="mt-0.5 whitespace-pre-line text-sm text-slate-600 dark:text-slate-400">{r.details}</p>}
          <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-400">
            {r.username === 'system' ? <Cpu className="h-3 w-3" /> : <User className="h-3 w-3" />}
            {r.username} · {fmtDateTime(r.occurredAt)}
            {r.onBehalfOf && <OnBehalf username={r.onBehalfOf} className="ml-1" />}
          </p>
        </li>
      ))}
    </ol>
  )
}
