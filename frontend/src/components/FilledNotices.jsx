// Notifications that only inform ("position filled", candidate and project changes). Each one is marked read once
// the user has rested the pointer on it for a moment (or tapped it), then fades out and does not come back for them.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { UserCheck, Check, UserCog, FolderKanban, ShieldCheck } from 'lucide-react'
import { api } from '../api'
import { fmtDate, fmtDateTime } from '../format'

/** Bell and lists reload when notifications are read. */
export const NOTIFICATIONS_CHANGED = 'poms:notifications-changed'
const READ_AFTER_MS = 1200

const markRead = (kind, keys) => api.post('/api/actions/read', { kind, keys })
  .then(() => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))).catch(() => {})

/** One group of notices with "Mark all as read". row(n) draws a notice's text. */
function InfoSection({ kind, title, icon: Icon, items, hint, row }) {
  const [gone, setGone] = useState(() => new Set())
  const shown = items.filter((n) => !gone.has(n.key))
  if (shown.length === 0) return null
  const hide = (keys) => setGone((g) => new Set([...g, ...keys]))
  const readAll = () => { const keys = shown.map((n) => n.key); hide(keys); markRead(kind, keys) }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex flex-1 items-center gap-2 text-sm font-semibold"><Icon className="h-4 w-4 text-sky-500" />{title} ({shown.length})</h3>
        <button type="button" className="text-xs font-semibold text-indigo-600 hover:underline dark:text-cyan-300" onClick={readAll}>Mark all as read</button>
      </div>
      {hint && <p className="text-sm text-slate-600 dark:text-slate-400">{hint}</p>}
      <ul className="divide-y divide-slate-100 rounded-xl border border-sky-200 dark:divide-slate-800 dark:border-sky-500/20">
        {shown.map((n) => <InfoRow key={n.key} onRead={() => { markRead(kind, [n.key]); setTimeout(() => hide([n.key]), 450) }}>{row(n)}</InfoRow>)}
      </ul>
    </div>
  )
}

function InfoRow({ children, onRead }) {
  const [state, setState] = useState('new') // new → reading (pointer on it) → read (fading out)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const read = () => { if (state === 'read') return; clearTimeout(timer.current); setState('read'); onRead() }
  const start = () => { if (state !== 'new') return; setState('reading'); timer.current = setTimeout(read, READ_AFTER_MS) }
  const stop = () => { if (state === 'reading') { clearTimeout(timer.current); setState('new') } }
  return (
    <li onMouseEnter={start} onMouseLeave={stop} onClick={read}
      className={`relative flex flex-wrap items-center gap-3 overflow-hidden p-3 transition-all duration-500 ${state === 'read' ? 'bg-slate-50 opacity-0 dark:bg-slate-800/40' : 'bg-sky-50/60 dark:bg-sky-500/[.06]'}`}>
      {/* fills up while the pointer rests on it */}
      <span className={`absolute bottom-0 left-0 h-0.5 bg-sky-400 ${state === 'reading' ? 'w-full transition-[width] ease-linear' : 'w-0'}`} style={{ transitionDuration: state === 'reading' ? `${READ_AFTER_MS}ms` : '0ms' }} />
      <div className="min-w-0 flex-1">{children}</div>
      {state === 'read' && <span className="flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400"><Check className="h-3.5 w-3.5" />Read</span>}
    </li>
  )
}

const HINT = 'For your information, nothing to do. Each one disappears once you have read it: rest the pointer on it for a moment, or tap it.'

/** "Position filled" notices. */
export default function FilledNotices({ items, onOpen }) {
  return (
    <InfoSection kind="VACANCY_FILLED" title="Positions filled" icon={UserCheck} items={items} hint={HINT} row={(n) => <>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{n.role}</span>
        <span className="text-slate-500">filled by</span>
        <Link to={`/employees/${n.employeePk}`} onClick={onOpen} className="font-semibold text-indigo-600 hover:underline dark:text-cyan-300">{n.name}</Link>
        <span className="font-mono text-xs text-slate-500">{n.employeeId}</span>
        {n.team && <span className="chip">{n.team}</span>}
      </p>
      <p className="mt-1 text-xs text-slate-500">
        {[n.projectName, n.poNumber ? `PO ${n.poNumber} L${n.lineNumber}` : 'no PO yet', `#${n.vacancyId}`, n.startDate && `starts ${fmtDate(n.startDate)}`, `filled ${fmtDate(n.filledOn?.slice(0, 10))}`].filter(Boolean).join(' · ')}
      </p>
    </>} />
  )
}

// readable names for the audit actions that come up most; others are spelled out from the code
const ACTION = {
  EMPLOYEE_UPDATED: 'Profile updated', EMPLOYEE_ONBOARDED: 'Onboarded', EMPLOYEE_TRANSFERRED: 'Moved to another PO',
  LWD_SET: 'Last working day set', LWD_CHANGED: 'Last working day changed', LWD_CLEARED: 'Last working day removed',
  START_DATE_CHANGED: 'Start date changed', REWARD_ADDED: 'Reward added', COST_SPLIT_ADDED: 'Cost split added',
  COST_SPLIT_CANCELLED: 'Cost split cancelled', PO_LINE_CHARGE_ADDED: 'Line charge added', PO_LINE_CHARGE_DELETED: 'Line charge removed', RESIGNATION_RECORDED: 'Marked as resigned', VACANCY_REMOVED: 'Vacancy removed', PO_HISTORY_ADDED: 'Past PO work added', REPLACEMENT_RECORDED: 'Replacement recorded',
  VACANCY_LINKS_CHANGED: 'Replacing / filled by changed', CONTRACT_DATES_FILLED: 'Contract dates filled',
  PROJECT_CREATED: 'Project created', PROJECT_UPDATED: 'Project updated', PROJECT_MERGED: 'Projects merged', PROJECT_DELETED: 'Project deleted',
  VACANCY_CREATED: 'Position opened', VACANCY_FILLED_WITHOUT_PO: 'Position filled without a PO', VACANCY_TEAM_CHANGED: 'Team changed',
  EMPLOYEE_BLACKLISTED: 'Blacklisted', EMPLOYEE_UNBLACKLISTED: 'Taken off the blacklist', REHIRE_APPROVAL_REQUESTED: 'Re-hire sent for approval',
  REHIRE_APPROVED: 'Re-hire approved', REHIRE_DECLINED: 'Re-hire declined', REHIRE_APPROVAL_WITHDRAWN: 'Re-hire request withdrawn', CANDIDATE_DROPPED: 'Dropped the offer',
}
export const actionLabel = (a) => ACTION[a] || (a || '').toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

/** Changes other people made to candidates or projects. */
export function ChangeNotices({ items, onOpen, showHint = true }) {
  const people = items.filter((c) => c.kind === 'EMPLOYEE_CHANGE')
  const projects = items.filter((c) => c.kind === 'PROJECT_CHANGE')
  const row = (c) => {
    const link = c.entityType === 'Employee' && c.entityId ? `/employees/${c.entityId}` : c.entityType === 'Project' ? '/projects' : null
    return <>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{actionLabel(c.action)}</span>
        {(c.name || c.entityRef) && (link
          ? <Link to={link} onClick={onOpen} className="min-w-0 break-words font-semibold text-indigo-600 hover:underline dark:text-cyan-300">{c.name || c.entityRef}</Link>
          : <span className="min-w-0 break-words">{c.name || c.entityRef}</span>)}
        {c.name && c.entityRef && <span className="font-mono text-xs text-slate-500">{c.entityRef}</span>}
      </p>
      {c.details && <p className="mt-0.5 break-words text-xs text-slate-600 dark:text-slate-300">{c.details}</p>}
      <p className="mt-1 text-xs text-slate-500">by {c.by} · {fmtDateTime(c.at)}</p>
    </>
  }
  return <>
    <InfoSection kind="EMPLOYEE_CHANGE" title="Candidate changes" icon={UserCog} items={people} hint={showHint ? HINT : null} row={row} />
    <InfoSection kind="PROJECT_CHANGE" title="Project changes" icon={FolderKanban} items={projects} hint={showHint && !people.length ? HINT : null} row={row} />
  </>
}

/** The answer to re-hires of blacklisted people this user sent for approval. */
export function DecisionNotices({ items, onOpen }) {
  const list = items.map((d) => ({ ...d, key: String(d.id) }))
  return (
    <InfoSection kind="REHIRE_DECISION" title="Your approval requests" icon={ShieldCheck} items={list} row={(d) => <>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${d.status === 'APPROVED' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'}`}>
          {d.status === 'APPROVED' ? 'Approved' : 'Declined'}
        </span>
        <span>{d.source === 'ADD' ? 'Adding' : 'Re-hiring'}</span>
        <Link to={`/employees/${d.employeePk}`} onClick={onOpen} className="font-semibold text-indigo-600 hover:underline dark:text-cyan-300">{d.fullName}</Link>
        <span className="font-mono text-xs text-slate-500">{d.employeeId}</span>
      </p>
      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
        {d.status === 'APPROVED' ? 'They were added back as you asked.' : 'They were not added.'}
        {d.decisionNote && <> {d.status === 'APPROVED' ? 'Note' : 'Reason'}: <b>{d.decisionNote}</b></>}
      </p>
      <p className="mt-1 text-xs text-slate-500">{d.summary} · by {d.decidedBy} · {fmtDateTime(d.decidedAt)}</p>
    </>} />
  )
}
