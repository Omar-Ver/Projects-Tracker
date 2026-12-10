import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarX2, BellRing } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { addDays, fmtDate } from '../format'
import { Modal } from './ui'

/**
 * Pop-up for people resigned without a last working day, for users who get that notification: at the start of the
 * month after the resignation, then every week until the date is set. Closing it (or "Remind me next week") asks
 * again in a week; each person can also be put off to a chosen date, given their date, or taken back to Hired.
 */
export default function LwdReminders() {
  const { can } = useAuth()
  const { version, refresh, date } = useSystem()
  const toast = useToast()
  const [items, setItems] = useState([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [days, setDays] = useState({})      // employeePk -> last working day typed
  const [later, setLater] = useState({})    // employeePk -> "remind me on" date typed
  const today = date?.systemDate
  const tomorrow = today ? addDays(today, 1) : undefined

  useEffect(() => {
    api.get('/api/actions/lwd-reminders').then((list) => { setItems(list); setOpen(list.length > 0) }).catch(() => {})
  }, [version])

  const done = (pk) => {
    const left = items.filter((i) => i.employeePk !== pk)
    setItems(left)
    if (!left.length) setOpen(false)
  }
  const snooze = async (ids, remindOn = null) => {
    await api.post('/api/actions/lwd-reminders/snooze', { employeeIds: ids, remindOn })
  }
  // closing = asked again in a week (for everyone still listed)
  const close = async () => {
    setOpen(false)
    if (items.length) { try { await snooze(items.map((i) => i.employeePk)) } catch { /* shown again next time */ } }
  }
  const act = async (fn, ok) => {
    setBusy(true)
    try { await fn(); ok() } catch (e) { toast.error('Could not save', Object.values(e.fieldErrors || {})[0] || errorText(e)) } finally { setBusy(false) }
  }
  const setDay = (i) => act(async () => {
    const res = await api.put(`/api/employees/${i.employeePk}/last-working-day`, { lastWorkingDay: days[i.employeePk], requireReplacement: null })
    toast.success('Last working day set', res.messages?.[0] || `${i.name}: ${fmtDate(days[i.employeePk])}`)
  }, () => { done(i.employeePk); refresh() })
  const remindOn = (i) => act(() => snooze([i.employeePk], later[i.employeePk]),
    () => { toast.info('Reminder set', `${i.name}: you'll be asked again on ${fmtDate(later[i.employeePk])}.`); done(i.employeePk) })
  const undo = (i) => act(async () => {
    const res = await api.put(`/api/employees/${i.employeePk}/last-working-day`, { lastWorkingDay: null })
    toast.success('Resignation undone', res.messages?.join(' ') || i.name)
  }, () => { done(i.employeePk); refresh() })

  if (!items.length) return null
  return (
    <Modal open={open} onClose={close} width="max-w-3xl" title="Last working day still missing"
      footer={<button className="btn-primary" disabled={busy} onClick={close}><BellRing className="h-4 w-4" />Remind me next week</button>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">
          {items.length === 1 ? 'This person was' : 'These people were'} marked as resigned, but the last working day hasn't been set.
          They stay on their PO line and are billed until it is. What's the status?
        </p>
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {items.map((i) => (
            <li key={i.employeePk} className="space-y-3 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <CalendarX2 className="h-4 w-4 shrink-0 text-amber-500" />
                <Link to={`/employees/${i.employeePk}`} onClick={close} className="font-semibold hover:underline">{i.name}</Link>
                <span className="font-mono text-xs text-slate-500">{i.employeeId}</span>
                <span className="text-xs text-slate-500">
                  {[i.role, i.projectName, i.poNumber && `PO ${i.poNumber}`, i.recordedOn && `resigned ${fmtDate(i.recordedOn)}`, i.reason && `reason: ${i.reason}`].filter(Boolean).join(' · ')}
                </span>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                {can.emp.resign && (
                  <div className="flex items-end gap-2">
                    <label className="text-xs"><span className="label">Last working day</span>
                      <input type="date" className="input py-1.5" value={days[i.employeePk] || ''} onChange={(e) => setDays({ ...days, [i.employeePk]: e.target.value })} />
                    </label>
                    <button className="btn-primary px-3 py-1.5 text-xs" disabled={busy || !days[i.employeePk]} onClick={() => setDay(i)}>Set</button>
                  </div>
                )}
                <div className="flex items-end gap-2">
                  <label className="text-xs"><span className="label">Remind me on</span>
                    <input type="date" className="input py-1.5" min={tomorrow} value={later[i.employeePk] || ''} onChange={(e) => setLater({ ...later, [i.employeePk]: e.target.value })} />
                  </label>
                  <button className="btn-secondary px-3 py-1.5 text-xs" disabled={busy || !later[i.employeePk]} onClick={() => remindOn(i)}>Remind me</button>
                </div>
                {can.emp.resign && (
                  <button className="btn-ghost px-3 py-1.5 text-xs" disabled={busy} onClick={() => undo(i)}
                    title="They are not leaving after all: back to Hired (a replacement vacancy opened for them is removed)">Not leaving: undo</button>
                )}
                {!can.emp.resign && <Link to={`/employees/${i.employeePk}`} onClick={close} className="btn-secondary px-3 py-1.5 text-xs">Open profile</Link>}
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500">Closing this asks again in a week for anyone still without a date.</p>
      </div>
    </Modal>
  )
}
