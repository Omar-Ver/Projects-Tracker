import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, BellRing } from 'lucide-react'
import { api, errorText } from '../api'
import { useSystem, useToast } from '../context'
import { addDays, fmtDate } from '../format'
import { Modal } from './ui'

/**
 * Pop-up for positions filled before the hiring date was known, for users who get the "Hiring date to set"
 * notification: straight away, then every 2 days until the date is set. Closing it (or "Remind me later") asks again
 * in 2 days; each person can also be put off to a chosen date, or given their hiring date here (they then go on the PO
 * line from that day).
 */
export default function HireDateReminders() {
  const { version, refresh, date } = useSystem()
  const toast = useToast()
  const [items, setItems] = useState([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [days, setDays] = useState({})      // employeePk -> hiring date typed
  const [later, setLater] = useState({})    // employeePk -> "remind me on" date typed
  const today = date?.systemDate
  const tomorrow = today ? addDays(today, 1) : undefined

  useEffect(() => {
    api.get('/api/actions/hire-date-reminders').then((list) => { setItems(list); setOpen(list.length > 0) }).catch(() => {})
  }, [version])

  const done = (pk) => {
    const left = items.filter((i) => i.employeePk !== pk)
    setItems(left)
    if (!left.length) setOpen(false)
  }
  const snooze = (ids, remindOn = null) => api.post('/api/actions/hire-date-reminders/snooze', { employeeIds: ids, remindOn })
  // closing = asked again in 2 days (for everyone still listed)
  const close = async () => {
    setOpen(false)
    if (items.length) { try { await snooze(items.map((i) => i.employeePk)) } catch { /* shown again next time */ } }
  }
  const act = async (fn, ok) => {
    setBusy(true)
    try { await fn(); ok() } catch (e) { toast.error('Could not save', Object.values(e.fieldErrors || {})[0] || errorText(e)) } finally { setBusy(false) }
  }
  const setDay = (i) => act(async () => {
    const res = await api.put(`/api/employees/${i.employeePk}/hire-date`, { hireDate: days[i.employeePk] })
    const a = res.currentAssignment
    toast.success('Hiring date set', `${i.name}: ${fmtDate(days[i.employeePk])}${a ? ` · on PO ${a.poNumber} line ${a.lineNumber} from ${fmtDate(a.startDate)}` : ''}`)
  }, () => { done(i.employeePk); refresh() })
  const remindOn = (i) => act(() => snooze([i.employeePk], later[i.employeePk]),
    () => { toast.info('Reminder set', `${i.name}: you'll be asked again on ${fmtDate(later[i.employeePk])}.`); done(i.employeePk) })

  if (!items.length) return null
  return (
    <Modal open={open} onClose={close} width="max-w-3xl" title="Hiring date still to set"
      footer={<button className="btn-primary" disabled={busy} onClick={close}><BellRing className="h-4 w-4" />Remind me later (in 2 days)</button>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">
          {items.length === 1 ? 'This position was' : 'These positions were'} filled before the hiring date was known.
          {items.length === 1 ? ' They hold' : ' They hold'} the position but aren't on the PO line, and nothing is billed, until the date is set.
        </p>
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {items.map((i) => (
            <li key={i.employeePk} className="space-y-3 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <CalendarClock className="h-4 w-4 shrink-0 text-amber-500" />
                <Link to={`/employees/${i.employeePk}`} onClick={close} className="font-semibold hover:underline">{i.name}</Link>
                <span className="font-mono text-xs text-slate-500">{i.employeeId}</span>
                <span className="text-xs text-slate-500">
                  {[i.role, i.projectName, i.poNumber && `${i.poNumber}${i.lineNumber ? ` line ${i.lineNumber}` : ''}`, i.filledOn && `filled ${fmtDate(i.filledOn)}`].filter(Boolean).join(' · ')}
                </span>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex items-end gap-2">
                  <label className="text-xs"><span className="label">Hiring date</span>
                    <input type="date" className="input py-1.5" value={days[i.employeePk] || ''} onChange={(e) => setDays({ ...days, [i.employeePk]: e.target.value })} />
                  </label>
                  <button className="btn-primary px-3 py-1.5 text-xs" disabled={busy || !days[i.employeePk]} onClick={() => setDay(i)}>Set</button>
                </div>
                <div className="flex items-end gap-2">
                  <label className="text-xs"><span className="label">Remind me on</span>
                    <input type="date" className="input py-1.5" min={tomorrow} value={later[i.employeePk] || ''} onChange={(e) => setLater({ ...later, [i.employeePk]: e.target.value })} />
                  </label>
                  <button className="btn-secondary px-3 py-1.5 text-xs" disabled={busy || !later[i.employeePk]} onClick={() => remindOn(i)}>Remind me</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500">Closing this asks again in 2 days for anyone still without a hiring date.</p>
      </div>
    </Modal>
  )
}
