import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, ArrowRightLeft, LogOut, Ban, CheckCircle2, ExternalLink, IdCard, FileWarning, Link2, AlertOctagon } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money, plainAmount, fmtHc } from '../format'
import { Modal, Spinner, StatusBadge } from './ui'
import ReallocateModal from './ReallocateModal'
import { AssignPoModal, PoMissingBadge } from './Positions'
import { CancelVacancyModal } from './VacancyEdit'
import FilledNotices, { ChangeNotices, DecisionNotices, NOTIFICATIONS_CHANGED } from './FilledNotices'
import { ApprovalNotices } from './Blacklist'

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
  // reload when notifications are marked as read (bell count)
  useEffect(() => {
    const f = () => setTick((x) => x + 1)
    window.addEventListener(NOTIFICATIONS_CHANGED, f)
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, f)
  }, [])
  return data
}

/** Top-bar bell: number of people/vacancies on closed, ended or soon-ending POs. */
export function NotificationBell() {
  const data = useActions(null)
  const [open, setOpen] = useState(false)
  // red when anyone is on a closed / ended PO or a line can't cover next month; amber for "soon" items
  const urgent = data ? data.closed + data.expired + (data.linesShort || 0) + (data.overLimit?.length || 0) : 0
  const total = data ? data.items.length + (data.lines?.length || 0) + (data.overLimit?.length || 0) + (data.newIds?.length || 0) + (data.noPo?.length || 0) + (data.filled?.length || 0) + (data.changes?.length || 0) + (data.missingLwd?.length || 0) + (data.approvals?.length || 0) + (data.decisions?.length || 0) : 0
  // only news (position filled, changes): nothing to act on, so a calm blue badge
  const infoOnly = !!data && total > 0 && total === (data.filled?.length || 0) + (data.changes?.length || 0) + (data.decisions?.length || 0)
  return (
    <>
      <button onClick={() => setOpen(true)} className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-cyan-400/40 hover:bg-cyan-400/10 hover:text-cyan-600 focus:outline-none focus:ring-2 focus:ring-cyan-400/50 dark:border-white/[.09] dark:bg-white/[.035] dark:text-slate-400 dark:hover:text-cyan-200" aria-label={`${total} item(s) need action`}
        title={total ? `${data.closed + data.expired} on closed / ended POs · ${data.endingSoon} on POs ending soon · ${data.overLimit?.length || 0} PO line(s) over their limit · ${data.linesShort || 0} PO line(s) can't cover next month · ${data.linesLow || 0} running out · ${data.newIds?.length || 0} joined with a temporary Employee ID · ${data.noPo?.length || 0} position(s) waiting for a PO · ${data.filled?.length || 0} position(s) filled · ${data.missingLwd?.length || 0} resigned without a last working day · ${data.changes?.length || 0} change(s) by others · ${data.approvals?.length || 0} blacklisted re-hire(s) to approve · ${data.decisions?.length || 0} answer(s) to your requests` : 'Nothing new'}>
        <Bell size={16} />
        {total > 0 && (
          <span className={`absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full border-2 border-white px-1 text-[10px] font-bold text-white dark:border-surface-side ${urgent ? 'bg-rose-500' : infoOnly ? 'bg-sky-500' : 'bg-amber-500'}`}>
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
  const [cancelling, setCancelling] = useState(null)   // vacancy being cancelled (asks for the reason)

  const items = data?.items || []
  const lines = data?.lines || []
  const newIds = data?.newIds || []
  const noPo = data?.noPo || []
  const filled = data?.filled || []
  const changes = data?.changes || []
  const missingLwd = data?.missingLwd || []
  const overLimit = data?.overLimit || []
  const approvals = data?.approvals || []
  const decisions = data?.decisions || []
  const [assigning, setAssigning] = useState(null)
  const keepId = async (n) => {
    setBusy(true)
    try {
      await api.put(`/api/employees/${n.employeePk}/confirm-employee-id`)
      toast.success('Employee ID kept', `${n.employeeId} · ${n.name}`)
      refresh()
    } catch (e) { toast.error('Could not save', errorText(e)) } finally { setBusy(false) }
  }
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
    // asks for the reason first
    setCancelling({ id: i.vacancyId, role: i.name, poNumber: i.poNumber, lineNumber: i.lineNumber, projectName: i.projectName })
  }

  return (
    <>
      <Modal open={open && !moving && !assigning && !cancelling} onClose={onClose} width="max-w-4xl"
        title={poNumber ? `Action needed: PO ${poNumber}` : 'Notifications'}
        footer={<button className="btn-primary" onClick={onClose}>Done</button>}>
        {!data ? <div className="flex justify-center p-8"><Spinner /></div> : items.length === 0 && lines.length === 0 && overLimit.length === 0 && newIds.length === 0 && noPo.length === 0 && filled.length === 0 && changes.length === 0 && missingLwd.length === 0 && approvals.length === 0 && decisions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-slate-500">
            <CheckCircle2 className="h-8 w-8 text-emerald-500" />
            <p className="font-semibold text-slate-700 dark:text-slate-200">Nothing to do</p>
            <p>{poNumber ? `Nobody is left on ${poNumber} and its lines have budget for the coming months.` : 'No one is on a closed, ended or soon-ending PO, and every PO line has budget for the coming months.'}</p>
          </div>
        ) : (
          <div className="space-y-7">
          <ApprovalNotices items={approvals} onOpen={onClose} />
          {decisions.length > 0 && <DecisionNotices items={decisions} onOpen={onClose} />}
          {filled.length > 0 && <FilledNotices items={filled} onOpen={onClose} />}
          {changes.length > 0 && <ChangeNotices items={changes} onOpen={onClose} showHint={filled.length === 0} />}
          <MissingLwd items={missingLwd} onOpen={onClose} />
          {newIds.length > 0 && (
            <div className="space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><IdCard className="h-4 w-4 text-amber-500" />Joined: add their Employee ID ({newIds.length})</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                These people have joined but still have the temporary ID the system gave them. <b>Set Employee ID</b> to enter the HR code
                they were given, or <b>Keep this ID</b> if it is already the real one.
              </p>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {newIds.map((n) => (
                  <li key={n.employeePk} className="flex flex-wrap items-center gap-3 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm">
                        <Link to={`/employees/${n.employeePk}`} onClick={onClose} className="font-semibold hover:underline">{n.name}</Link>
                        <span className="rounded bg-amber-100 px-1.5 font-mono text-xs text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{n.employeeId}</span>
                      </p>
                      <p className="mt-1 text-xs text-slate-500">Joined {fmtDate(n.hireDate)} · {n.role}{n.projectName ? ` · ${n.projectName}` : ''}{n.poNumber ? ` · PO ${n.poNumber}` : ''}</p>
                    </div>
                    {can.edit.nameId && <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:shrink-0">
                      <Link to={`/employees/${n.employeePk}?setId=1`} onClick={onClose} className="btn-primary flex-1 whitespace-nowrap px-3 py-1.5 text-xs sm:flex-none">Set Employee ID</Link>
                      <button className="btn-secondary flex-1 whitespace-nowrap px-3 py-1.5 text-xs sm:flex-none" disabled={busy} onClick={() => keepId(n)}>Keep this ID</button>
                    </div>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {noPo.length > 0 && (
            <div className="space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><FileWarning className="h-4 w-4 text-amber-500" />Positions waiting for a PO ({noPo.length})</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                These positions were opened before their PO arrived. Follow up with the client for the PO; once it is in the system,
                <b> Assign PO</b> to put the position on its line. Anyone already hired onto it without a PO is put on the line at the same time.
              </p>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {noPo.map((n) => (
                  <li key={n.vacancyId} className="flex flex-wrap items-center gap-3 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold">{n.role}</span><PoMissingBadge />{n.filledByName && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">Hired without PO: {n.filledByName}{n.filledByEmployeeId ? ` (${n.filledByEmployeeId})` : ''}</span>}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {n.projectName} · #{n.vacancyId} · opened {fmtDate(n.openedOn)} ({n.daysWaiting === 0 ? 'today' : `${n.daysWaiting} day${n.daysWaiting === 1 ? '' : 's'} waiting`})
                        {n.availableFrom ? ` · needed from ${fmtDate(n.availableFrom)}` : ''}{n.notes ? ` · ${n.notes}` : ''}
                      </p>
                    </div>
                    {can.po.assign && <button className="btn-primary px-3 py-1.5 text-xs" onClick={() => setAssigning(n)}><Link2 className="h-3.5 w-3.5" />Assign PO</button>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {overLimit.length > 0 && <OverLimitAlerts lines={overLimit} onClose={onClose} />}
          {lines.length > 0 && <LineAlerts lines={lines} onClose={onClose} />}
          {items.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">People on closed or ending POs ({items.length})</h3>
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
                    {/* phones: the buttons get a row of their own and wrap, instead of running past the sheet's edge */}
                    <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:shrink-0">
                      {i.kind === 'EMPLOYEE' && can.emp.resign && <>
                        <button className="btn-primary flex-1 whitespace-nowrap px-2.5 py-1.5 text-xs sm:flex-none" onClick={() => setMoving(i)}><ArrowRightLeft className="h-3.5 w-3.5" />Re-allocate</button>
                        <button className="btn-secondary flex-1 whitespace-nowrap px-2.5 py-1.5 text-xs sm:flex-none" onClick={() => { setLwdFor(key(i)); setLwd(i.reason === 'PO_CLOSED' ? new Date().toISOString().slice(0, 10) : i.poEndDate) }}>
                          <LogOut className="h-3.5 w-3.5" />Set last working day
                        </button>
                      </>}
                      {i.kind === 'VACANCY' && can.po.positions && (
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
                      <input type="date" className="input h-9 w-auto min-w-0 max-w-full" value={lwd} onChange={(e) => setLwd(e.target.value)} />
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
          </div>
        )}
      </Modal>
      <AssignPoModal vacancy={assigning} onClose={() => setAssigning(null)} />
      {cancelling && <CancelVacancyModal vacancy={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); refresh() }} />}
      <ReallocateModal open={!!moving} onClose={() => setMoving(null)} onSaved={refresh}
        emp={moving && { id: moving.employeePk, employeeId: moving.employeeId, fullName: moving.name }}
        current={moving && { poNumber: moving.poNumber, projectName: moving.projectName, lineNumber: moving.lineNumber,
          lineItemId: moving.lineItemId, startDate: moving.assignedSince, monthlyRate: moving.monthlyRate, currency: moving.currency }} />
    </>
  )
}

/** PO lines whose remaining budget can't carry the coming months at the current people's rates. */
function LineAlerts({ lines, onClose }) {
  const month = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold">PO line budgets ({lines.length})</h3>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        These lines don't have enough budget left for the people billed on them. <b>Action required:</b> ask the client to
        raise the line (rate or headcount) or issue a PO amendment / new PO, re-allocate people to another line or PO,
        or check that the rates and dates are right.
      </p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {lines.map((l) => {
          const red = l.reason === 'LINE_CANT_COVER_NEXT_MONTH'
          return (
            <li key={l.lineItemId} className="p-3">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${red ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300'}`}>
                      {red ? `Can't cover ${month(l.nextMonth)}` : 'Running out'}
                    </span>
                    <span className="font-semibold">PO {l.poNumber} · Line {l.lineNumber}</span>
                    <span className="break-all text-xs text-slate-500">{l.description}</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {l.projectName}{l.spocName ? ` · SPOC ${l.spocName}` : ''} · line rate {plainAmount(l.lineRate)} × {fmtHc(l.headcount)}
                  </p>
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                    <div><dt className="text-slate-400">Line budget</dt><dd className="font-medium tabular-nums">{plainAmount(l.budget)}</dd></div>
                    <div><dt className="text-slate-400">Billed to end of this month</dt><dd className="font-medium tabular-nums">{plainAmount(l.billedThroughThisMonth)}</dd></div>
                    <div><dt className="text-slate-400">Left after this month</dt><dd className={`font-semibold tabular-nums ${Number(l.leftAfterThisMonth) < 0 ? 'text-rose-600' : ''}`}>{plainAmount(l.leftAfterThisMonth)}</dd></div>
                    <div><dt className="text-slate-400">{month(l.nextMonth)} needs</dt><dd className="font-medium tabular-nums">{plainAmount(l.nextMonthNeed)}</dd></div>
                  </dl>
                  <p className={`mt-2 text-xs font-semibold ${red ? 'text-rose-700 dark:text-rose-300' : 'text-amber-700 dark:text-amber-300'}`}>
                    {red
                      ? <>Short by {plainAmount(l.shortfall)} {l.currency} for {month(l.nextMonth)}</>
                      : <>Covers {month(l.nextMonth)}; short by {plainAmount(l.shortfall)} {l.currency} the month after</>}
                    {Number(l.monthlyBilling) > 0 && <span className="font-normal text-slate-500"> · about {l.monthsCovered} month(s) of billing left at {plainAmount(l.monthlyBilling)}/mo</span>}
                  </p>
                  {l.people.length > 0 && <p className="mt-1 text-xs text-slate-500">Billed on it next month: {l.people.join(', ')}</p>}
                </div>
                <Link to={`/purchase-orders?po=${encodeURIComponent(l.poNumber)}`} onClick={onClose} className="btn-secondary shrink-0 px-2.5 py-1.5 text-xs">
                  Open PO<ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** People marked as resigned whose last working day still has to be set. */
function MissingLwd({ items, onOpen }) {
  if (!items.length) return null
  return (
    <div className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><LogOut className="h-4 w-4 text-amber-500" />Resigned: last working day missing ({items.length})</h3>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        These people were marked as resigned without a last working day. They stay on their PO line and are billed until it is set.
      </p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        {items.map((n) => (
          <li key={n.employeePk} className="flex flex-wrap items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <Link to={`/employees/${n.employeePk}`} onClick={onOpen} className="font-semibold hover:underline">{n.name}</Link>
                <span className="font-mono text-xs text-slate-500">{n.employeeId}</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">{[n.role, n.projectName, n.poNumber && `PO ${n.poNumber}`, n.reason && `reason: ${n.reason}`].filter(Boolean).join(' · ')}</p>
            </div>
            <Link to={`/employees/${n.employeePk}`} onClick={onOpen} className="btn-primary whitespace-nowrap px-3 py-1.5 text-xs">Set last working day</Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** PO lines that have billed more than their budget up to the (system) date. */
function OverLimitAlerts({ lines, onClose }) {
  return (
    <div className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300">
        <AlertOctagon className="h-4 w-4" />PO lines over their limit ({lines.length})
      </h3>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        These lines have billed more than their budget. <b>Action required:</b> get the line raised or a PO amendment, or move people to another line.
      </p>
      <ul className="divide-y divide-rose-100 rounded-xl border border-rose-200 dark:divide-rose-500/20 dark:border-rose-500/30">
        {lines.map((l) => (
          <li key={l.lineItemId} className="flex flex-wrap items-start gap-3 p-3">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="rounded-md bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">Over by {plainAmount(l.over)} {l.currency}</span>
                <span className="font-semibold">PO {l.poNumber} · Line {l.lineNumber}</span>
                <span className="break-all text-xs text-slate-500">{l.description}</span>
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {l.projectName}{l.spocName ? ` · SPOC ${l.spocName}` : ''} · budget {plainAmount(l.budget)} · billed to date {plainAmount(l.utilized)}
              </p>
              {l.people.length > 0 && <p className="mt-1 text-xs text-slate-500">On it: {l.people.join(', ')}</p>}
            </div>
            <Link to={`/purchase-orders?po=${encodeURIComponent(l.poNumber)}`} onClick={onClose} className="btn-secondary shrink-0 px-2.5 py-1.5 text-xs">
              Open PO<ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
