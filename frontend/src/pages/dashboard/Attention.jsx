// What needs a decision, one card per kind. Each opens its list, where an alert can be put away or given to a colleague.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Bell, Briefcase, CalendarClock, CalendarX, CheckCircle2, Clock, FileWarning, IdCard, LogOut, UserPlus, Undo2 } from 'lucide-react'
import { lazy } from '../../lib/lazy'
import Deferred from '../../lib/Deferred'
import { api, errorText } from '../../api'
import { useAuth, useToast } from '../../context'
import { addDays, fmtDate } from '../../format'
import { Field, Modal, Skeleton } from '../../components/ui'
import { NOTIFICATIONS_CHANGED } from '../../components/useActions'
import { bad, link, muted, ok, plural, warn } from './parts'

const ActionCenter = lazy(() => import('../../components/ActionCenter'))
const info = 'text-sky-700 dark:text-sky-400'
const TONE = { bad, warn, info }

// steps: what can be done about it is in the notifications window (raise a line, re-allocate, assign a PO, confirm an ID)
const GROUPS = [
  { key: 'given', icon: UserPlus, title: (n) => `${plural(n, 'alert')} given to you` },
  { key: 'money', icon: AlertTriangle, kinds: ['LINE_OVER', 'LINE_SHORT', 'LINE_LOW', 'LINE_EARLY'], title: (n) => `${plural(n, 'PO line')} running out of money`, steps: 'Review lines',
    help: 'Raise the line, amend the PO, or move people to another line.' },
  { key: 'poEnd', icon: CalendarX, kinds: ['PO_OVER', 'PO_ENDING'], title: (n) => `${plural(n, 'PO')} ended or ending with people on ${n === 1 ? 'it' : 'them'}`, steps: 'Re-allocate people',
    help: 'Move each person to another PO, set their last working day, or extend the PO.' },
  { key: 'noLwd', icon: LogOut, kinds: ['MISSING_LWD'], title: (n) => `${n} resigned without a last day`, help: 'They are billed until their last working day is set.' },
  { key: 'leaving', icon: LogOut, kinds: ['LEAVING'], title: (n) => `${plural(n, 'last working day')} soon`, help: 'Leaving in the next 30 days.' },
  { key: 'contract', icon: CalendarClock, kinds: ['CONTRACT'], title: (n) => `${plural(n, 'contract')} to renew`, help: 'Contracts that have ended or end in the next 30 days.', to: '/employees?tab=renewals', toLabel: 'Open renewals' },
  { key: 'noPo', icon: FileWarning, kinds: ['NO_PO'], title: (n) => `${plural(n, 'position')} waiting for a PO`, steps: 'Assign a PO', help: 'Opened before their PO arrived. Follow up with the client.' },
  { key: 'open', icon: Briefcase, kinds: ['VACANCY'], title: (n) => plural(n, 'open position'), help: 'Waiting to be filled.', to: '/positions', toLabel: 'Open positions' },
  { key: 'newId', icon: IdCard, kinds: ['NEW_ID'], title: (n) => `${plural(n, 'temporary Employee ID')}`, steps: 'Set the IDs', help: 'They have joined but still have the ID the system gave them.' },
  { key: 'noContract', icon: CalendarClock, kinds: ['NO_CONTRACT'], title: (n) => `${plural(n, 'contract')} without an end date`, sub: 'They can\'t show up as renewals', help: 'Without a contract end date nobody is reminded to renew them.' },
]
const groupOf = (a) => (a.assignedToMe ? 'given' : GROUPS.find((g) => g.kinds?.includes(a.kind))?.key)
const said = (a) => [a.detail, a.date && fmtDate(a.date)].filter(Boolean).join(' · ')

/** In a list of mixed kinds, some titles need their group's words. */
const titleOf = (a, mixed) => (!mixed ? a.title : a.kind === 'VACANCY' ? `Open position: ${a.title}` : a.kind === 'NO_CONTRACT' ? `${a.title} has no contract end date` : a.title)

export default function Attention({ alerts, today }) {
  const [open, setOpen] = useState(null)       // a group's key, or 'snoozed'
  const [steps, setSteps] = useState(false)    // the notifications window
  if (!alerts) return <div className="flex gap-2.5"><Skeleton className="h-16 flex-1 rounded-xl" /><Skeleton className="h-16 flex-1 rounded-xl" /><Skeleton className="hidden h-16 flex-1 rounded-xl sm:block" /></div>
  const live = alerts.filter((a) => !a.snoozedUntil), away = alerts.filter((a) => a.snoozedUntil)
  const groups = GROUPS.map((g) => ({ ...g, items: live.filter((a) => groupOf(a) === g.key) })).filter((g) => g.items.length)
  const shown = open === 'snoozed' ? { key: 'snoozed', title: () => `${plural(away.length, 'snoozed alert')}`, items: away } : GROUPS.find((g) => g.key === open) && { ...GROUPS.find((g) => g.key === open), items: live.filter((a) => groupOf(a) === open) }
  const box = 'flex items-center gap-3 rounded-[13px] border border-slate-200 bg-white px-3.5 py-3 text-left shadow-sm dark:border-slate-800 dark:bg-surface-card dark:shadow-none'
  return (
    <section aria-label="Needs attention">
      {groups.length === 0 ? (
        <div className={box}><Icon icon={CheckCircle2} tone={ok} /><span><b className="block text-[13.5px]">All clear</b><span className={`text-[12.5px] ${muted}`}>Nothing needs a decision right now.</span></span>
          {away.length > 0 && <button type="button" className={`ml-auto ${link}`} onClick={() => setOpen('snoozed')}>{away.length} snoozed</button>}</div>
      ) : <>
        {/* phones: one row that scrolls sideways */}
        <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          {groups.map((g) => {
            const tone = ['bad', 'warn', 'info'].find((t) => g.items.some((a) => a.tone === t)), one = g.items[0]
            return (
              <button key={g.key} type="button" onClick={() => setOpen(g.key)} className={`${box} w-[250px] shrink-0 hover:border-indigo-400 sm:w-auto sm:flex-[1_1_220px] dark:hover:border-cyan-400`}>
                <Icon icon={g.icon} tone={TONE[tone]} />
                <span className="min-w-0"><b className="block text-[13.5px] leading-snug">{g.title(g.items.length)}</b>
                  <span className={`block truncate text-[12.5px] ${muted}`}>{g.items.length === 1 ? `${titleOf(one, g.key === 'given')}${one.date ? ` · ${fmtDate(one.date)}` : ''}` : g.sub || g.items.slice(0, 2).map((a) => titleOf(a, g.key === 'given')).join(', ')}</span></span>
              </button>
            )
          })}
        </div>
        {away.length > 0 && <button type="button" className={`mt-2 inline-flex items-center gap-1 ${link}`} onClick={() => setOpen('snoozed')}><Clock className="h-3.5 w-3.5" />{away.length} snoozed</button>}
      </>}
      {shown && shown.items.length > 0 && !steps && <AlertList group={shown} today={today} onClose={() => setOpen(null)} onSteps={() => setSteps(true)} />}
      <Deferred open={steps}><ActionCenter open={steps} onClose={() => setSteps(false)} /></Deferred>
    </section>
  )
}
const Icon = ({ icon: I, tone }) => <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 dark:bg-surface-raised ${tone}`}><I className="h-4 w-4" /></span>

function AlertList({ group, today, onClose, onSteps }) {
  const { can } = useAuth()
  const toast = useToast()
  const [picked, setPicked] = useState(() => new Set())
  const [act, setAct] = useState(null)   // 'snooze' | 'assign'
  const [busy, setBusy] = useState(false)
  const keys = group.items.filter((a) => picked.has(a.key)).map((a) => a.key)
  const all = keys.length === group.items.length
  const away = group.key === 'snoozed'
  const flip = (k) => setPicked((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })
  const send = async (path, body, title, text) => {
    setBusy(true)
    try {
      await api.post(`/api/dashboard/alerts/${path}`, body)
      toast.success(title, text)
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))
      setPicked(new Set()); setAct(null)
    } catch (e) { toast.error('Could not save', errorText(e)) } finally { setBusy(false) }
  }
  const opens = (a) => (a.link?.startsWith('/purchase') ? can.see.pos : can.see.employees)
  const some = group.items.filter((a) => picked.has(a.key))
  const release = some.filter((a) => a.assignedToMe || a.assignedByMe).map((a) => a.key)
  return (
    <Modal open onClose={onClose} title={group.title(group.items.length)} width="max-w-2xl"
      footer={<>
        <span className={`mr-auto self-center text-sm ${muted}`}>{keys.length ? `${keys.length} selected` : 'Select alerts to act on them'}</span>
        {away ? <button className="btn-primary" disabled={!keys.length || busy} onClick={() => send('wake', { keys }, 'Back on your dashboard')}><Undo2 className="h-4 w-4" />Bring back</button> : <>
          {release.length > 0 && <button className="btn-secondary" disabled={busy} onClick={() => send('release', { keys: release }, some.some((a) => a.assignedToMe) ? 'Marked as done' : 'Taken back')}>{some.some((a) => a.assignedToMe) ? 'Done with it' : 'Take back'}</button>}
          <button className="btn-secondary" aria-expanded={act === 'snooze'} disabled={!keys.length} onClick={() => setAct(act === 'snooze' ? null : 'snooze')}><Clock className="h-4 w-4" />Snooze</button>
          <button className="btn-primary" aria-expanded={act === 'assign'} disabled={!keys.length} onClick={() => setAct(act === 'assign' ? null : 'assign')}><UserPlus className="h-4 w-4" />Give to…</button>
        </>}
      </>}>
      {group.help && <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">{group.help}
        {group.steps && <> <button type="button" className={link} onClick={onSteps}>{group.steps}</button></>}
        {group.to && can.see.employees && <> <Link className={link} to={group.to}>{group.toLabel}</Link></>}</p>}
      {act === 'snooze' && keys.length > 0 && <SnoozeForm today={today} busy={busy} onSave={(until) => send('snooze', { keys, until }, 'Snoozed', `Back on ${fmtDate(until)}, for you only.`)} />}
      {act === 'assign' && keys.length > 0 && <AssignForm busy={busy} onSave={(p, note) => send('assign', { keys, userId: p.id, note }, `Given to ${p.fullName}`, 'It is in their notifications and on their dashboard.')} />}
      <label className="flex cursor-pointer items-center gap-3 px-3 pb-2 text-[13px] font-medium"><input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={all} onChange={() => setPicked(all ? new Set() : new Set(group.items.map((a) => a.key)))} />Select all</label>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {group.items.map((a) => (
          <li key={a.key} className="flex items-start gap-3 p-3">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600" checked={picked.has(a.key)} onChange={() => flip(a.key)} aria-label={`Select ${a.title}`} />
            <div className="min-w-0 flex-1 text-sm">
              <p className={`font-semibold ${a.tone === 'bad' ? bad : ''}`}>{titleOf(a, away || group.key === 'given')}</p>
              <p className={`text-xs ${muted}`}>{said(a)}</p>
              {a.assignedTo && <p className="mt-1 text-xs"><Bell className="mr-1 inline h-3 w-3 text-violet-500" />{a.assignedToMe ? `From ${a.assignedBy}` : `With ${a.assignedTo}`}{a.note ? `: ${a.note}` : ''}</p>}
              {a.snoozedUntil && <p className="mt-1 text-xs"><Clock className="mr-1 inline h-3 w-3" />Until {fmtDate(a.snoozedUntil)}</p>}
            </div>
            {a.link && opens(a) && <Link to={a.link} className={link} aria-label={`Open ${a.title}`}>Open</Link>}
          </li>
        ))}
      </ul>
    </Modal>
  )
}

const panel = 'mb-4 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 dark:border-cyan-400/30 dark:bg-cyan-400/5'
function SnoozeForm({ today, busy, onSave }) {
  const [until, setUntil] = useState(addDays(today, 7))
  return (
    <div className={panel}>
      <div className="mb-2 flex flex-wrap gap-2">{[[1, 'Tomorrow'], [3, '3 days'], [7, 'A week'], [30, '30 days']].map(([n, l]) => (
        <button key={n} type="button" aria-pressed={until === addDays(today, n)} onClick={() => setUntil(addDays(today, n))}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${until === addDays(today, n) ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 dark:bg-surface-raised dark:text-slate-200'}`}>{l}</button>))}</div>
      <div className="flex items-end gap-2"><Field className="flex-1" label="Hide until"><input type="date" className="input" min={addDays(today, 1)} max={addDays(today, 365)} value={until} onChange={(e) => setUntil(e.target.value)} /></Field>
        <button className="btn-primary" disabled={busy || !until || until <= today} onClick={() => onSave(until)}>Snooze</button></div>
    </div>
  )
}

function AssignForm({ busy, onSave }) {
  const [people, setPeople] = useState(null)
  const [id, setId] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => { api.get('/api/dashboard/alerts/people').then(setPeople).catch(() => setPeople([])) }, [])
  return (
    <div className={`${panel} grid gap-3 sm:grid-cols-2`}>
      <Field label="Colleague" hint={people?.length === 0 ? 'Nobody else sees the Dashboard summary yet.' : undefined}>
        <select autoFocus className="input" value={id} onChange={(e) => setId(e.target.value)}><option value="">{people ? 'Choose…' : 'Loading…'}</option>{(people || []).map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</select>
      </Field>
      <Field label="Note (optional)"><input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Please call the client" /></Field>
      <div className="sm:col-span-2 sm:text-right"><button className="btn-primary" disabled={busy || !id} onClick={() => onSave(people.find((p) => String(p.id) === id), note)}>Give</button></div>
    </div>
  )
}
