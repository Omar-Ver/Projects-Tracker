// A PO ended and people on it are still working: someone confirms, person by person, whether the same PO goes on being
// invoiced while its line has money, or they wait for the next PO at a temporary price. Until then nothing is billed.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, Check, Undo2 } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money, monthName, plainAmount } from '../format'
import { ConfirmDialog, Empty, Modal, Spinner, CardSkeleton } from './ui'

const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`
const LATER = 'LATER'

/** only: (row) => boolean, to show just some of them (a project, a PO, one person). */
export function PoEndedModal({ only, onClose, onSaved }) {
  const toast = useToast()
  const { can } = useAuth()
  const { date, refresh } = useSystem()
  const today = date?.systemDate
  const [rows, setRows] = useState(null)
  const [failed, setFailed] = useState(null)
  const [shared, setShared] = useState(0)   // people added because they share a line with those asked for
  const [action, setAction] = useState({})   // assignment id -> CONTINUE, WAIT or LATER
  const [price, setPrice] = useState({})
  const [counting, setCounting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState(null)
  const run = useRef(0)
  const possible = useRef({})   // who the money can cover at all

  useEffect(() => {
    api.get('/api/po-end').then((all) => {
      // whoever shares a line shares its money: they are decided together, or one would get all of it unseen
      const line = (r) => `${r.poNumber}#${r.lineNumber}`
      const asked = only ? all.filter(only) : all, lines = new Set(asked.map(line))
      const list = all.filter((r) => lines.has(line(r)))
      setShared(list.length - asked.length)
      const act = Object.fromEntries(list.map((r) => [r.assignmentId, r.action]))
      list.forEach((r) => { possible.current[r.assignmentId] = !!r.coveredUntil || (r.poStatus !== 'CLOSED' && Number(r.lineLeft) > Number(r.billedRate) / 28) })
      setAction(act)
      setPrice(Object.fromEntries(list.map((r) => [r.assignmentId, r.monthlyRate == null ? '' : String(r.monthlyRate)])))
      setRows(list)
      // others on the same lines aren't decided here, so the money is counted for the people shown
      if (list.length !== all.length) plan(act)
    }).catch((e) => setFailed(errorText(e)))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const choicesOf = (act, withPrice) => Object.entries(act).filter(([, a]) => a !== LATER)
    .map(([id, a]) => ({ assignmentId: Number(id), action: a, monthlyRate: withPrice && price[id] !== '' ? Number(price[id]) : null }))
  // how far the money goes depends on who shares it: counted again after each change
  const plan = (act) => {
    const mine = ++run.current
    setCounting(true)
    return api.post('/api/po-end/plan', { choices: choicesOf(act, false) }).then((all) => {
      if (mine !== run.current) return
      const byId = new Map(all.map((r) => [r.assignmentId, r]))
      setRows((old) => old.map((r) => byId.get(r.assignmentId) || r))
    }).catch((e) => { if (mine === run.current) toast.error('Could not count the money left', errorText(e)) })
      .finally(() => { if (mine === run.current) setCounting(false) })
  }
  const choose = (ids, a) => {
    const next = { ...action }
    ids.forEach((id) => { next[id] = a === 'CONTINUE' && !possible.current[id] ? 'WAIT' : a })
    setAction(next); setErrors(null); plan(next)
  }
  // the money ran out before today (or there was none): they wait from the next day on
  const waits = (r) => action[r.assignmentId] === 'WAIT' || (action[r.assignmentId] === 'CONTINUE' && r.coveredUntil && r.coveredUntil < today && (!r.lastWorkingDay || r.lastWorkingDay > r.coveredUntil))
  const picked = (rows || []).filter((r) => action[r.assignmentId] !== LATER)
  const badPrice = can.see.unitPrice && picked.some((r) => waits(r) && !(Number(price[r.assignmentId]) > 0))
  const save = async () => {
    setBusy(true); setErrors(null)
    try {
      const res = await api.post('/api/po-end', { choices: choicesOf(action, can.see.unitPrice) })
      toast.success('Confirmed', [res.continued && `${people(res.continued)} still invoiced on the same PO`, res.waiting && `${people(res.waiting)} waiting for a new PO`].filter(Boolean).join(' · '))
      onSaved?.(); refresh(); onClose()
    } catch (e) { setErrors(errorText(e)) } finally { setBusy(false) }
  }
  const groups = [...(rows || []).reduce((m, r) => m.set(r.poNumber, [...(m.get(r.poNumber) || []), r]), new Map()).values()]
  return (
    <Modal open onClose={onClose} width="max-w-4xl" title="PO ended: how do they go on?"
      footer={<>
        <button className="btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-primary" disabled={!picked.length || busy || counting || badPrice} onClick={save}>
          {busy || counting ? <Spinner className="h-4 w-4" /> : <Check className="h-4 w-4" />}Confirm {people(picked.length)}</button>
      </>}>
      {failed ? <p className="text-sm font-medium text-rose-600 dark:text-rose-400" role="alert">{failed}</p> : !rows ? <CardSkeleton lines={5} /> : !rows.length ? (
        <Empty icon={CalendarClock} title="Nobody to confirm">Everyone on an ended PO is confirmed, moved or leaving.</Empty>
      ) : (
        <div className="space-y-5 text-sm">
          <p className="text-slate-600 dark:text-slate-400">
            Nothing is billed for these people until you confirm. <b>Keep invoicing</b> bills the same PO after its end date until its line has no money left.
            {' '}<b>Wait for a PO</b> shows their amount each month without invoicing it. If someone has resigned or their contract ended, set their last working day on their profile instead.
            {' '}Confirm before you issue the month: a PO already invoiced for a month isn't billed again for it.
          </p>
          {shared > 0 && <p className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{shared === 1 ? 'Another person is' : shared + ' more people are'} listed because they share the money of the same line.</p>}
          {groups.map((g) => (
            <section key={g[0].poNumber} className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 bg-slate-50 px-4 py-3 dark:bg-white/[.03]">
                <div className="min-w-0 flex-1 basis-52">
                  <h3 className="font-semibold">{g[0].poNumber}</h3>
                  <p className="text-xs text-slate-500">{g[0].projectName} · ended {fmtDate(g[0].poEndDate)} · {people(g.length)}</p>
                </div>
                {g.length > 1 && (
                  <select className="input h-9 w-auto text-xs" value="" aria-label={`Choose for everyone on ${g[0].poNumber}`} onChange={(e) => choose(g.map((r) => r.assignmentId), e.target.value)}>
                    <option value="" disabled>Set all to…</option>
                    <option value="CONTINUE">Keep invoicing where money is left</option>
                    <option value="WAIT">Wait for a PO</option>
                    <option value={LATER}>Decide later</option>
                  </select>
                )}
              </div>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {g.map((r) => {
                  const a = action[r.assignmentId], none = !possible.current[r.assignmentId]
                  return (
                    <li key={r.assignmentId} className="grid gap-x-4 gap-y-3 px-4 py-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.3fr)_9.5rem]">
                      <div className="min-w-0">
                        <Link to={`/employees/${r.employeePk}`} onClick={onClose} className="font-medium hover:text-indigo-600 hover:underline">{r.employeeName}</Link>
                        <p className="text-xs text-slate-500"><span className="font-mono">{r.employeeId}</span> · line {r.lineNumber}</p>
                        {r.lineLeft != null && <p className="text-xs text-slate-500">{Number(r.lineLeft) > 0 ? <>{money(r.lineLeft, r.currency)} left on the line</> : 'No money left on the line'}</p>}
                        {r.contractEndDate && r.contractEndDate < today && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">Contract ended {fmtDate(r.contractEndDate)}</p>}
                        {r.lastWorkingDay && <p className="text-xs font-medium text-amber-700 dark:text-amber-300">Last working day {fmtDate(r.lastWorkingDay)}</p>}
                      </div>
                      <div className="min-w-0">
                        <select className="input" value={a} aria-label={`How ${r.employeeName} goes on`} onChange={(e) => choose([r.assignmentId], e.target.value)}>
                          <option value="CONTINUE" disabled={none}>{none ? 'Keep invoicing (no money left)' : 'Keep invoicing this PO'}</option>
                          <option value="WAIT">Wait for a PO</option>
                          <option value={LATER}>Decide later</option>
                        </select>
                        <p className="mt-1 text-xs text-slate-500">
                          {a === LATER ? `Not billed since ${fmtDate(r.from)}`
                            : a === 'WAIT' ? `Waiting from ${fmtDate(r.from)}`
                              : counting ? 'Counting the money left…'
                                : !r.coveredUntil ? <span className="font-medium text-rose-600 dark:text-rose-400">The money left doesn't cover one day</span>
                                  : <>Invoiced until <b>{fmtDate(r.coveredUntil)}</b>{waits(r) ? ', then waits for a PO' : r.lastWorkingDay === r.coveredUntil ? ', their last working day' : ', then you are asked again'}</>}
                        </p>
                      </div>
                      <div className="min-w-0">
                        {can.see.unitPrice && waits(r) && <>
                          <input type="number" min="0" step="0.01" className="input" aria-label={`Unit price of ${r.employeeName} while waiting`} value={price[r.assignmentId]} onChange={(e) => setPrice((p) => ({ ...p, [r.assignmentId]: e.target.value }))} />
                          <p className="mt-1 text-xs text-slate-500">{Number(price[r.assignmentId]) === Number(r.monthlyRate) ? 'Same unit price' : `Was ${plainAmount(r.monthlyRate)}`} per month</p>
                        </>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
          {errors && <p className="font-medium text-rose-600 dark:text-rose-400" role="alert">{errors}</p>}
        </div>
      )}
    </Modal>
  )
}

/** On the invoice draft: people who worked in the month after their PO ended, with nobody's answer yet. */
export function PoEndedCard({ preview, onSaved }) {
  const { can } = useAuth()
  const [open, setOpen] = useState(false)
  const rows = (preview.waiting || []).filter((r) => r.poEnded)
  if (!rows.length) return null
  const ids = new Set(rows.map((r) => r.employeePk)), one = rows.length === 1
  const total = rows.reduce((s, r) => s + Number(r.amount || 0), 0)
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 print:hidden dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
      <CalendarClock className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 basis-60"><b>{people(rows.length)}</b> worked in {monthName(preview.month)} after their PO ended, worth <b className="tabular-nums">{money(total, rows[0].currency)}</b>. Not on the invoice until it's confirmed how {one ? 'this person goes' : 'they go'} on.</span>
      {can.po.prices && <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setOpen(true)}>Review</button>}
      {open && <PoEndedModal only={(r) => ids.has(r.employeePk)} onClose={() => setOpen(false)} onSaved={onSaved} />}
    </div>
  )
}

/** On the profile: the PO ended (to be confirmed), or it is still invoiced after its end. */
export function PoEndInfo({ emp, cur, onSaved }) {
  const { can } = useAuth()
  const { date } = useSystem()
  const [open, setOpen] = useState(false)
  const today = date?.systemDate
  if (!today || !cur.poEndDate || cur.poEndDate >= today) return null
  const billed = cur.pastEndUntil && cur.pastEndUntil > cur.poEndDate ? cur.pastEndUntil : null
  const until = billed || cur.poEndDate
  const ask = until < today && (!emp.lastWorkingDay || emp.lastWorkingDay > until)
  if (!ask && !billed) return null
  return (
    <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
      <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">
        <p>{ask ? <><b>{billed ? 'The money on this PO ran out.' : 'This PO ended.'}</b> Nothing is billed for them after {fmtDate(until)}, until it is confirmed how they go on.</>
          : <><b>Still invoiced after the PO end</b> ({fmtDate(cur.poEndDate)}), until {fmtDate(billed)} with the money left.</>}</p>
        {can.po.prices && <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {ask && <button type="button" className="text-xs font-semibold underline" onClick={() => setOpen(true)}>Confirm how they go on</button>}
          {billed && <UndoPoEnd emp={emp} onSaved={onSaved} />}
        </div>}
      </div>
      {open && <PoEndedModal only={(r) => r.employeePk === emp.id} onClose={() => setOpen(false)} onSaved={onSaved} />}
    </div>
  )
}

/** Takes back what was confirmed when their PO ended. */
export function UndoPoEnd({ emp, onSaved }) {
  const toast = useToast()
  const { refresh } = useSystem()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const undo = async () => {
    setBusy(true)
    try { await api.post(`/api/po-end/employees/${emp.id}/undo`); toast.success('Undone', `${emp.fullName}: confirm again how they go on`); setAsking(false); refresh(); onSaved?.() }
    catch (e) { toast.error('Could not undo it', errorText(e)) } finally { setBusy(false) }
  }
  return <>
    <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold underline" onClick={() => setAsking(true)}><Undo2 className="h-3.5 w-3.5" />Undo</button>
    {asking && <ConfirmDialog open onClose={() => setAsking(false)} onConfirm={undo} busy={busy} danger={false} title="Undo what was confirmed?" confirmLabel="Undo">
      <p>{emp.fullName} goes back to the PO that ended, and you are asked again how they go on. The change history keeps a record.</p>
    </ConfirmDialog>}
  </>
}
