import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, ArrowRightLeft, LogOut, Ban, CheckCircle2, ExternalLink } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money } from '../format'
import { Modal, Spinner, StatusBadge } from './ui'
import ReallocateModal from './ReallocateModal'

const REASON = {
  PO_CLOSED: { label: 'PO closed', tone: 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300' },
  PO_EXPIRED: { label: 'PO ended', tone: 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300' },
  PO_ENDING_SOON: { label: 'PO ends soon', tone: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300' },
}

/** Load the action list (optionally for one PO). */
export function useActions(poId) {
  const { version } = useSystem()
  const [data, setData] = useState(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let cancel = false
    api.get('/api/actions' + (poId ? `?poId=${poId}` : '')).then((d) => !cancel && setData(d)).catch(() => !cancel && setData(null))
    return () => { cancel = true }
  }, [poId, version, tick])
  // refresh every 5 minutes so the bell stays current
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 300000); return () => clearInterval(t) }, [])
  return data
}

/** Top-bar bell: number of people/vacancies on closed, ended or soon-ending POs. */
export function NotificationBell() {
  const data = useActions(null)
  const [open, setOpen] = useState(false)
  const urgent = data ? data.closed + data.expired : 0
  const total = data ? data.items.length : 0
  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-secondary relative p-2" aria-label={`${total} item(s) need action`}
        title={total ? `${urgent} on closed / ended POs, ${data.endingSoon} on POs ending within 30 days` : 'Nothing needs action'}>
        <Bell className="h-4 w-4" />
        {total > 0 && (
          <span className={`absolute -right-1.5 -top-1.5 min-w-[1.25rem] rounded-full px-1 text-center text-[10px] font-bold leading-5 text-white ${urgent ? 'bg-rose-600' : 'bg-amber-500'}`}>
            {total > 99 ? '99+' : total}
          </span>
        )}
      </button>
      {open && <ActionCenter open onClose={() => setOpen(false)} />}
    </>
  )
}

/**
 * Pop-up listing everyone who needs a decision because their PO is closed, ended or about to end:
 * re-allocate them to another PO, or set a last working day. Open vacancies on such POs can be cancelled.
 */
export default function ActionCenter({ open, onClose, poId, poNumber }) {
  const { can } = useAuth()
  const { refresh } = useSystem()
  const toast = useToast()
  const data = useActions(poId)
  const [moving, setMoving] = useState(null)
  const [lwdFor, setLwdFor] = useState(null) // item id key
  const [lwd, setLwd] = useState('')
  const [busy, setBusy] = useState(false)

  const items = data?.items || []
  const key = (i) => (i.kind === 'VACANCY' ? `v${i.vacancyId}` : `e${i.employeePk}`)

  const setLastDay = async (i) => {
    setBusy(true)
    try {
      const res = await api.put(`/api/employees/${i.employeePk}/last-working-day`, { lastWorkingDay: lwd, requireReplacement: false })
      toast.success('Last working day set', res.messages?.[0] || `${i.name}: ${fmtDate(lwd)}`)
      setLwdFor(null)
      refresh()
    } catch (e) { toast.error('Could not set last working day', errorText(e)) } finally { setBusy(false) }
  }
  const cancelVacancy = async (i) => {
    setBusy(true)
    try {
      await api.post(`/api/vacancies/${i.vacancyId}/cancel`)
      toast.success('Vacancy cancelled', `${i.poNumber} line ${i.lineNumber}`)
      refresh()
    } catch (e) { toast.error('Could not cancel vacancy', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <>
      <Modal open={open && !moving} onClose={onClose} width="max-w-4xl"
        title={poNumber ? `Action needed: people on PO ${poNumber}` : 'Action needed: people on closed or ending POs'}
        footer={<button className="btn-primary" onClick={onClose}>Done</button>}>
        {!data ? <div className="flex justify-center p-8"><Spinner /></div> : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-slate-500">
            <CheckCircle2 className="h-8 w-8 text-emerald-500" />
            <p className="font-semibold text-slate-700 dark:text-slate-200">Nothing to do</p>
            <p>{poNumber ? `Nobody is left on ${poNumber}.` : 'Nobody is on a closed, ended or soon-ending PO.'}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Each person below is still allocated to a PO that is closed, has ended, or ends within 30 days.
              <b> Re-allocate</b> them to another PO from a chosen date, or <b>set a last working day</b> if they are leaving.
              Until then they keep being billed on the old PO.
            </p>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {items.map((i) => (
                <li key={key(i)} className="p-3">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm">
                        <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${REASON[i.reason].tone}`}>{REASON[i.reason].label}</span>
                        {i.kind === 'EMPLOYEE'
                          ? <><Link to={`/employees/${i.employeePk}`} onClick={onClose} className="font-semibold hover:underline">{i.name}</Link>
                            <span className="font-mono text-xs text-slate-500">{i.employeeId}</span><StatusBadge status={i.employeeStatus} /></>
                          : <><span className="font-semibold">Open vacancy · {i.name}</span><StatusBadge status="OPEN" /></>}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {i.projectName} · PO <b>{i.poNumber}</b> line {i.lineNumber} ({i.lineDescription}) · {money(i.monthlyRate, i.currency)}/mo ·{' '}
                        {i.reason === 'PO_ENDING_SOON' ? `ends ${fmtDate(i.poEndDate)} (${i.daysLeft} days)` : i.reason === 'PO_EXPIRED' ? `ended ${fmtDate(i.poEndDate)}` : `closed · end date ${fmtDate(i.poEndDate)}`}
                        {i.lastWorkingDay && <> · LWD {fmtDate(i.lastWorkingDay)}</>}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {i.kind === 'EMPLOYEE' && can.employees && <>
                        <button className="btn-primary px-2.5 py-1.5 text-xs" onClick={() => setMoving(i)}><ArrowRightLeft className="h-3.5 w-3.5" />Re-allocate</button>
                        <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => { setLwdFor(key(i)); setLwd(i.reason === 'PO_CLOSED' ? new Date().toISOString().slice(0, 10) : i.poEndDate) }}>
                          <LogOut className="h-3.5 w-3.5" />Set last working day
                        </button>
                      </>}
                      {i.kind === 'VACANCY' && can.pos && (
                        <button className="btn-secondary px-2.5 py-1.5 text-xs" disabled={busy} onClick={() => cancelVacancy(i)}><Ban className="h-3.5 w-3.5" />Cancel vacancy</button>
                      )}
                      {i.kind === 'EMPLOYEE' && (
                        <Link to={`/employees/${i.employeePk}`} onClick={onClose} className="btn-ghost px-2 py-1.5 text-xs" title="Open profile"><ExternalLink className="h-3.5 w-3.5" /></Link>
                      )}
                    </div>
                  </div>
                  {lwdFor === key(i) && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2 text-sm dark:bg-slate-800/50">
                      <span>Last working day</span>
                      <input type="date" className="input h-8 w-auto" value={lwd} onChange={(e) => setLwd(e.target.value)} />
                      <button className="btn-primary px-2.5 py-1.5 text-xs" disabled={!lwd || busy} onClick={() => setLastDay(i)}>Save</button>
                      <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setLwdFor(null)}>Cancel</button>
                      <span className="text-xs text-slate-500">No replacement is requested; a past date resigns them right away.</span>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal>
      <ReallocateModal open={!!moving} onClose={() => setMoving(null)} onSaved={refresh}
        emp={moving && { id: moving.employeePk, employeeId: moving.employeeId, fullName: moving.name }}
        current={moving && { poNumber: moving.poNumber, projectName: moving.projectName, lineNumber: moving.lineNumber,
          lineItemId: moving.lineItemId, startDate: moving.assignedSince, monthlyRate: moving.monthlyRate, currency: moving.currency }} />
    </>
  )
}
