// Shared purchase-order UI: the PO card (lines, staff, vacancies, actions) and the dialogs to create
// and edit projects, POs and line items. Used by the Dashboard and the Purchase Orders page.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronRight, Plus, Trash2, Pencil, Lock, Unlock, History as HistoryIcon, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useToast } from '../context'
import { money, fmtDate, defaultCurrency, plainAmount, fmtHc, lineUnits, lineBudgetOf } from '../format'
import { ConfirmDialog, Field, IconButton, Modal, ProgressBar, StatusBadge, Toggle } from './ui'
import HistoryTimeline from './History'
import ActionCenter from './ActionCenter'

export function PoCard({ po, expandAll, fullPo, projects, onChanged }) {
  const { can } = useAuth()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [lineModal, setLineModal] = useState(null) // {} = new line, {line} = edit
  const [confirm, setConfirm] = useState(null) // {kind:'po'} | {kind:'line', line} | {kind:'status'}
  const [busy, setBusy] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [openLines, setOpenLines] = useState(() => new Set()) // lines showing "Who used this line"
  const toggleLine = (id) => setOpenLines((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const [sort, setSort] = useState({ key: 'line', dir: 'asc' }) // line | rate | util | remaining
  const sortBy = (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'line' ? 'asc' : 'desc' }))
  const sortedLines = useMemo(() => {
    const val = {
      line: (li) => li.lineNumber,
      rate: (li) => Number(li.monthlyRate),
      util: (li) => Number(li.metrics.utilizationPct),
      remaining: (li) => lineLeft(li),
    }[sort.key]
    const cmp = sort.key === 'line'
      ? (a, b) => String(val(a)).localeCompare(String(val(b)), undefined, { numeric: true })
      : (a, b) => val(a) - val(b)
    return [...po.lineItems].sort((a, b) => (sort.dir === 'asc' ? cmp(a, b) : cmp(b, a)))
  }, [po.lineItems, sort])
  const SortTh = ({ k, children, sub, className = '' }) => (
    <th className={`th whitespace-normal ${className}`} aria-sort={sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => sortBy(k)} title="Sort lines"
        className={`inline-flex items-center gap-1 uppercase hover:text-slate-900 dark:hover:text-slate-100 ${sort.key === k ? 'text-indigo-600 dark:text-indigo-400' : ''}`}>
        {children}
        {sort.key === k ? (sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-40" />}
      </button>
      {sub && <span className="block font-normal normal-case">{sub}</span>}
    </th>
  )
  const expanded = open || expandAll
  const m = po.metrics
  const closed = po.status === 'CLOSED'
  // people (and vacancies) who will need a decision once this PO is closed
  const onPo = (m?.activeEmployees || 0) + (m?.resigningEmployees || 0) + (m?.openVacancies || 0)
  // what the current people are billed per month at their own rates (the subtotal stays the original PO value)
  const billingNow = po.lineItems.reduce((s, li) => s + (li.users || []).filter((u) => u.active).reduce((t, u) => t + Number(u.monthlyRate), 0), 0)

  const run = async (fn, okTitle, okMsg) => {
    setBusy(true)
    try {
      await fn()
      toast.success(okTitle, okMsg)
      setConfirm(null)
      onChanged()
      return true
    } catch (e) { toast.error('Action failed', errorText(e)); return false } finally { setBusy(false) }
  }
  const onConfirm = () => {
    if (confirm.kind === 'po') return run(() => api.del(`/api/purchase-orders/${po.poId}`), 'PO deleted', po.poNumber)
    if (confirm.kind === 'line') return run(() => api.del(`/api/purchase-orders/${po.poId}/line-items/${confirm.line.id}`), 'Line item deleted', `${po.poNumber} line ${confirm.line.lineNumber}`)
    const closing = !closed
    return run(() => api.patch(`/api/purchase-orders/${po.poId}/status`, { status: closing ? 'CLOSED' : 'ACTIVE' }),
      closing ? 'PO closed' : 'PO reopened', po.poNumber)
      .then((ok) => { if (ok && closing && onPo > 0) setActionsOpen(true) })
  }

  return (
    <div className="card overflow-hidden">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full flex-wrap items-center gap-x-6 gap-y-2 p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <div className="flex items-center gap-2">
          {expanded ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
          <div>
            <p className="font-semibold">{po.poNumber} <StatusBadge status={po.status} className="ml-1" /></p>
            <p className="text-xs text-slate-500">{po.projectName} · {fmtDate(po.startDate)} → {fmtDate(po.endDate)}</p>
            {po.spocName && <p className="text-xs text-slate-500">SPOC: <span className="font-medium text-slate-700 dark:text-slate-200">{po.spocName}</span></p>}
          </div>
        </div>
        <div className="ml-auto grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-5">
          <Stat label="PO value (subtotal)" value={money(m.totalValue, po.currency)} />
          <Stat label="Billing now / mo" value={money(billingNow, po.currency)} />
          <Stat label="Utilized" value={`${money(m.utilized, po.currency)} (${m.utilizationPct}%)`} />
          <Stat label="Remaining" value={money(m.remaining, po.currency)} danger={Number(m.remaining) < 0}
            sub={<span className={Number(m.remainingAfterPlan) < 0 ? 'text-rose-600' : ''} title="Left at the PO end if current staff and open vacancies are billed until then">{plainAmount(m.remainingAfterPlan)} after planned billing</span>} />
          <Stat label="Staff" value={`${m.activeEmployees} active · ${m.resigningEmployees} resigning · ${m.openVacancies} vacant`} />
        </div>
      </button>
      {expanded && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50/60 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/20">
          {can.pos && <>
            <button className="btn-secondary px-2.5 py-1.5 text-xs" disabled={!fullPo} onClick={() => setEditing(true)}><Pencil className="h-3.5 w-3.5" />Edit PO</button>
            <button className="btn-secondary px-2.5 py-1.5 text-xs" disabled={!fullPo} onClick={() => setLineModal({})}><Plus className="h-3.5 w-3.5" />Add line</button>
            <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setConfirm({ kind: 'status' })}>
              {closed ? <><Unlock className="h-3.5 w-3.5" />Reopen PO</> : <><Lock className="h-3.5 w-3.5" />Close PO</>}
            </button>
          </>}
          <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setHistoryOpen(true)}><HistoryIcon className="h-3.5 w-3.5" />History</button>
          {can.del.pos && <button className="btn-ghost ml-auto px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-400" onClick={() => setConfirm({ kind: 'po' })}><Trash2 className="h-3.5 w-3.5" />Delete PO</button>}
        </div>
      )}
      <Modal open={historyOpen} onClose={() => setHistoryOpen(false)} title={`Change history · ${po.poNumber}`} width="max-w-2xl">
        {historyOpen && <HistoryTimeline type="PurchaseOrder" id={po.poId} />}
      </Modal>
      {expanded && (
        <div className="border-t border-slate-200 dark:border-slate-800">
          {/* Fixed-width wrapping columns (no sideways scroll); amounts in {po.currency}, shown once in the headers */}
          <table className="w-full table-fixed divide-y divide-slate-100 dark:divide-slate-800">
            <colgroup>
              <col className="w-[27%]" /><col className="w-[12%]" /><col className="w-[17%]" /><col className="w-[15%]" /><col />
            </colgroup>
            <thead className="bg-slate-50 dark:bg-slate-800/40"><tr>
              <SortTh k="line">Line item</SortTh>
              <SortTh k="rate" className="text-right" sub={`(${po.currency})`}>Rate / mo</SortTh>
              <SortTh k="util">Utilization</SortTh>
              <SortTh k="remaining" className="text-right">Remaining</SortTh>
              <th className="th whitespace-normal">Assigned / vacancies</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sortedLines.map((li) => (
                <Fragment key={li.lineItemId}>
                <tr className="group align-top">
                  <td className="px-4 py-3 text-sm">
                    <p className="font-semibold">Line {li.lineNumber}</p>
                    <p className="text-xs leading-snug text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300" title={li.description}>{li.description}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <p className="flex-1 text-xs text-slate-500">
                        <span className="tabular-nums">{Math.ceil(Number(li.headcount)) - li.availableSlots}/{fmtHc(li.headcount)}</span> slots used
                        {li.availableSlots > 0 && <span className="text-emerald-600 dark:text-emerald-400"> · {li.availableSlots} free</span>}
                      </p>
                      {can.pos && (() => {
                        const full = fullPo?.lineItems.find((x) => x.id === li.lineItemId)
                        return (
                          <div className="flex shrink-0 gap-0.5 opacity-60 group-hover:opacity-100">
                            <IconButton icon={Pencil} label="Edit line item" disabled={!full} onClick={() => setLineModal({ line: full })} />
                            {can.del.pos && <IconButton icon={Trash2} label="Delete line item" danger disabled={!full} onClick={() => setConfirm({ kind: 'line', line: full })} />}
                          </div>
                        )
                      })()}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums"><LineRates li={li} /></td>
                  <td className="px-4 py-3 text-sm">
                    <ProgressBar value={li.metrics.utilizationPct} tone={li.metrics.utilizationPct > 100 ? 'bg-rose-500' : li.metrics.utilizationPct > 85 ? 'bg-amber-500' : 'bg-indigo-500'} />
                    <p className="mt-1 text-xs tabular-nums"><b>{li.metrics.utilizationPct}%</b> <span className="text-slate-500">used</span></p>
                    <p className="text-xs tabular-nums text-slate-500">{plainAmount(li.metrics.utilized)} of {plainAmount(li.metrics.totalValue)}</p>
                  </td>
                  <td className="px-4 py-3 text-right text-sm tabular-nums">
                    {(() => {
                      const left = lineLeft(li)
                      const afterPlan = Number(li.metrics.remainingAfterPlan)
                      return <>
                        <p className={`font-medium ${left < 0 ? 'text-rose-600' : ''}`} title="Line budget − billed so far">{plainAmount(left)}</p>
                        <p className={`text-[11px] ${afterPlan < 0 ? 'text-rose-600' : 'text-slate-500'}`}
                          title="What will be left at the PO end if the current people (and open vacancies) are billed until then">
                          {plainAmount(afterPlan)} after planned billing
                        </p>
                      </>
                    })()}
                  </td>
                  <td className="px-4 py-3 text-sm">
                    <div className="flex flex-wrap gap-1.5">
                      {li.employees.map((e) => (
                        <Link key={e.id} to={`/employees/${e.id}`}
                          className={`rounded-lg px-2 py-0.5 text-xs font-medium ring-1 ring-inset hover:opacity-80 ${
                            e.status === 'RESIGNING'
                              ? 'bg-amber-50 text-amber-800 ring-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300'
                              : 'bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700'
                          }`}
                          title={e.status === 'RESIGNING' ? `Last working day ${fmtDate(e.lastWorkingDay)}` : e.fullName}>
                          {e.employeeId} · {e.fullName}{e.status === 'RESIGNING' && ` (LWD ${fmtDate(e.lastWorkingDay)})`}
                        </Link>
                      ))}
                      {li.vacancies.map((v) => (
                        <Link key={v.id} to={`/add?vacancy=${v.id}`} className="rounded-lg border border-dashed border-sky-400 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700 hover:bg-sky-100 dark:bg-sky-500/10 dark:text-sky-300"
                          title="Open vacancy — click to onboard a replacement">
                          Vacant #{v.id}{v.vacatedByEmployeeId && ` (ex ${v.vacatedByEmployeeId})`} · from {fmtDate(v.availableFrom)}
                        </Link>
                      ))}
                      {li.employees.length === 0 && li.vacancies.length === 0 && <span className="text-xs text-slate-400">Unassigned</span>}
                    </div>
                    {(li.users?.length > 0 || li.vacancies.length > 0) && (
                      <button className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                        onClick={() => toggleLine(li.lineItemId)} aria-expanded={openLines.has(li.lineItemId)}>
                        {openLines.has(li.lineItemId) ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        Who used this line ({li.users.length})
                      </button>
                    )}
                  </td>
                </tr>
                {openLines.has(li.lineItemId) && (
                  <tr className="bg-slate-50/70 dark:bg-slate-800/30">
                    <td colSpan={5} className="px-4 pb-3 pt-1">
                      <LineUsers li={li} po={po} canEdit={can.pos} onChanged={onChanged} />
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {fullPo && <EditPoModal open={editing} onClose={() => setEditing(false)} po={fullPo} projects={projects} onSaved={onChanged} />}
      {fullPo && <LineModal open={!!lineModal} onClose={() => setLineModal(null)} po={fullPo} line={lineModal?.line} onSaved={onChanged} />}
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} onConfirm={onConfirm} busy={busy}
        danger={confirm?.kind !== 'status'}
        title={confirm?.kind === 'po' ? 'Delete purchase order?' : confirm?.kind === 'line' ? 'Delete line item?' : closed ? 'Reopen PO?' : 'Close PO?'}
        confirmLabel={confirm?.kind === 'po' ? 'Delete PO' : confirm?.kind === 'line' ? 'Delete line' : closed ? 'Reopen' : 'Close PO'}
        requireText={confirm?.kind === 'po' ? po.poNumber : undefined}>
        {confirm?.kind === 'po' && <>
          <p>Permanently delete <b>{po.poNumber}</b> and all its line items?</p>
          <p className="text-xs">Only possible if nobody was ever assigned to it and it was never invoiced. Otherwise, close it instead: closed POs keep their history but accept no new hires.</p>
        </>}
        {confirm?.kind === 'line' && <p>Delete line <b>{confirm.line?.lineNumber}</b> ({confirm.line?.description}) from {po.poNumber}? Only possible if nobody was ever assigned to it.</p>}
        {confirm?.kind === 'status' && (closed
          ? <p>Reopen <b>{po.poNumber}</b> so new hires and transfers can be allocated to it again?</p>
          : <>
            <p>Close <b>{po.poNumber}</b>? No new hires or transfers can be allocated to it.</p>
            {onPo > 0
              ? <p className="rounded-lg bg-amber-50 p-2 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                <b>{onPo}</b> {onPo === 1 ? 'person / vacancy is' : 'people / vacancies are'} still on this PO. After closing, you'll get a list to
                <b> re-allocate</b> each person to another PO or <b>set their last working day</b>. They stay in the bell notifications until handled.
              </p>
              : <p>Nobody is on this PO, so nothing else is needed.</p>}
          </>)}
      </ConfirmDialog>
      {actionsOpen && <ActionCenter open onClose={() => setActionsOpen(false)} poId={po.poId} poNumber={po.poNumber} />}
    </div>
  )
}

/** Per-person usage of one PO line: billed to date, still to come, and share of what the line has used. */
function LineUsers({ li, po, canEdit, onChanged }) {
  const [editing, setEditing] = useState(null) // { kind: 'person' | 'vacancy', ... }
  return (
    <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <table className="w-full table-fixed text-xs">
        <colgroup><col className="w-[30%]" /><col className="w-[24%]" /><col className="w-[15%]" /><col className="w-[15%]" /><col className="w-[16%]" /></colgroup>
        <thead><tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
          <th className="px-3 py-2 font-semibold">Person</th>
          <th className="px-3 py-2 font-semibold">On this line</th>
          <th className="px-3 py-2 text-right font-semibold">Used so far</th>
          <th className="px-3 py-2 text-right font-semibold">Still to come</th>
          <th className="px-3 py-2 font-semibold">Share of line use</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {li.users.map((u, i) => (
            <tr key={`${u.employeePk}-${i}`} className="align-top">
              <td className="px-3 py-2">
                <Link to={`/employees/${u.employeePk}`} className="break-words font-medium text-indigo-600 hover:underline dark:text-indigo-400">{u.fullName}</Link>
                <p className="text-slate-500"><span className="font-mono">{u.employeeId}</span> · {u.active ? (u.status === 'RESIGNING' ? 'resigning' : 'current') : 'left this line'}</p>
              </td>
              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                <p className="whitespace-nowrap">
                  {fmtDate(u.from)} →
                  {canEdit && (
                    <button className="ml-1 align-middle text-indigo-600 hover:text-indigo-800 dark:text-indigo-400" title="Change start date on this line"
                      aria-label={`Change ${u.fullName}'s start date`}
                      onClick={() => setEditing({ kind: 'start', id: u.assignmentId, name: u.fullName, start: u.startDate || u.from, to: u.to })}>
                      <Pencil className="inline h-3 w-3" />
                    </button>
                  )}
                </p>
                <p className="whitespace-nowrap">{u.to ? fmtDate(u.to) : 'PO end'}</p>
                <p className={Number(u.monthlyRate) !== Number(li.monthlyRate) ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-slate-400'}
                  title={Number(u.monthlyRate) !== Number(li.monthlyRate) ? `Differs from the line rate (${plainAmount(li.monthlyRate)})` : undefined}>
                  {plainAmount(u.monthlyRate)}/mo
                </p>
                {canEdit && u.active && (
                  <button className="mt-0.5 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    onClick={() => setEditing({ kind: 'person', id: u.assignmentId, name: u.fullName, rate: u.monthlyRate, from: u.from })}>Change rate</button>
                )}
              </td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">{plainAmount(u.utilized)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-slate-500">{Number(u.forecast) > 0 ? plainAmount(u.forecast) : '—'}</td>
              <td className="px-3 py-2">
                <ProgressBar value={u.shareOfUtilizedPct} tone="bg-sky-500" />
                <p className="mt-0.5 tabular-nums text-slate-500">{u.shareOfUtilizedPct}%</p>
              </td>
            </tr>
          ))}
          {li.vacancies.map((v) => (
            <tr key={`v${v.id}`} className="align-top">
              <td className="px-3 py-2"><p className="font-medium text-sky-700 dark:text-sky-300">Open vacancy #{v.id}</p><p className="text-slate-500">{v.role}</p></td>
              <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                <p>from {fmtDate(v.availableFrom) || 'now'}</p>
                <p className={Number(v.monthlyRate) !== Number(li.monthlyRate) ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-slate-400'}>{plainAmount(v.monthlyRate)}/mo</p>
                {canEdit && <button className="mt-0.5 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                  onClick={() => setEditing({ kind: 'vacancy', id: v.id, name: `vacancy #${v.id}`, rate: v.monthlyRate })}>Change rate</button>}
              </td>
              <td className="px-3 py-2 text-right text-slate-400" colSpan={3}>billed once filled</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr className="border-t border-slate-200 font-semibold dark:border-slate-700">
          <td className="px-3 py-2" colSpan={2}>Line {li.lineNumber} total</td>
          <td className="px-3 py-2 text-right tabular-nums">{plainAmount(li.metrics.utilized)}</td>
          <td className="px-3 py-2 text-right tabular-nums text-slate-500">{plainAmount(Number(li.metrics.committed) - Number(li.metrics.utilized))}</td>
          <td className="px-3 py-2 text-slate-500">{li.metrics.utilizationPct}% of {plainAmount(li.metrics.totalValue)}</td>
        </tr></tfoot>
      </table>
      {editing?.kind === 'start' && <StartDateModal po={po} li={li} target={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged() }} />}
      {editing && editing.kind !== 'start' && <RateModal po={po} li={li} target={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged() }} />}
    </div>
  )
}

/** Rate column of a line: the line's rate, plus the rates actually billed when people are on different rates. */
function LineRates({ li }) {
  const current = (li.users || []).filter((u) => u.active)
  const groups = Object.entries(current.reduce((m, u) => { m[u.monthlyRate] = (m[u.monthlyRate] || 0) + 1; return m }, {}))
    .sort((a, b) => Number(b[0]) - Number(a[0]))
  const varies = groups.length > 1 || (groups.length === 1 && Number(groups[0][0]) !== Number(li.monthlyRate))
  const billing = current.reduce((s, u) => s + Number(u.monthlyRate), 0)
  return (
    <>
      <p>{plainAmount(li.monthlyRate)}</p>
      <p className="text-[11px] text-slate-500" title="Line subtotal per month = line rate × headcount (independent of what each person is billed)">
        subtotal {plainAmount(Number(li.monthlyRate) * Number(li.headcount))}/mo{Number(li.headcount) !== 1 ? ` (${fmtHc(li.headcount)} ×)` : ''}
      </p>
      {varies && (
        <div className="mt-1 text-[11px] leading-snug text-amber-700 dark:text-amber-400" title="People on this line are billed at different rates">
          {groups.map(([rate, n]) => <p key={rate} className="whitespace-nowrap">{n} × {plainAmount(rate)}</p>)}
        </div>
      )}
      {current.length > 0 && <p className="mt-1 text-[11px] text-slate-500" title="Sum of the current people's monthly rates">billing now {plainAmount(billing)}/mo</p>}
    </>
  )
}

/** Change one person's (or an open vacancy's) monthly rate on a line; the line budget / PO subtotal is not touched. */
function RateModal({ po, li, target, onClose, onSaved }) {
  const toast = useToast()
  const [rate, setRate] = useState(String(target.rate))
  const [mode, setMode] = useState('whole') // whole | from
  const [from, setFrom] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const person = target.kind === 'person'
  const save = async () => {
    setSaving(true); setErrors({})
    try {
      if (person) await api.put(`/api/purchase-orders/${po.poId ?? po.id}/assignments/${target.id}/rate`, { monthlyRate: Number(rate), effectiveFrom: mode === 'from' ? from : null })
      else await api.put(`/api/purchase-orders/${po.poId ?? po.id}/vacancies/${target.id}/rate`, { monthlyRate: Number(rate) })
      toast.success('Rate updated', `${target.name}: ${plainAmount(target.rate)} → ${plainAmount(Number(rate))} ${po.currency}/mo`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not change the rate', errorText(e)) } finally { setSaving(false) }
  }
  const ready = rate !== '' && Number(rate) >= 0 && Number(rate) !== Number(target.rate) && (mode === 'whole' || !!from)
  return (
    <Modal open onClose={onClose} title={`Change rate · ${target.name}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!ready || saving} onClick={save}>Save rate</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">PO <b>{po.poNumber}</b> · line {li.lineNumber} ({li.description}). Line rate {plainAmount(li.monthlyRate)}; current rate for {target.name} <b>{plainAmount(target.rate)}</b>.</p>
        <Field label={`New monthly rate (${po.currency})`} required error={errors.monthlyRate}>
          <input type="number" min="0" step="0.01" autoFocus className="input" value={rate} onChange={(e) => setRate(e.target.value)} />
        </Field>
        {person && (
          <div className="space-y-2">
            <label className="flex items-start gap-2"><input type="radio" className="mt-0.5" checked={mode === 'whole'} onChange={() => setMode('whole')} />
              <span><b>Correct the rate</b> for the whole current period (since {fmtDate(target.from)})</span></label>
            <label className="flex items-start gap-2"><input type="radio" className="mt-0.5" checked={mode === 'from'} onChange={() => setMode('from')} />
              <span><b>New rate from a date</b>: old rate until the day before, new rate from then on</span></label>
            {mode === 'from' && (
              <Field label="New rate starts on" required error={errors.effectiveFrom}>
                <input type="date" className="input sm:w-56" min={target.from} value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
            )}
          </div>
        )}
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
          Monthly invoices follow this rate. The line budget and the PO value (subtotal) stay as they are; issued invoices never change.
        </p>
      </div>
    </Modal>
  )
}

/** Move the date a person started on this line (billing on the line follows it). */
function StartDateModal({ po, li, target, onClose, onSaved }) {
  const toast = useToast()
  const [date, setDate] = useState(target.start || '')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setSaving(true); setErrors({})
    try {
      await api.put(`/api/purchase-orders/${po.poId ?? po.id}/assignments/${target.id}/start-date`, { startDate: date })
      toast.success('Start date updated', `${target.name}: ${fmtDate(target.start)} → ${fmtDate(date)}`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not change the start date', errorText(e)) } finally { setSaving(false) }
  }
  const ready = !!date && date !== target.start
  return (
    <Modal open onClose={onClose} title={`Change start date · ${target.name}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!ready || saving} onClick={save}>Save start date</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">PO <b>{po.poNumber}</b> · line {li.lineNumber} ({li.description}). {target.name} currently starts on this line on <b>{fmtDate(target.start)}</b>{target.to ? <> and ends on <b>{fmtDate(target.to)}</b></> : null}.</p>
        <Field label="New start date on this line" required error={errors.startDate}>
          <input type="date" autoFocus className={`input sm:w-56 ${errors.startDate ? 'input-error' : ''}`} max={target.to || undefined} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
          Billing on this line (utilization, remaining, invoices you generate from now on) follows the new date. Days before the PO start are never billed.
          The date can't overlap the person's other allocations. If this is their first allocation and it started on their hire date, the hire date moves too.
          Issued invoices never change. Re-generate a month if it needs the new date.
        </p>
      </div>
    </Modal>
  )
}

function Stat({ label, value, danger, sub }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`font-semibold tabular-nums ${danger ? 'text-rose-600' : ''}`}>{value}</p>
      {sub && <p className="text-[11px] tabular-nums text-slate-500">{sub}</p>}
    </div>
  )
}

export function ProjectModal({ open, onClose, onSaved, project }) {
  const toast = useToast()
  const editing = !!project
  const [form, setForm] = useState({ name: '', clientName: '', description: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) {
      setForm(editing ? { name: project.name, clientName: project.clientName || '', description: project.description || '' } : { name: '', clientName: '', description: '' })
      setErrors({})
    }
  }, [open]) // eslint-disable-line
  const submit = async () => {
    setSaving(true)
    try {
      if (editing) await api.put(`/api/projects/${project.id}`, form)
      else await api.post('/api/projects', form)
      toast.success(editing ? 'Project updated' : 'Project created', form.name)
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save project', errorText(e)) } finally { setSaving(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title={editing ? `Edit ${project.name}` : 'New project'}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={saving || !form.name} onClick={submit}>{editing ? 'Save' : 'Create project'}</button></>}>
      <div className="space-y-4">
        <Field label="Project name" required error={errors.name}><input className={`input ${errors.name ? 'input-error' : ''}`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Client"><input className="input" value={form.clientName} onChange={(e) => setForm({ ...form, clientName: e.target.value })} /></Field>
        <Field label="Description"><textarea className="input" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
      </div>
    </Modal>
  )
}

const blankLine = () => ({ lineNumber: '', description: '', monthlyRate: '', headcount: 1, allocatedAmount: '' })

export function EditPoModal({ open, onClose, po, projects, onSaved }) {
  const toast = useToast()
  const [form, setForm] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) {
      setForm({ poNumber: po.poNumber, projectId: String(po.projectId), startDate: po.startDate, endDate: po.endDate, currency: po.currency,
        spocName: po.spocName ?? '', spocEmail: po.spocEmail ?? '' })
      setErrors({})
    }
  }, [open]) // eslint-disable-line
  if (!open || !form) return null
  const set = (k) => (e) => setForm({ ...form, [k]: k === 'currency' ? e.target.value.toUpperCase() : e.target.value })
  const save = async () => {
    setSaving(true)
    try {
      await api.put(`/api/purchase-orders/${po.id}`, { ...form, projectId: Number(form.projectId) })
      toast.success('PO updated', form.poNumber.toUpperCase())
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not update PO', errorText(e)) } finally { setSaving(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title={`Edit ${po.poNumber}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={saving} onClick={save}>Save changes</button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="PO number" required error={errors.poNumber}><input className={`input ${errors.poNumber ? 'input-error' : ''}`} value={form.poNumber} onChange={set('poNumber')} /></Field>
        <Field label="Project" required error={errors.projectId}>
          <select className="input" value={form.projectId} onChange={set('projectId')}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Start date" required error={errors.startDate}><input type="date" className="input" value={form.startDate} onChange={set('startDate')} /></Field>
        <Field label="End date" required error={errors.endDate}><input type="date" className={`input ${errors.endDate ? 'input-error' : ''}`} value={form.endDate} onChange={set('endDate')} /></Field>
        <Field label="Currency" error={errors.currency}><input className="input" maxLength={3} value={form.currency} onChange={set('currency')} /></Field>
        <SpocFields name={form.spocName} email={form.spocEmail} errors={errors}
          onChange={(k, v) => setForm((f) => ({ ...f, [k]: v }))} />
      </div>
      <p className="mt-4 text-xs text-slate-500">Invoices only bill days inside the PO period, so shortening it reduces future (and re-generated) invoices. Issued invoices never change.</p>
    </Modal>
  )
}

/** Add a line item to a PO, or edit an existing one (`line`). */
export function LineModal({ open, onClose, po, line, onSaved }) {
  const toast = useToast()
  const editing = !!line
  const [f, setF] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!open) return
    const next = String((Math.max(0, ...po.lineItems.map((l) => Number(l.lineNumber) || 0)) + 10))
    setF(editing
      ? { lineNumber: line.lineNumber, description: line.description, monthlyRate: line.monthlyRate, headcount: line.headcount, allocatedAmount: line.allocatedAmount, applyRateToCurrent: false }
      : { lineNumber: next, description: '', monthlyRate: '', headcount: 1, allocatedAmount: '' })
    setErrors({})
  }, [open]) // eslint-disable-line
  if (!open || !f) return null
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const taken = editing ? line.activeCount + line.openVacancies : 0
  const rateChanged = editing && Number(f.monthlyRate) !== Number(line.monthlyRate)
  const save = async () => {
    setSaving(true)
    const body = {
      lineNumber: f.lineNumber, description: f.description, monthlyRate: Number(f.monthlyRate), headcount: Number(f.headcount),
      allocatedAmount: f.allocatedAmount === '' ? null : Number(f.allocatedAmount),
    }
    try {
      if (editing) await api.put(`/api/purchase-orders/${po.id}/line-items/${line.id}`, { ...body, applyRateToCurrent: !!f.applyRateToCurrent, applyRateFrom: f.applyRateToCurrent && f.applyRateFrom ? f.applyRateFrom : null })
      else await api.post(`/api/purchase-orders/${po.id}/line-items`, body)
      toast.success(editing ? 'Line item updated' : 'Line item added', `${po.poNumber} line ${f.lineNumber}`)
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save line item', errorText(e)) } finally { setSaving(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title={editing ? `Edit line ${line.lineNumber} · ${po.poNumber}` : `Add line item · ${po.poNumber}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={saving || !f.description || f.monthlyRate === ''} onClick={save}>{editing ? 'Save' : 'Add line'}</button></>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Line number" required error={errors.lineNumber}><input className={`input ${errors.lineNumber ? 'input-error' : ''}`} value={f.lineNumber} onChange={set('lineNumber')} /></Field>
        <Field label="Role / description" required error={errors.description}><input className="input" value={f.description} onChange={set('description')} /></Field>
        <Field label={`Monthly rate (${po.currency})`} required error={errors.monthlyRate}><input type="number" min="0" className="input" value={f.monthlyRate} onChange={set('monthlyRate')} /></Field>
        <Field label={`PO Qty (units over ${poMonthsOf(po)} months)`} hint="Optional: fills the headcount as Qty ÷ PO months">
          <input type="number" min="0" step="any" className="input" placeholder="e.g. 21"
            value={f.qty ?? lineUnits(f.headcount, poMonthsOf(po))}
            onChange={(e) => {
              const q = e.target.value
              setF({ ...f, qty: q, headcount: q === '' ? '' : String(Number((Number(q) / poMonthsOf(po)).toFixed(6))) })
            }} />
        </Field>
        <Field label="Headcount (decimals allowed)" required error={errors.headcount}
          hint={`${Math.ceil(Number(f.headcount || 0))} people slot(s)${editing ? ` · ${taken} currently taken` : ''}`}>
          <input type="number" min="0" step="any" className={`input ${errors.headcount ? 'input-error' : ''}`} value={f.headcount}
            onChange={(e) => setF({ ...f, headcount: e.target.value, qty: undefined })} />
        </Field>
        <div className="rounded-xl bg-slate-50 p-3 text-sm sm:col-span-2 dark:bg-slate-800/50">
          <p className="label">Line subtotal (calculated)</p>
          <p className="tabular-nums">
            <b>{plainAmount(Number(f.monthlyRate || 0) * Number(f.headcount || 0))}</b>/mo
            <span className="text-slate-500"> = {plainAmount(Number(f.monthlyRate || 0))} × {fmtHc(f.headcount)} headcount</span>
          </p>
          <p className="tabular-nums">
            <b>{plainAmount(lineBudgetOf(f.monthlyRate, f.headcount, poMonthsOf(po)))}</b> {po.currency} budget
            <span className="text-slate-500"> = rate × {lineUnits(f.headcount, poMonthsOf(po))} units ({fmtHc(f.headcount)} × {poMonthsOf(po)} PO months)</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">Set by the line rate and headcount. People on the line may be billed less; that doesn't change the subtotal.</p>
        </div>
      </div>
      {rateChanged && (
        <div className="mt-4 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
          <Toggle checked={!!f.applyRateToCurrent} onChange={(v) => setF({ ...f, applyRateToCurrent: v })}
            label="Also apply the new rate to current employees on this line"
            description="Otherwise only new hires get it. Invoices follow each person's rate; the line budget (PO subtotal) stays as entered above. Issued invoices never change." />
          {f.applyRateToCurrent && (
            <Field label="New rate starts on" className="mt-3" error={errors.applyRateFrom}
              hint={f.applyRateFrom ? `Old rate is billed until the day before, the new rate from ${fmtDate(f.applyRateFrom)}.` : 'Leave empty to correct the rate for their whole current period.'}>
              <input type="date" className="input sm:w-56" value={f.applyRateFrom || ''} onChange={set('applyRateFrom')} />
            </Field>
          )}
        </div>
      )}
    </Modal>
  )
}

export function NewPoModal({ open, onClose, projects, onCreated }) {
  const toast = useToast()
  const [form, setForm] = useState({ poNumber: '', projectId: '', startDate: '', endDate: '', currency: 'EGP', spocName: '', spocEmail: '' })
  const [lines, setLines] = useState([{ ...blankLine(), lineNumber: '10' }])
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) setForm((f) => (f.poNumber ? f : { ...f, currency: 'EGP' })) }, [open])

  const months = useMemo(() => {
    if (!form.startDate || !form.endDate) return 0
    const [ys, ms] = form.startDate.split('-').map(Number)
    const [ye, me] = form.endDate.split('-').map(Number)
    return Math.max(0, (ye - ys) * 12 + (me - ms) + 1)
  }, [form.startDate, form.endDate])

  const setLine = (i, k, v) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)))
  const total = lines.reduce((s, l) => s + lineBudgetOf(l.monthlyRate, l.headcount, months), 0)

  const submit = async () => {
    setSaving(true)
    try {
      await api.post('/api/purchase-orders', {
        ...form,
        projectId: form.projectId ? Number(form.projectId) : null,
        lineItems: lines.map((l) => ({
          lineNumber: l.lineNumber, description: l.description, monthlyRate: Number(l.monthlyRate),
          headcount: Number(l.headcount), allocatedAmount: l.allocatedAmount === '' ? null : Number(l.allocatedAmount),
        })),
      })
      toast.success('Purchase order created', `${form.poNumber.toUpperCase()} with ${lines.length} line item(s)`)
      setForm({ poNumber: '', projectId: '', startDate: '', endDate: '', currency: 'EGP', spocName: '', spocEmail: '' })
      setLines([{ ...blankLine(), lineNumber: '10' }]); setErrors({})
      onCreated(); onClose()
    } catch (e) {
      setErrors(e.fieldErrors || {})
      toast.error('Could not create PO', Object.values(e.fieldErrors || {})[0] || e.message)
    } finally { setSaving(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="New purchase order" width="max-w-3xl"
      footer={<>
        <span className="mr-auto self-center text-sm text-slate-500">Total PO value: <b className="text-slate-900 dark:text-slate-100">{money(total, form.currency)}</b></span>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={saving} onClick={submit}>Create PO</button>
      </>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="PO number" required error={errors.poNumber}><input className={`input ${errors.poNumber ? 'input-error' : ''}`} placeholder="PO-2027-001" value={form.poNumber} onChange={(e) => setForm({ ...form, poNumber: e.target.value })} /></Field>
        <Field label="Project" required error={errors.projectId}>
          <select className={`input ${errors.projectId ? 'input-error' : ''}`} value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
            <option value="">Select a project…</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Start date" required error={errors.startDate}><input type="date" className="input" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
        <Field label="End date" required error={errors.endDate} hint={months ? `${months} month(s)` : ''}><input type="date" className={`input ${errors.endDate ? 'input-error' : ''}`} value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
        <Field label="Currency"><input className="input" maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} /></Field>
        <SpocFields name={form.spocName} email={form.spocEmail} errors={errors}
          onChange={(k, v) => setForm((f) => ({ ...f, [k]: v }))} />
      </div>
      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between">
          <p className="label mb-0">Line items</p>
          {errors.lineItems && <p className="text-xs text-rose-600">{errors.lineItems}</p>}
          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setLines((l) => [...l, { ...blankLine(), lineNumber: String((l.length + 1) * 10) }])}><Plus className="h-3 w-3" />Add line</button>
        </div>
        <div className="space-y-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-12 gap-2">
              <input className="input col-span-2" placeholder="Line #" value={l.lineNumber} onChange={(e) => setLine(i, 'lineNumber', e.target.value)} />
              <input className="input col-span-3" placeholder="Role / description" value={l.description} onChange={(e) => setLine(i, 'description', e.target.value)} />
              <input className="input col-span-2" type="number" min="0" placeholder="Rate/mo" value={l.monthlyRate} onChange={(e) => setLine(i, 'monthlyRate', e.target.value)} />
              <input className="input col-span-1 px-2" type="number" min="0" step="any" placeholder="Qty" title={months ? `PO Qty (units): headcount = Qty ÷ ${months} months` : 'PO Qty (set the PO dates first)'}
                disabled={!months} value={l.qty ?? (months ? lineUnits(l.headcount, months) : '')}
                onChange={(e) => { const q = e.target.value; setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: q, headcount: q === '' ? '' : String(Number((Number(q) / months).toFixed(6))) } : x))) }} />
              <input className="input col-span-1 px-2" type="number" min="0" step="any" title="Headcount (decimals allowed)" value={l.headcount}
                onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, headcount: e.target.value, qty: undefined } : x)))} />
              <div className="col-span-2 flex flex-col justify-center text-right text-xs tabular-nums text-slate-500" title="Rate × headcount × PO months">
                <span className="font-semibold text-slate-700 dark:text-slate-200">{plainAmount(lineBudgetOf(l.monthlyRate, l.headcount, months))}</span>
                <span>budget</span>
              </div>
              <button className="btn-ghost col-span-1 px-0" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">Each line's budget is its monthly rate × headcount × PO months; the PO value is the sum of the lines. Enter the PO Qty (units) to set headcount = Qty ÷ PO months (decimals allowed).</p>
      </div>
    </Modal>
  )
}

/** Known SPOC names (from all POs) for suggestions while typing. */
export function useSpocNames() {
  const [names, setNames] = useState([])
  useEffect(() => {
    api.get('/api/purchase-orders')
      .then((list) => setNames([...new Set(list.map((p) => p.spocName).filter(Boolean))].sort((a, b) => a.localeCompare(b))))
      .catch(() => {})
  }, [])
  return names
}

/** SPOC name + email inputs, with suggestions so the same person is typed the same way. */
function SpocFields({ name, email, errors, onChange }) {
  const names = useSpocNames()
  return (
    <>
      <Field label="Project SPOC" hint="Client contact responsible for this PO (optional)" error={errors.spocName}>
        <input className="input" list="spoc-names" maxLength={150} value={name || ''} onChange={(e) => onChange('spocName', e.target.value)} placeholder="e.g. Mostafa Abotalb" />
        <datalist id="spoc-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      </Field>
      <Field label="SPOC email" hint="Optional" error={errors.spocEmail}>
        <input type="email" className={`input ${errors.spocEmail ? 'input-error' : ''}`} maxLength={200} value={email || ''} onChange={(e) => onChange('spocEmail', e.target.value)} />
      </Field>
    </>
  )
}

/** Number of calendar months a PO spans (first to last month, inclusive) - the budget multiplier. */
export function poMonthsOf(po) {
  if (!po?.startDate || !po?.endDate) return 1
  const [sy, sm] = po.startDate.split('-').map(Number)
  const [ey, em] = po.endDate.split('-').map(Number)
  return Math.max(1, (ey - sy) * 12 + (em - sm) + 1)
}

/** What is left on a line item right now: line budget − amount billed (utilized) so far. */
function lineLeft(li) {
  return Number(li.metrics.remaining)
}
