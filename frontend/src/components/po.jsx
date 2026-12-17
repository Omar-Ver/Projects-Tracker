// Shared purchase-order UI: the PO card (lines, staff, vacancies, actions) and the dialogs to create
// and edit projects, POs and line items. Used by the Dashboard and the Purchase Orders page.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronRight, Plus, Trash2, Pencil, Lock, Unlock, History as HistoryIcon, ArrowUp, ArrowDown, ArrowUpDown, FileUp, AlertTriangle, BarChart3, Receipt } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useToast } from '../context'
import { money, fmtDate, defaultCurrency, plainAmount, fmtHc, lineUnits, lineBudgetOf, todayIso } from '../format'
import { ConfirmDialog, Field, IconButton, Modal, ProgressBar, StatusBadge, Toggle } from './ui'
import HistoryTimeline from './History'
import ActionCenter from './ActionCenter'
import { PositionModal } from './Positions'
import PastWorkModal from './PastWork'
import PoConsumption from './PoConsumption'
import PoFileUpdate from './PoFileUpdate'
import { PoPurgeDialog } from './PoPurge'

export function PoCard({ po, expandAll, fullPo, projects, onChanged }) {
  const { can } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [consumptionOpen, setConsumptionOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [lineModal, setLineModal] = useState(null) // {} = new line, {line} = edit
  const [confirm, setConfirm] = useState(null) // {kind:'po'} | {kind:'line', line} | {kind:'status'}
  const [busy, setBusy] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [budgetLine, setBudgetLine] = useState(null) // line id whose position budget is being set
  const [budgetAll, setBudgetAll] = useState(false)
  const [positionLine, setPositionLine] = useState(null) // line id to open a position on
  // position budgets are a sensitive field: roles without it see no budget prompts at all
  const needBudget = can.see.budget ? po.lineItems.filter((li) => li.positionBudget == null) : []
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
  // charges on a line without a candidate (loaded when the card is opened)
  const [charges, setCharges] = useState([])
  const [chargeLine, setChargeLine] = useState(null) // the line a charge is being added to
  const [chargeDelete, setChargeDelete] = useState(null)
  const [purging, setPurging] = useState(false) // deleting it with everything on it
  const loadCharges = () => api.get(`/api/purchase-orders/${po.poId}/line-charges`).then(setCharges).catch(() => setCharges([]))
  useEffect(() => { if (expanded) loadCharges() }, [expanded, po.poId]) // eslint-disable-line react-hooks/exhaustive-deps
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
            <p className="font-semibold">{po.poNumber} <StatusBadge status={po.status} className="ml-1"
              title={po.status === 'ENDED' ? `The PO period ended on ${fmtDate(po.endDate)}. Extend the end date to make it active again, or close it.` : undefined} /></p>
            {po.overLimitLines > 0 && (
              <p className="mt-1 inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
                title="Billed more than the line budget up to the system date. Raise the line, amend the PO or move people.">
                <AlertTriangle className="h-3.5 w-3.5" />{po.overLimitLines} line{po.overLimitLines === 1 ? '' : 's'} over the limit
              </p>
            )}
            <p className="text-xs text-slate-500">{po.projectName} · {fmtDate(po.startDate)} → {fmtDate(po.endDate)}
              {po.status === 'ENDED' && <span className="font-medium text-orange-700 dark:text-orange-300"> · ended {fmtDate(po.endDate)}</span>}</p>
            {po.spocName && <p className="text-xs text-slate-500">SPOC: {can.see.spoc
              // the card header is a button, so this is a link-like span rather than a nested <a>
              ? <span role="link" tabIndex={0} title="Open SPOC profile"
                  className="cursor-pointer font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  onClick={(e) => { e.stopPropagation(); navigate(`/spocs/${encodeURIComponent(po.spocName)}`) }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); navigate(`/spocs/${encodeURIComponent(po.spocName)}`) } }}>{po.spocName}</span>
              : <span className="font-medium text-slate-700 dark:text-slate-200">{po.spocName}</span>}</p>}
            {needBudget.length > 0 && <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400"><AlertTriangle className="h-3 w-3" />{needBudget.length === po.lineItems.length && needBudget.length > 1 ? 'All' : needBudget.length} line{needBudget.length === 1 ? '' : 's'} need{needBudget.length === 1 ? 's' : ''} a position budget</p>}
          </div>
        </div>
        <div className="ml-auto grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-5">
          <Stat label="PO value (subtotal)" value={money(m.totalValue, po.currency)} />
          <Stat label="Billing now / mo" value={money(billingNow, po.currency)} />
          <Stat label="Utilized" value={`${money(m.utilized, po.currency)} (${m.utilizationPct}%)`} />
          {closed
            ? <Stat label="Remaining" value="—" sub={<span title="A closed PO has nothing left to bill, so its unused value is not counted as remaining. Reopen the PO to count it again.">PO closed · not counted</span>} />
            : <Stat label="Remaining" value={money(m.remaining, po.currency)} danger={Number(m.remaining) < 0}
                sub={<span className={Number(m.remainingAfterPlan) < 0 ? 'text-rose-600' : ''} title="Left at the PO end if current staff and open vacancies are billed until then">{plainAmount(m.remainingAfterPlan)} after planned billing</span>} />}
          <Stat label="Staff" value={`${m.activeEmployees} active · ${m.resigningEmployees} resigning · ${m.openVacancies} vacant`} />
        </div>
      </button>
      {expanded && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50/60 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/20">
          {can.po.edit && <button className="btn-secondary px-2.5 py-1.5 text-xs" disabled={!fullPo} onClick={() => setEditing(true)}><Pencil className="h-3.5 w-3.5" />Edit PO</button>}
          {can.po.lines && <button className="btn-secondary px-2.5 py-1.5 text-xs" disabled={!fullPo} onClick={() => setLineModal({})}><Plus className="h-3.5 w-3.5" />Add line</button>}
          {can.po.edit && <>
            {can.see.budget && can.po.lines && (
            <button className={`px-2.5 py-1.5 text-xs ${needBudget.length ? 'btn-secondary text-amber-700 dark:text-amber-300' : 'btn-secondary'}`} onClick={() => setBudgetAll(true)}>
              {needBudget.length ? <AlertTriangle className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}Position budgets{needBudget.length ? ` (${needBudget.length} missing)` : ''}
            </button>
            )}
            <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setConfirm({ kind: 'status' })}>
              {closed ? <><Unlock className="h-3.5 w-3.5" />Reopen PO</> : <><Lock className="h-3.5 w-3.5" />Close PO</>}
            </button>
          </>}
          <button className="btn-primary px-2.5 py-1.5 text-xs" onClick={() => setConsumptionOpen(true)} title="Month-by-month consumption summary"><BarChart3 className="h-3.5 w-3.5" />Consumption</button>
          <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setHistoryOpen(true)}><HistoryIcon className="h-3.5 w-3.5" />History</button>
          {can.poDeleteAll && <button className={`btn-ghost px-2.5 py-1.5 text-xs text-rose-700 dark:text-rose-400 ml-auto`} onClick={() => setPurging(true)} title="For a PO added by mistake: deletes it with its allocations, invoices, splits, charges and rewards. People on it stay and are flagged as needing a PO."><Trash2 className="h-3.5 w-3.5" />Delete with everything</button>}
          {can.del.pos && <button className={`btn-ghost px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-400 ${can.poDeleteAll ? '' : 'ml-auto'}`} onClick={() => setConfirm({ kind: 'po' })}><Trash2 className="h-3.5 w-3.5" />Delete PO</button>}
        </div>
      )}
      <Modal open={historyOpen} onClose={() => setHistoryOpen(false)} title={`Change history · ${po.poNumber}`} width="max-w-2xl">
        {historyOpen && <HistoryTimeline type="PurchaseOrder" id={po.poId} />}
      </Modal>
      {consumptionOpen && <PoConsumption poId={po.poId} onClose={() => setConsumptionOpen(false)} />}
      {expanded && (
        <div className="border-t border-slate-200 dark:border-slate-800">
          {/* Fixed-width wrapping columns (no sideways scroll); amounts in {po.currency}, shown once in the headers */}
          {/* phones: each line is a stacked block with labels; from md up a table */}
          <table className="block w-full divide-y divide-slate-100 md:table md:table-fixed dark:divide-slate-800">
            <colgroup className="hidden md:table-column-group">
              <col className="w-[27%]" /><col className="w-[12%]" /><col className="w-[17%]" /><col className="w-[15%]" /><col />
            </colgroup>
            <thead className="hidden bg-slate-50 md:table-header-group dark:bg-slate-800/40"><tr>
              <SortTh k="line">Line item</SortTh>
              <SortTh k="rate" className="text-right" sub={`(${po.currency})`}>Rate / mo</SortTh>
              <SortTh k="util">Utilization</SortTh>
              <SortTh k="remaining" className="text-right">Remaining</SortTh>
              <th className="th whitespace-normal">Assigned / vacancies</th>
            </tr></thead>
            <tbody className="block divide-y divide-slate-100 md:table-row-group dark:divide-slate-800">
              {sortedLines.map((li) => (
                <Fragment key={li.lineItemId}>
                <tr className="group grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-3 align-top md:table-row md:p-0">
                  <td className="col-span-2 block text-sm md:table-cell md:px-4 md:py-3">
                    <p className="font-semibold">Line {li.lineNumber}</p>
                    <p className="text-xs leading-snug text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300" title={li.description}>{li.description}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <p className="flex-1 text-xs text-slate-500">
                        <span className="tabular-nums">{Math.ceil(Number(li.headcount)) - li.availableSlots}/{fmtHc(li.headcount)}</span> slots used
                        {li.availableSlots > 0 && <span className="text-emerald-600 dark:text-emerald-400"> · {li.availableSlots} free</span>}
                      </p>
                      {can.po.lines && (() => {
                        const full = fullPo?.lineItems.find((x) => x.id === li.lineItemId)
                        return (
                          <div className="flex shrink-0 gap-0.5 opacity-60 group-hover:opacity-100">
                            <IconButton icon={Pencil} label="Edit line item" disabled={!full} onClick={() => setLineModal({ line: full })} />
                            {can.del.lines && <IconButton icon={Trash2} label="Delete line item" danger disabled={!full} onClick={() => setConfirm({ kind: 'line', line: full })} />}
                          </div>
                        )
                      })()}
                    </div>
                    {!can.see.budget ? null : li.positionBudget == null ? (
                      can.po.lines ? (
                        <button type="button" onClick={() => setBudgetLine(li.lineItemId)}
                          className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-500/30 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300"
                          title="This line requires a position budget. Click to add it.">
                          <AlertTriangle className="h-3 w-3" />Position budget needed · Add
                        </button>
                      ) : (
                        <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400"><AlertTriangle className="h-3 w-3" />Position budget needed</p>
                      )
                    ) : (
                      <p className="mt-1 text-[11px] text-slate-500">
                        Position budget <span className="font-medium tabular-nums text-slate-700 dark:text-slate-200">{plainAmount(li.positionBudget)}</span>
                        {can.po.lines && <button type="button" className="ml-1 text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setBudgetLine(li.lineItemId)}>change</button>}
                      </p>
                    )}
                  </td>
                  <td className="block text-sm tabular-nums md:table-cell md:px-4 md:py-3 md:text-right">
                    <MobileLabel>Rate / mo ({po.currency})</MobileLabel><LineRates li={li} />
                  </td>
                  <td className="block text-sm md:table-cell md:px-4 md:py-3">
                    <MobileLabel>Utilization</MobileLabel>
                    <ProgressBar value={li.metrics.utilizationPct} tone={li.metrics.utilizationPct > 100 ? 'bg-rose-500' : li.metrics.utilizationPct > 85 ? 'bg-amber-500' : 'bg-indigo-500'} />
                    <p className="mt-1 text-xs tabular-nums"><b>{li.metrics.utilizationPct}%</b> <span className="text-slate-500">used</span></p>
                    <p className="text-xs tabular-nums text-slate-500">{plainAmount(li.metrics.utilized)} of {plainAmount(li.metrics.totalValue)}</p>
                  </td>
                  <td className="block text-sm tabular-nums md:table-cell md:px-4 md:py-3 md:text-right">
                    <MobileLabel>Remaining</MobileLabel>
                    {closed ? <><p className="font-medium text-slate-400">—</p><p className="text-[11px] text-slate-500">PO closed</p></> : (() => {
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
                  <td className="col-span-2 block text-sm md:table-cell md:px-4 md:py-3">
                    <MobileLabel>Assigned / vacancies</MobileLabel>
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
                        <Link key={v.id} to={v.onHold ? `/positions` : `/add?vacancy=${v.id}`} className={`rounded-lg border border-dashed px-2 py-0.5 text-xs font-medium ${v.onHold ? "border-violet-400 bg-violet-50 text-violet-700 hover:bg-violet-100 dark:bg-violet-500/10 dark:text-violet-300" : "border-sky-400 bg-sky-50 text-sky-700 hover:bg-sky-100 dark:bg-sky-500/10 dark:text-sky-300"}`}
                          title={v.onHold ? "On hold: the slot is kept; resume it on the Vacancies page to fill it" : "Open vacancy — click to onboard a replacement"}>
 #{v.id}{v.vacatedByEmployeeId && ` (ex ${v.vacatedByEmployeeId})`} · from {v.availableFrom ? fmtDate(v.availableFrom) : (v.vacatedByEmployeeId ? "after the leaver's last day (not set yet)" : 'now')}
                        </Link>
                      ))}
                      {li.employees.length === 0 && li.vacancies.length === 0 && <span className="text-xs text-slate-400">Unassigned</span>}
                      {can.po.positions && !closed && li.availableSlots > 0 && fullPo && (
                        <button type="button" onClick={() => setPositionLine(li.lineItemId)} title="Open a vacant position on this line's free slot"
                          className="inline-flex items-center gap-0.5 rounded-lg border border-dashed border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-500 hover:border-sky-400 hover:text-sky-700 dark:border-slate-600 dark:hover:text-sky-300">
                          <Plus className="h-3 w-3" />Position
                        </button>
                      )}
                      {can.lineCharges && (
                        <button type="button" onClick={() => setChargeLine(li)} title="Bill a charge or adjustment on this line without a candidate (needs a reason)"
                          className="inline-flex items-center gap-0.5 rounded-lg border border-dashed border-orange-300 px-2 py-0.5 text-xs font-medium text-orange-700 hover:border-orange-400 hover:bg-orange-50 dark:border-orange-500/40 dark:text-orange-300 dark:hover:bg-orange-500/10">
                          <Receipt className="h-3 w-3" />Charge
                        </button>
                      )}
                    </div>
                    <LineCharges list={charges.filter((c) => c.lineItemId === li.lineItemId)} canDelete={can.lineCharges}
                      onDelete={(c) => setChargeDelete(c)} />
                    {(li.users?.length > 0 || li.vacancies.length > 0 || can.pastWork) && (
                      <button className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                        onClick={() => toggleLine(li.lineItemId)} aria-expanded={openLines.has(li.lineItemId)}>
                        {openLines.has(li.lineItemId) ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        Who used this line ({li.users.length})
                      </button>
                    )}
                  </td>
                </tr>
                {openLines.has(li.lineItemId) && (
                  <tr className="block bg-slate-50/70 md:table-row dark:bg-slate-800/30">
                    <td colSpan={5} className="block px-4 pb-3 pt-1 md:table-cell">
                      <LineUsers li={li} po={po} canEdit={can.po.prices} canAddPast={can.pastWork} canRatePast={can.ratePast} onChanged={onChanged} />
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
      {purging && <PoPurgeDialog po={po} onClose={() => setPurging(false)} onDone={() => { setPurging(false); onChanged() }} />}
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
      {budgetLine && <PositionBudgetsModal po={po} onlyLineId={budgetLine} onClose={() => setBudgetLine(null)} onSaved={onChanged} />}
      {fullPo && <PositionModal open={!!positionLine} onClose={() => setPositionLine(null)} onSaved={onChanged}
        projectId={fullPo.projectId} poId={fullPo.id} lineItemId={positionLine} />}
      {budgetAll && <PositionBudgetsModal po={po} onClose={() => setBudgetAll(false)} onSaved={onChanged} />}
      {actionsOpen && <ActionCenter open onClose={() => setActionsOpen(false)} poId={po.poId} poNumber={po.poNumber} />}
      {chargeLine && <LineChargeModal po={po} li={chargeLine} onClose={() => setChargeLine(null)}
        onSaved={() => { setChargeLine(null); loadCharges(); onChanged() }} />}
      <ConfirmDialog open={!!chargeDelete} onClose={() => setChargeDelete(null)} busy={busy} danger
        title="Remove line charge?" confirmLabel="Remove charge"
        onConfirm={() => run(() => api.del(`/api/purchase-orders/${po.poId}/line-charges/${chargeDelete.id}`), 'Charge removed',
          `${po.poNumber} line ${chargeDelete.lineNumber}`).then((ok) => { if (ok) { setChargeDelete(null); loadCharges() } })}>
        {chargeDelete && <>
          <p>Remove the charge of <b>{plainAmount(chargeDelete.monthlyAmount)} {chargeDelete.currency}/mo</b> on line {chargeDelete.lineNumber},
            {' '}{fmtDate(chargeDelete.from)} → {fmtDate(chargeDelete.to)}?</p>
          <p className="text-xs">Reason: {chargeDelete.reason}</p>
          <p className="text-xs">Invoices not issued yet stop billing it. Issued invoices never change.</p>
        </>}
      </ConfirmDialog>
    </div>
  )
}

/** Charges billed on one line without a candidate: amount per month, period and reason. */
function LineCharges({ list, canDelete, onDelete }) {
  if (!list.length) return null
  return (
    <ul className="mt-2 space-y-1">
      {list.map((c) => (
        <li key={c.id} className="flex items-start gap-2 rounded-lg bg-orange-50 px-2 py-1 text-xs text-orange-900 ring-1 ring-inset ring-orange-500/20 dark:bg-orange-500/10 dark:text-orange-200">
          <Receipt className="mt-0.5 h-3 w-3 shrink-0" />
          <div className="min-w-0 flex-1">
            <p><b className="tabular-nums">{plainAmount(c.monthlyAmount)}/mo</b> · {fmtDate(c.from)} → {fmtDate(c.to)}
              <span className="text-orange-700/80 dark:text-orange-300/80"> · {plainAmount(c.total)} {c.currency} in total</span></p>
            <p className="break-words text-orange-800/90 dark:text-orange-200/90" title={`Added by ${c.createdBy || 'unknown'}`}>{c.reason}</p>
          </div>
          {canDelete && <IconButton icon={Trash2} label="Remove this charge" danger onClick={() => onDelete(c)} />}
        </li>
      ))}
    </ul>
  )
}

/**
 * Bill a charge or adjustment on a line without a candidate. It is billed like a person on the line:
 * the amount per month, pro-rated by day, for a whole month or for set dates. A reason is required.
 */
function LineChargeModal({ po, li, onClose, onSaved }) {
  const toast = useToast()
  const today = todayIso()
  const [mode, setMode] = useState('month') // month | dates
  const [month, setMonth] = useState(today.slice(0, 7))
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [amount, setAmount] = useState(String(li.monthlyRate ?? ''))
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }
  const period = mode === 'month' ? (month ? { from: `${month}-01`, to: monthEnd(month) } : null) : { from, to }
  const ready = period?.from && period?.to && period.to >= period.from && amount !== '' && Number(amount) !== 0 && reason.trim()
  const save = async () => {
    setSaving(true); setErrors({})
    try {
      await api.post(`/api/purchase-orders/${po.poId ?? po.id}/line-items/${li.lineItemId}/charges`,
        { from: period.from, to: period.to, monthlyAmount: Number(amount), reason: reason.trim() })
      toast.success('Charge added', `${po.poNumber} line ${li.lineNumber}: ${plainAmount(Number(amount))} ${po.currency}/mo`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not add the charge', errorText(e)) } finally { setSaving(false) }
  }
  const outside = period?.from && (period.from < po.startDate || period.to > po.endDate)
  return (
    <Modal open onClose={onClose} title={`Add charge · ${po.poNumber} line ${li.lineNumber}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!ready || saving} onClick={save}>Add charge</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">{li.description} · line rate {plainAmount(li.monthlyRate)} {po.currency}/mo.
          {' '}Billed like a person on this line, without a candidate: the amount per month, pro-rated by day.</p>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2"><input type="radio" checked={mode === 'month'} onChange={() => setMode('month')} />A whole month</label>
          <label className="flex items-center gap-2"><input type="radio" checked={mode === 'dates'} onChange={() => setMode('dates')} />Specific dates</label>
        </div>
        {mode === 'month'
          ? <Field label="Month" required><input type="month" className="input sm:w-56" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
          : <div className="grid gap-3 sm:grid-cols-2">
              <Field label="From" required error={errors.from}><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
              <Field label="To" required error={errors.to}><input type="date" className="input" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
            </div>}
        <Field label={`Amount per month (${po.currency})`} required error={errors.monthlyAmount}
          hint="Defaults to the line rate. Use a negative amount for a credit.">
          <input type="number" step="0.01" className="input sm:w-56" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Reason" required error={errors.reason} hint="Shown on the invoice and in the PO history.">
          <textarea className="input min-h-[4.5rem]" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Client-approved extra hours for March, ref. CR-104" />
        </Field>
        {outside && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          This period is outside the PO dates ({fmtDate(po.startDate)} → {fmtDate(po.endDate)}). It is still billed on this PO.</p>}
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
          It shows on the monthly invoice and billing sheet of each month in the period as an adjustment (one month: one-off; longer: ongoing),
          and counts in the line's usage. Issued invoices never change.
        </p>
      </div>
    </Modal>
  )
}

/** Per-person usage of one PO line: billed to date, still to come, and share of what the line has used. */
function LineUsers({ li, po, canEdit, canAddPast, canRatePast, onChanged }) {
  const [editing, setEditing] = useState(null) // { kind: 'person' | 'vacancy', ... }
  const [addPast, setAddPast] = useState(false)
  return (
    <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      {canAddPast && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-xs dark:border-slate-800">
          <span className="text-slate-500">Someone worked on this line but isn't listed?</span>
          <button className="btn-secondary px-2 py-1 text-xs" onClick={() => setAddPast(true)}><Plus className="h-3 w-3" />Add past person</button>
        </div>
      )}
      {addPast && <PastWorkModal line={{ lineItemId: li.lineItemId, lineNumber: li.lineNumber, description: li.description, monthlyRate: li.monthlyRate, poNumber: po.poNumber, poStartDate: po.startDate, poEndDate: po.endDate }}
        onClose={() => setAddPast(false)} onSaved={() => { setAddPast(false); onChanged() }} />}
      <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] table-fixed text-xs md:min-w-0">
        <colgroup><col className="w-[30%]" /><col className="w-[24%]" /><col className="w-[15%]" /><col className="w-[15%]" /><col className="w-[16%]" /></colgroup>
        <thead><tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
          <th className="px-3 py-2 font-semibold">Person</th>
          <th className="px-3 py-2 font-semibold">On this line</th>
          <th className="px-3 py-2 text-right font-semibold">Used so far</th>
          <th className="px-3 py-2 text-right font-semibold">Still to come</th>
          <th className="px-3 py-2 font-semibold" title="What this person has used so far as a % of the line's budget (0% if nothing billed yet)">Share of line use</th>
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
                    <button className="ml-1 align-middle text-indigo-600 hover:text-indigo-800 dark:text-indigo-400" title={u.active ? 'Change the start date on this line' : 'Change the start and end dates on this line'}
                      aria-label={`Change ${u.fullName}'s dates on this line`}
                      onClick={() => setEditing({ kind: 'start', id: u.assignmentId, name: u.fullName, start: u.startDate || u.from, to: u.to, active: u.active, status: u.status })}>
                      <Pencil className="inline h-3 w-3" />
                    </button>
                  )}
                </p>
                <p className="whitespace-nowrap">{u.to ? fmtDate(u.to) : 'PO end'}</p>
                <p className={Number(u.monthlyRate) !== Number(li.monthlyRate) ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-slate-400'}
                  title={Number(u.monthlyRate) !== Number(li.monthlyRate) ? `Special unit price for this person (PO line price ${plainAmount(li.monthlyRate)})` : undefined}>
                  {plainAmount(u.monthlyRate)}/mo{Number(u.monthlyRate) !== Number(li.monthlyRate) && ' · special price'}
                </p>
                {(u.active ? canEdit : canRatePast) && (
                  <button className="mt-0.5 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    title={u.active ? undefined : 'Change the rate billed for the time they were on this line'}
                    onClick={() => setEditing({ kind: 'person', id: u.assignmentId, name: u.fullName, rate: u.monthlyRate, from: u.from, to: u.to, past: !u.active })}>Change unit price</button>
                )}
              </td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums">{plainAmount(u.utilized)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-slate-500">{Number(u.forecast) > 0 ? plainAmount(u.forecast) : '—'}</td>
              <td className="px-3 py-2">
                <ProgressBar value={u.shareOfUtilizedPct} tone="bg-sky-500" />
                <p className="mt-0.5 tabular-nums text-slate-500" title={`${plainAmount(u.utilized)} of the line's ${plainAmount(li.metrics?.totalValue)} budget`}>{u.shareOfUtilizedPct}%</p>
              </td>
            </tr>
          ))}
          {li.vacancies.map((v) => (
            <tr key={`v${v.id}`} className="align-top">
              <td className="px-3 py-2"><p className={`font-medium ${v.onHold ? "text-violet-700 dark:text-violet-300" : "text-sky-700 dark:text-sky-300"}`}>{v.onHold ? "On hold" : "Open"} vacancy #{v.id}</p><p className="text-slate-500">{v.role}</p></td>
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
      </div>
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
              <span><b>Correct the rate</b> for the whole {target.past ? <>period on this line ({fmtDate(target.from)} → {fmtDate(target.to)})</> : <>current period (since {fmtDate(target.from)})</>}</span></label>
            <label className="flex items-start gap-2"><input type="radio" className="mt-0.5" checked={mode === 'from'} onChange={() => setMode('from')} />
              <span><b>New rate from a date</b>: old rate until the day before, new rate from then on{target.past ? <> until they left the line ({fmtDate(target.to)})</> : null}</span></label>
            {mode === 'from' && (
              <Field label="New rate starts on" required error={errors.effectiveFrom}>
                <input type="date" className="input sm:w-56" min={target.from} max={target.past ? target.to : undefined} value={from} onChange={(e) => setFrom(e.target.value)} />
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

/**
 * A person's period on this line: the start, and for time that has ended the end too (billing on the line follows
 * it). The current line has no end of its own: it runs to the PO end or the last working day.
 */
function StartDateModal({ po, li, target, onClose, onSaved }) {
  const toast = useToast()
  const [start, setStart] = useState(target.start || '')
  const [end, setEnd] = useState(target.active ? '' : (target.to || ''))
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const endChanged = !target.active && end !== (target.to || '')
  const save = async () => {
    setSaving(true); setErrors({})
    try {
      await api.put(`/api/purchase-orders/${po.poId ?? po.id}/assignments/${target.id}/period`, { startDate: start, endDate: target.active ? null : end || null })
      toast.success('Dates on the line updated', `${target.name}: ${fmtDate(start)} → ${target.active ? (target.to ? fmtDate(target.to) : 'PO end') : fmtDate(end)}`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not change the dates', errorText(e)) } finally { setSaving(false) }
  }
  const ready = !!start && (target.active || !!end) && (start !== target.start || endChanged)
  return (
    <Modal open onClose={onClose} title={`Dates on this line · ${target.name}`}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!ready || saving} onClick={save}>Save dates</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">PO <b>{po.poNumber}</b> ({fmtDate(po.startDate)} → {fmtDate(po.endDate)}) · line {li.lineNumber} ({li.description}).
          {' '}{target.name} is on this line from <b>{fmtDate(target.start)}</b> to <b>{target.to ? fmtDate(target.to) : 'the PO end'}</b>.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start on this line" required error={errors.startDate}>
            <input type="date" autoFocus className={`input ${errors.startDate ? 'input-error' : ''}`} max={(target.active ? target.to : end) || undefined}
              value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          {target.active ? (
            <Field label="End on this line" error={errors.endDate}
              hint={target.status === 'RESIGNING' ? 'Their last working day. Change it from the Resignation panel.' : 'Runs until the PO ends. To end it, re-allocate them or set a last working day.'}>
              <input type="text" disabled className="input" value={target.to ? fmtDate(target.to) : 'PO end (still on this line)'} />
            </Field>
          ) : (
            <Field label="End on this line" required error={errors.endDate} hint="Before today, and not past their last working day or contract end. After the PO end is allowed while the line has budget">
              <input type="date" className={`input ${errors.endDate ? 'input-error' : ''}`} min={start || undefined}
                value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          )}
        </div>
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-400">
          The dates must fit the person: inside the PO, not before their hire date, not past their last working day or contract end,
          and not overlapping their other lines. If this is their first line and it started on their hire date, the hire date moves too.
          Billing on this line follows the new dates; issued invoices never change (re-generate a month if it needs them).
        </p>
      </div>
    </Modal>
  )
}

/** A column name shown above a value on phones, where the table header is hidden. */
function MobileLabel({ children }) {
  return <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 md:hidden">{children}</p>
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
  const { can } = useAuth()
  const editing = !!project
  const [form, setForm] = useState({ name: '', clientName: '', description: '', spocName: '', spocEmail: '' })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) {
      setForm(editing ? { name: project.name, clientName: project.clientName || '', description: project.description || '', spocName: project.spocName || '', spocEmail: project.spocEmail || '' }
        : { name: '', clientName: '', description: '', spocName: '', spocEmail: '' })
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
        {can.projectSpoc ? (
          <SpocFields name={form.spocName} email={form.spocEmail} errors={errors} hint="Client contact for this project, even before it has a PO. New POs on the project start with this SPOC."
            onChange={(k, v) => setForm((f) => ({ ...f, [k]: v }))} />
        ) : editing && project.spocName ? <p className="text-sm text-slate-500">Client SPOC: <b>{project.spocName}</b> (changing it needs the "Client SPOC" permission)</p> : null}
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
        <PoPeriodFields start={form.startDate} end={form.endDate} errors={errors} onChange={(p) => setForm((f) => ({ ...f, ...p }))} />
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
  const { can } = useAuth()
  const editing = !!line
  const lineSuggestions = useBudgetSuggestions(open && line && can.see.budget ? po.id : null)
  const [f, setF] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!open) return
    const next = String((Math.max(0, ...po.lineItems.map((l) => Number(l.lineNumber) || 0)) + 10))
    setF(editing
      ? { lineNumber: line.lineNumber, description: line.description, monthlyRate: line.monthlyRate, headcount: line.headcount, allocatedAmount: line.allocatedAmount, applyRateToCurrent: false, positionBudget: line.positionBudget ?? '' }
      : { lineNumber: next, description: '', monthlyRate: '', headcount: 1, allocatedAmount: '', positionBudget: '' })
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
      positionBudget: f.positionBudget === '' || f.positionBudget == null ? null : Number(f.positionBudget),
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
          hint={`${Math.ceil(Number(f.headcount || 0))} people slot(s)${editing ? ` · ${taken} currently taken${taken > Math.ceil(Number(f.headcount || 0)) ? ' (allowed: no free slots for new hires)' : ''}` : ''}`}>
          <input type="number" min="0" step="any" className={`input ${errors.headcount ? 'input-error' : ''}`} value={f.headcount}
            onChange={(e) => setF({ ...f, headcount: e.target.value, qty: undefined })} />
        </Field>
        {can.see.budget && (
          <Field label={`Position budget per position (${po.currency})`} error={errors.positionBudget}
            hint="What we pay for each position on this line after our margin. New hires on the line get it by default.">
            <input type="number" min="0" step="0.01" className={`input ${errors.positionBudget ? 'input-error' : ''}`} placeholder="Not set yet"
              value={f.positionBudget ?? ''} onChange={set('positionBudget')} />
            {editing && <BudgetSuggestions list={lineSuggestions[line.id]} value={f.positionBudget} currency={po.currency}
              onPick={(v) => setF((x) => ({ ...x, positionBudget: v }))} />}
          </Field>
        )}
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
  const { can } = useAuth()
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

  // ---- read a PO file (Ariba .htm/.pdf, Excel/CSV) into the form
  const [importOpen, setImportOpen] = useState(false)
  const [files, setFiles] = useState([])
  const [instructions, setInstructions] = useState('')
  const [mapping, setMapping] = useState({ description: 'description', headcount: 'months', skip: '' })
  const [parsing, setParsing] = useState(false)
  const [parsed, setParsed] = useState(null)
  const [existing, setExisting] = useState(null) // {po, parsed}: the file is for a PO we already have
  const [created, setCreated] = useState(null) // the new PO, for the position-budget step
  // lines read from a Qty follow the PO period: headcount = Qty ÷ PO months
  useEffect(() => {
    if (!months) return
    setLines((ls) => ls.map((l) => (l.qtyDriven && l.qty !== undefined && l.qty !== '' ? { ...l, headcount: String(Number((Number(l.qty) / months).toFixed(6))) } : l)))
  }, [months])
  // the mapping choices become instructions, before the typed ones (so typed ones win)
  const allInstructions = () => [
    mapping.description === 'part' ? 'description = part' : '',
    mapping.headcount === 'qty' ? 'headcount = qty' : '',
    mapping.skip.trim() ? `skip lines ${mapping.skip.trim()}` : '',
    instructions,
  ].filter((s) => s && s.trim()).join('\n')

  // read every file; files for the same PO are combined (a later file's line replaces the same line number)
  const readFiles = async () => {
    const all = []
    for (const f of files) {
      const fd = new FormData()
      fd.append('file', f)
      const ins = allInstructions()
      if (ins) fd.append('instructions', ins)
      all.push(await api.form('/api/purchase-orders/parse-file', fd))
    }
    const numbers = [...new Set(all.map((r) => (r.poNumber || '').toUpperCase()).filter(Boolean))]
    if (numbers.length > 1) throw new Error(`The files are for different POs (${numbers.join(', ')}). Read the files of one PO at a time.`)
    const pick = (k) => all.map((r) => r[k]).find((v) => v != null && v !== '')
    const byLine = new Map()
    all.forEach((r) => r.lines.forEach((l) => byLine.set(String(l.lineNumber).trim().toUpperCase(), l)))
    const lines = [...byLine.values()].sort((a, b) => (Number(a.lineNumber) - Number(b.lineNumber)) || String(a.lineNumber).localeCompare(String(b.lineNumber)))
    return {
      fileName: all.map((r) => r.fileName).join(', '), format: [...new Set(all.map((r) => r.format))].join(' + '),
      poNumber: pick('poNumber'), currency: pick('currency'), startDate: pick('startDate'), endDate: pick('endDate'), months: pick('months'),
      projectName: pick('projectName'), spocName: pick('spocName'), spocEmail: pick('spocEmail'), total: all.length === 1 ? all[0].total : null,
      linesTotal: lines.reduce((s, l) => s + Number(l.subtotal ?? (l.qty != null && l.unitPrice != null ? l.qty * l.unitPrice : 0)), 0),
      lines, applied: [...new Set(all.flatMap((r) => r.applied))],
      // with several files, only the warnings that still apply to the combined result
      warnings: [...new Set(all.flatMap((r) => r.warnings.filter((w) => all.length === 1 || !/PO number|no PO period|lines add up/i.test(w))))],
    }
  }

  const readFile = async () => {
    if (!files.length) return
    setParsing(true)
    try {
      const r = await readFiles()
      // a PO we already have: offer to update it (with a preview) instead of creating a duplicate
      if (r.poNumber) {
        const list = await api.get('/api/purchase-orders')
        const found = list.find((p) => p.poNumber.toUpperCase() === r.poNumber.toUpperCase())
        if (found) { setExisting({ po: found, parsed: r }); return }
      }
      const wanted = (r.projectName || '').toLowerCase()
      const project = wanted ? projects.find((p) => p.name.toLowerCase() === wanted) || projects.find((p) => p.name.toLowerCase().includes(wanted)) : null
      setForm((f) => ({
        ...f,
        poNumber: r.poNumber ?? f.poNumber, currency: r.currency ?? f.currency,
        startDate: r.startDate ?? f.startDate, endDate: r.endDate ?? f.endDate,
        spocName: r.spocName ?? f.spocName, spocEmail: r.spocEmail ?? f.spocEmail,
        projectId: project ? String(project.id) : f.projectId,
      }))
      if (r.lines.length) setLines(r.lines.map((l) => ({
        lineNumber: l.lineNumber, description: l.description || l.partNumber || '', monthlyRate: l.unitPrice == null ? '' : String(l.unitPrice),
        headcount: l.headcount == null ? '' : String(l.headcount), allocatedAmount: '',
        qty: l.qty == null ? undefined : String(l.qty),
        qtyDriven: l.qty != null && (l.headcount == null || (r.months && Math.abs(Number(l.headcount) - Number(l.qty) / r.months) < 1e-5)),
      })))
      setParsed({ ...r, projectMatched: project?.name, isNew: true })
      toast.success(r.poNumber ? `New PO ${r.poNumber}` : 'File read', `${r.lines.length} line(s) mapped. Check the fields, then create the PO.`)
    } catch (e) { toast.error('Could not read the file', errorText(e)) } finally { setParsing(false) }
  }

  const submit = async () => {
    setSaving(true)
    try {
      const r = await api.post('/api/purchase-orders', {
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
      setParsed(null); setFiles([]); setInstructions(''); setImportOpen(false)
      onCreated()
      if (can.see.budget) setCreated(r) // next: position budget per line
      else onClose()
    } catch (e) {
      setErrors(e.fieldErrors || {})
      toast.error('Could not create PO', Object.values(e.fieldErrors || {})[0] || e.message)
    } finally { setSaving(false) }
  }

  if (open && created) {
    return <PositionBudgetsModal po={created} justCreated onClose={() => { setCreated(null); onClose() }} onSaved={onCreated} />
  }
  if (open && existing) {
    return <PoFileUpdate po={existing.po} parsed={existing.parsed} qtyIsHeadcount={mapping.headcount === 'qty'}
      onBack={() => setExisting(null)} onClose={() => { setExisting(null); onClose() }}
      onDone={() => { setExisting(null); setFiles([]); setParsed(null); setImportOpen(false); onCreated(); onClose() }} />
  }

  return (
    <Modal open={open} onClose={onClose} title="New purchase order" width="max-w-3xl"
      footer={<>
        <span className="mr-auto self-center text-sm text-slate-500">Total PO value: <b className="text-slate-900 dark:text-slate-100">{money(total, form.currency)}</b></span>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={saving} onClick={submit}>Create PO</button>
      </>}>
      <div className="mb-5 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/50 p-3 dark:border-indigo-500/40 dark:bg-indigo-500/5">
        <button type="button" className="flex w-full items-center gap-2 text-left text-sm font-semibold text-indigo-700 dark:text-indigo-300" onClick={() => setImportOpen((o) => !o)} aria-expanded={importOpen}>
          {importOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          <FileUp className="h-4 w-4" />Fill from PO files
          <span className="font-normal text-slate-500">Ariba PO (.htm / .pdf) or Excel / CSV line list · an existing PO is updated instead</span>
        </button>
        {importOpen && (
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="PO file(s)" required hint="Pick several files of the same PO to read them together.">
                <input type="file" multiple className="input py-1.5 text-sm" accept=".htm,.html,.pdf,.xlsx,.xls,.csv,.txt"
                  onChange={(e) => { setFiles([...(e.target.files || [])]); setParsed(null) }} />
                {files.length > 1 && <p className="mt-1 text-xs text-slate-500">{files.length} files: {files.map((f) => f.name).join(', ')}</p>}
              </Field>
              <Field label="Instructions (optional)" hint="One per line. They override the options below.">
                <textarea rows={3} className="input font-mono text-xs" value={instructions} onChange={(e) => setInstructions(e.target.value)}
                  placeholder={'months 9\nstart 2026-04-01\nproject E-Shop'} />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Line description from">
                <select className="input text-sm" value={mapping.description} onChange={(e) => setMapping({ ...mapping, description: e.target.value })}>
                  <option value="description">The line's description text</option>
                  <option value="part">The Part # / code</option>
                </select>
              </Field>
              <Field label="Headcount from">
                <select className="input text-sm" value={mapping.headcount} onChange={(e) => setMapping({ ...mapping, headcount: e.target.value })}>
                  <option value="months">Qty ÷ PO months</option>
                  <option value="qty">Qty is the headcount</option>
                </select>
              </Field>
              <Field label="Skip lines (optional)">
                <input className="input text-sm" placeholder="e.g. 5, 7-9" value={mapping.skip} onChange={(e) => setMapping({ ...mapping, skip: e.target.value })} />
              </Field>
            </div>
            <details className="text-xs text-slate-600 dark:text-slate-400">
              <summary className="cursor-pointer font-medium">What instructions can I use?</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                <li><code>months 9</code>: PO period length. Headcount = Qty ÷ months.</li>
                <li><code>start 2026-04-01</code>, <code>end 2026-12-31</code>: PO dates (also <code>1 Apr 2026</code> or <code>01/04/2026</code>).</li>
                <li><code>po 1600492771</code>, <code>currency EGP</code>, <code>project E-Shop</code>, <code>spoc Mostafa Hassan</code>, <code>spoc email name@company.com</code></li>
                <li><code>skip line 5</code>, <code>skip lines 5,7-9</code>, <code>only lines 1-10</code></li>
                <li><code>description = part</code> (use the Part # / code) or <code>description = description</code> (the line's description text, default)</li>
                <li><code>headcount = qty</code>: the Qty already is the headcount (don't divide by months).</li>
              </ul>
              <p className="mt-1">The files are read on this server; nothing is sent anywhere else. If the PO number already exists you get a preview of the
                changes to that PO; otherwise the whole PO is filled in below. Nothing is saved until you confirm.</p>
            </details>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-primary px-3 py-1.5 text-sm" disabled={!files.length || parsing} onClick={readFile}>{parsing ? 'Reading…' : files.length > 1 ? `Read ${files.length} files` : 'Read file'}</button>
              {parsed && <span className="text-xs text-emerald-700 dark:text-emerald-400">Read {parsed.fileName} ({parsed.format}): {parsed.lines.length} line(s){parsed.total != null ? `, PO total ${plainAmount(parsed.total)} ${parsed.currency || ''}` : ''}
                {parsed.isNew && parsed.poNumber && <> · <b>{parsed.poNumber}</b> is a new PO: everything is filled in below, check it and press Create PO.</>}</span>}
            </div>
            {parsed && (parsed.applied.length > 0 || parsed.warnings.length > 0 || parsed.projectName) && (
              <div className="space-y-1 text-xs">
                {parsed.applied.length > 0 && <p className="text-slate-600 dark:text-slate-400"><b>Instructions applied:</b> {parsed.applied.join(' · ')}</p>}
                {parsed.projectName && !parsed.projectMatched && <p className="text-amber-700 dark:text-amber-300">No project named "{parsed.projectName}". Pick the project below.</p>}
                {parsed.warnings.map((w, i) => <p key={i} className="text-amber-700 dark:text-amber-300">⚠ {w}</p>)}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="PO number" required error={errors.poNumber}><input className={`input ${errors.poNumber ? 'input-error' : ''}`} placeholder="PO-2027-001" value={form.poNumber} onChange={(e) => setForm({ ...form, poNumber: e.target.value })} /></Field>
        <Field label="Project" required error={errors.projectId}>
          <select className={`input ${errors.projectId ? 'input-error' : ''}`} value={form.projectId} onChange={(e) => {
            // the project's SPOC is the starting point when none is entered yet
            const p = projects.find((x) => String(x.id) === e.target.value)
            setForm({ ...form, projectId: e.target.value, ...(!form.spocName && p?.spocName ? { spocName: p.spocName, spocEmail: p.spocEmail || '' } : {}) })
          }}>
            <option value="">Select a project…</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <PoPeriodFields start={form.startDate} end={form.endDate} errors={errors} onChange={(p) => setForm((f) => ({ ...f, ...p }))} />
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
            <div key={i} className="grid grid-cols-6 gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-12 sm:border-0 sm:p-0 dark:border-slate-800">
              <input className="input col-span-2" placeholder="Line #" value={l.lineNumber} onChange={(e) => setLine(i, 'lineNumber', e.target.value)} />
              <input className="input col-span-4 sm:col-span-3" placeholder="Role / description" value={l.description} onChange={(e) => setLine(i, 'description', e.target.value)} />
              <input className="input col-span-2" type="number" min="0" placeholder="Rate/mo" value={l.monthlyRate} onChange={(e) => setLine(i, 'monthlyRate', e.target.value)} />
              <input className="input col-span-2 px-2 sm:col-span-1" type="number" min="0" step="any" placeholder="Qty" title={months ? `PO Qty (units): headcount = Qty ÷ ${months} months` : 'PO Qty (set the PO dates first)'}
                disabled={!months} value={l.qty ?? (months ? lineUnits(l.headcount, months) : '')}
                onChange={(e) => { const q = e.target.value; setLines((ls) => ls.map((x, j) => (j === i ? { ...x, qty: q, qtyDriven: true, headcount: q === '' ? '' : String(Number((Number(q) / months).toFixed(6))) } : x))) }} />
              <input className="input col-span-2 px-2 sm:col-span-1" type="number" min="0" step="any" placeholder="Headcount" title="Headcount (decimals allowed)" value={l.headcount}
                onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, headcount: e.target.value, qty: undefined, qtyDriven: false } : x)))} />
              <div className="col-span-5 flex flex-col justify-center text-xs tabular-nums text-slate-500 sm:col-span-2 sm:text-right" title="Rate × headcount × PO months">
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

/** Known SPOC names (from all POs and projects) for suggestions while typing. */
export function useSpocNames() {
  const [names, setNames] = useState([])
  useEffect(() => {
    Promise.all([api.get('/api/purchase-orders'), api.get('/api/projects').catch(() => [])])
      .then(([list, prj]) => setNames([...new Set([...list, ...prj].map((p) => p.spocName).filter(Boolean))].sort((a, b) => a.localeCompare(b))))
      .catch(() => {})
  }, [])
  return names
}

/** SPOC name + email inputs, with suggestions so the same person is typed the same way. */
/** Merge two POs: every line of the second (with its people, vacancies and rewards) moves into the first. */
export function MergePoModal({ open, onClose, pos, onDone }) {
  const toast = useToast()
  const [keepId, setKeepId] = useState('')
  const [goneId, setGoneId] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setKeepId(''); setGoneId(''); setConfirm(false) } }, [open])
  if (!open) return null
  const sorted = [...pos].sort((a, b) => a.poNumber.localeCompare(b.poNumber))
  const keep = pos.find((p) => String(p.id) === keepId), gone = pos.find((p) => String(p.id) === goneId)
  const clash = keep && gone ? gone.lineItems.filter((l) => keep.lineItems.some((k) => k.lineNumber === l.lineNumber)).map((l) => l.lineNumber) : []
  const problem = keep && gone && (keep.id === gone.id ? 'Choose two different POs.'
    : keep.currency !== gone.currency ? `Different currencies (${keep.currency} and ${gone.currency}) can't be merged.` : null)
  const start = keep && gone ? (keep.startDate < gone.startDate ? keep.startDate : gone.startDate) : null
  const end = keep && gone ? (keep.endDate > gone.endDate ? keep.endDate : gone.endDate) : null
  const option = (p) => <option key={p.id} value={p.id}>{p.poNumber} · {p.projectName} · {p.lineItems.length} line{p.lineItems.length === 1 ? '' : 's'} · {p.status.toLowerCase()}</option>
  const run = async () => {
    setBusy(true)
    try {
      const r = await api.post('/api/purchase-orders/merge', { keepId: keep.id, removeId: gone.id })
      toast.success('POs merged', `${r.removed} → ${r.kept}: ${r.details.join('; ')}`)
      onDone(); onClose()
    } catch (e) { toast.error('Could not merge', errorText(e)); setConfirm(false) } finally { setBusy(false) }
  }
  return (
    <>
      <Modal open={!confirm} onClose={onClose} title="Merge two purchase orders" width="max-w-2xl"
        footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!keep || !gone || !!problem} onClick={() => setConfirm(true)}>Merge…</button></>}>
        <div className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-400">Every line of the second PO moves into the first, with the people, vacancies and rewards on it. The second PO is then deleted.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="PO to keep" required><select className="input" value={keepId} onChange={(e) => setKeepId(e.target.value)}><option value="">Choose…</option>{sorted.map(option)}</select></Field>
            <Field label="PO to merge in (then deleted)" required><select className="input" value={goneId} onChange={(e) => setGoneId(e.target.value)}><option value="">Choose…</option>{sorted.filter((p) => String(p.id) !== keepId).map(option)}</select></Field>
          </div>
          {problem && <p className="flex items-start gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-500/10 dark:text-rose-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{problem}</p>}
          {keep && gone && !problem && (
            <ul className="list-disc space-y-1 rounded-lg bg-slate-50 p-3 pl-8 text-sm dark:bg-slate-800/60">
              <li>{gone.lineItems.length} line{gone.lineItems.length === 1 ? '' : 's'} move from <b>{gone.poNumber}</b> to <b>{keep.poNumber}</b>.</li>
              {clash.length > 0 && <li>Line number{clash.length === 1 ? '' : 's'} {clash.join(', ')} already exist{clash.length === 1 ? 's' : ''} on {keep.poNumber}: {clash.length === 1 ? 'it gets' : 'they get'} the next free number.</li>}
              <li>The period becomes <b>{fmtDate(start)} → {fmtDate(end)}</b>; line budgets are recalculated for it.</li>
              {keep.projectId !== gone.projectId && <li>Different projects: people and positions from {gone.poNumber} stay under <b>{gone.projectName}</b>.</li>}
              <li>Refused if {gone.poNumber} is on an issued invoice (merge the other way round instead).</li>
            </ul>
          )}
        </div>
      </Modal>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={run} busy={busy} title="Merge and delete?" confirmLabel="Merge POs" requireText={gone?.poNumber}>
        <p><b>{gone?.poNumber}</b> is merged into <b>{keep?.poNumber}</b> and then deleted. This can't be undone from the app.</p>
      </ConfirmDialog>
    </>
  )
}

// ---- PO period: start + duration -> end date (and the other way round)

const iso = (d) => d.toISOString().slice(0, 10)
const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)) }
/** start + n months, the day clamped to the month's length (31 Jan + 1 month -> 28/29 Feb). */
function addMonths(start, n) {
  const y = start.getUTCFullYear(), m = start.getUTCMonth() + n, day = start.getUTCDate()
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m, Math.min(day, last)))
}
/** End date of a PO that starts on `start` and runs `n` units: 1 Jan + 12 months -> 31 Dec. */
export function periodEnd(start, n, unit) {
  const count = Number(n)
  if (!start || !count || count < 1) return ''
  const s = parseIso(start)
  const next = unit === 'days' ? new Date(s.getTime() + count * 86400000)
    : addMonths(s, unit === 'years' ? count * 12 : count)
  return iso(new Date(next.getTime() - 86400000))
}
/** The duration of an existing period, in whole months when it is, else in days. */
export function periodLength(start, end) {
  if (!start || !end || end < start) return { n: '', unit: 'months' }
  const s = parseIso(start)
  const afterEnd = iso(new Date(parseIso(end).getTime() + 86400000))
  for (let m = 1; m <= 240; m++) {
    const d = iso(addMonths(s, m))
    if (d === afterEnd) return m % 12 === 0 ? { n: String(m / 12), unit: 'years' } : { n: String(m), unit: 'months' }
    if (d > afterEnd) break
  }
  return { n: String(Math.round((parseIso(end) - s) / 86400000) + 1), unit: 'days' }
}

/** Start date, duration and end date: changing the start or the duration sets the end; typing an end updates the duration. */
export function PoPeriodFields({ start, end, errors, onChange }) {
  const [dur, setDur] = useState(() => periodLength(start, end))
  // the form can be filled from elsewhere (a PO file): keep the duration in step with the dates it receives
  useEffect(() => {
    if (!start || !end) return
    if (periodEnd(start, dur.n, dur.unit) !== end) setDur(periodLength(start, end))
  }, [start, end]) // eslint-disable-line react-hooks/exhaustive-deps
  const setStart = (s) => onChange({ startDate: s, endDate: dur.n && s ? periodEnd(s, dur.n, dur.unit) : end })
  const setDuration = (n, unit) => {
    setDur({ n, unit })
    if (start && n) onChange({ startDate: start, endDate: periodEnd(start, n, unit) })
  }
  return (
    <>
      <Field label="Start date" required error={errors.startDate}>
        <input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} />
      </Field>
      <Field label="Duration" hint={start ? 'Sets the end date' : 'Pick the start date first'}>
        <div className="flex gap-2">
          <input type="number" min="1" max="999" className="input w-24" value={dur.n} placeholder="12" aria-label="Duration"
            onChange={(e) => setDuration(e.target.value, dur.unit)} />
          <select className="input flex-1" value={dur.unit} onChange={(e) => setDuration(dur.n, e.target.value)} aria-label="Duration unit">
            <option value="months">months</option><option value="years">years</option><option value="days">days</option>
          </select>
        </div>
      </Field>
      <Field label="End date" required error={errors.endDate} hint="Filled in from the duration; you can still change it">
        <input type="date" className={`input ${errors.endDate ? 'input-error' : ''}`} min={start || undefined} value={end}
          onChange={(e) => { onChange({ startDate: start, endDate: e.target.value }); setDur(periodLength(start, e.target.value)) }} />
      </Field>
    </>
  )
}

function SpocFields({ name, email, errors, onChange, hint = 'Client contact responsible for this PO (optional)' }) {
  const names = useSpocNames()
  return (
    <>
      <Field label="Client SPOC" hint={hint} error={errors.spocName}>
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

/**
 * Set the position budget of a PO's lines (after a PO is created, or from a line's "needs a position budget" alert).
 * po: { id | poId, poNumber, currency, lineItems: [{ id | lineItemId, lineNumber, description, monthlyRate, positionBudget }] }
 */
export function PositionBudgetsModal({ po, onlyLineId, justCreated, onClose, onSaved }) {
  const toast = useToast()
  const poId = po.poId ?? po.id
  const lines = [...po.lineItems]
    .map((l) => ({ ...l, lid: l.lineItemId ?? l.id }))
    .filter((l) => !onlyLineId || l.lid === onlyLineId)
    .sort((a, b) => String(a.lineNumber).localeCompare(String(b.lineNumber), undefined, { numeric: true }))
  const [values, setValues] = useState(() => Object.fromEntries(lines.map((l) => [l.lid, l.positionBudget ?? ''])))
  const suggestions = useBudgetSuggestions(poId)
  const suggested = lines.filter((l) => suggestions[l.lid]?.length > 0).length
  const [saving, setSaving] = useState(false)
  const changed = lines.filter((l) => values[l.lid] !== '' && Number(values[l.lid]) >= 0 && Number(values[l.lid]) !== Number(l.positionBudget ?? NaN))
  const missing = lines.filter((l) => values[l.lid] === '' || values[l.lid] == null).length
  const save = async () => {
    setSaving(true)
    let done = 0
    try {
      for (const l of changed) {
        await api.put(`/api/purchase-orders/${poId}/line-items/${l.lid}/position-budget`, { positionBudget: Number(values[l.lid]) })
        done++
      }
      toast.success('Position budgets saved', `${done} line(s) on ${po.poNumber}`)
      onSaved?.(); onClose()
    } catch (e) {
      toast.error('Could not save all position budgets', `${done} saved. ${errorText(e)}`)
      if (done) onSaved?.()
    } finally { setSaving(false) }
  }
  const single = !!onlyLineId
  return (
    <Modal open onClose={onClose} title={single ? `Position budget · ${po.poNumber} line ${lines[0]?.lineNumber}` : `Position budgets · ${po.poNumber}`} width={single ? 'max-w-lg' : 'max-w-2xl'}
      footer={<>
        {!single && <span className="mr-auto self-center text-xs text-slate-500">{missing ? `${missing} line(s) still without a position budget` : 'All lines have a position budget'}</span>}
        <button className="btn-secondary" onClick={onClose}>{single ? 'Cancel' : 'Set later'}</button>
        <button className="btn-primary" disabled={saving || changed.length === 0} onClick={save}>Save{changed.length > 1 ? ` (${changed.length})` : ''}</button>
      </>}>
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">
        {single ? 'What we pay for each position on this line after our margin.' : <>{justCreated ? <>PO <b>{po.poNumber}</b> was created. </> : null}Set what we pay for each position per line after our margin.</>}
        {' '}New hires on a line get its position budget by default. Lines without one show a <span className="font-semibold text-amber-700 dark:text-amber-400">Position budget needed</span> alert on the PO until it's set.
        {suggested > 0 && <> <b>{suggested}</b> line{suggested === 1 ? '' : 's'} {suggested === 1 ? 'has' : 'have'} budgets already used for the same role on other POs: click one to use it, or type your own.</>}
      </p>
      <div className="max-h-[55vh] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
        {lines.map((l, i) => (
          <div key={l.lid} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Line {l.lineNumber}</p>
              <p className="break-words text-xs text-slate-500">{l.description} · rate {plainAmount(l.monthlyRate)}/mo</p>
            </div>
            <input type="number" min="0" step="0.01" className="input w-40" placeholder="Position budget" autoFocus={i === 0}
              aria-label={`Position budget for line ${l.lineNumber}`}
              value={values[l.lid]} onChange={(e) => setValues((v) => ({ ...v, [l.lid]: e.target.value }))} />
            <span className="w-10 text-xs text-slate-500">{po.currency}</span>
            {suggestions[l.lid]?.length > 0 && (
              <div className="basis-full">
                <BudgetSuggestions list={suggestions[l.lid]} value={values[l.lid]} currency={po.currency}
                  onPick={(v) => setValues((s) => ({ ...s, [l.lid]: v }))} />
              </div>
            )}
          </div>
        ))}
      </div>
    </Modal>
  )
}

/** Position budgets already used for the same role (or the same rate) on other POs: click one to use it, or type your own. */
function BudgetSuggestions({ list, value, currency, onPick }) {
  if (!list || list.length === 0) return null
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] text-slate-500">Used on other POs:</span>
      {list.map((s) => {
        const picked = value !== '' && value != null && Number(value) === Number(s.positionBudget)
        return (
          <button key={s.positionBudget} type="button" onClick={() => onPick(String(Number(s.positionBudget)))}
            title={`${s.match === 'SAME_ROLE' ? 'Same role' : 'Same monthly rate'} on: ${s.sources.join(', ')}`}
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset transition ${picked
              ? 'bg-indigo-600 text-white ring-indigo-600'
              : s.match === 'SAME_ROLE'
                ? 'bg-indigo-50 text-indigo-700 ring-indigo-300 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/40'
                : 'bg-slate-50 text-slate-600 ring-slate-300 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600'}`}>
            {picked && '✓ '}{plainAmount(s.positionBudget)} {currency}
            <span className="font-normal opacity-75"> · {s.match === 'SAME_ROLE' ? 'same role' : 'same rate'} · {s.sources[0]}{s.sources.length > 1 ? ` +${s.sources.length - 1}` : ''}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Suggestions for every line of a PO, keyed by line id. */
function useBudgetSuggestions(poId) {
  const [map, setMap] = useState({})
  useEffect(() => {
    if (!poId) return
    let cancel = false
    api.get(`/api/purchase-orders/${poId}/position-budget-suggestions`).then((r) => { if (!cancel) setMap(r || {}) }).catch(() => {})
    return () => { cancel = true }
  }, [poId])
  return map
}
