// Shared purchase-order UI: the PO card (lines, staff, vacancies, actions) and the dialogs to create
// and edit projects, POs and line items. Used by the Dashboard and the Purchase Orders page.
import { Fragment, Suspense, useEffect, useMemo, useState } from 'react'
import { lazy } from '../lib/lazy'
import Deferred from '../lib/Deferred'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronRight, Plus, Trash2, Pencil, Lock, Unlock, History as HistoryIcon, ArrowUp, ArrowDown, ArrowUpDown, AlertTriangle, BarChart3, Receipt } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useToast } from '../context'
import { money, fmtDate, plainAmount, fmtHc, posId } from '../format'
import { ConfirmDialog, IconButton, Modal, ProgressBar, StatusBadge } from './ui'
import HistoryTimeline from './History'
import { PositionModal } from './Positions'
import { MobileLabel, People, Stat } from './po-parts/bits'
import { lineLeft, PositionBudgetsModal } from './po-parts/PositionBudgets'
import { LineCharges, LineChargeModal, LineUsers, LineRates } from './po-parts/LineDetails'

// The PO card. Its forms and dialogs live in po-parts/ and are downloaded the first time one is opened.
const EditPoModal = lazy(() => import('./po-parts/PoForms'), 'EditPoModal')
const LineModal = lazy(() => import('./po-parts/PoForms'), 'LineModal')
const ActionCenter = lazy(() => import('./ActionCenter'))
const PoConsumption = lazy(() => import('./PoConsumption'))
const PoPurgeDialog = lazy(() => import('./PoPurge'), 'PoPurgeDialog')

/** bare: only the opened part (buttons and lines), for a table whose row already shows the PO's figures. */
export function PoCard({ po, expandAll, fullPo, projects, onChanged, bare = false }) {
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
  const expanded = open || expandAll || bare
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
    <div className={bare ? '' : 'card overflow-hidden'}>
      {!bare && <button onClick={() => setOpen((o) => !o)} className="flex w-full flex-wrap items-center gap-x-6 gap-y-2 p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <div className="flex items-center gap-2 xl:w-60 xl:shrink-0 2xl:w-72">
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
        {/* beside the PO name when there is room, otherwise below it; as many figure columns as fit, never squeezed */}
        {/* desktop: the same five columns on every card, so the figures line up from one PO to the next */}
        <div className="grid min-w-0 flex-1 basis-[38rem] grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] items-start gap-x-6 gap-y-3 text-sm xl:basis-0 xl:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.15fr)] xl:gap-x-3 xl:text-[13px] 2xl:gap-x-6 2xl:text-sm">
          <Stat label={<>PO value<span className="xl:hidden 2xl:inline"> (subtotal)</span></>} value={money(m.totalValue, po.currency)} />
          <Stat label="Billing now / mo" value={money(billingNow, po.currency)} />
          <Stat label="Utilized" value={money(m.utilized, po.currency)} sub={`${m.utilizationPct}% of the value`} />
          {closed
            ? <Stat label="Remaining" value="—" sub={<span title="A closed PO has nothing left to bill, so its unused value is not counted as remaining. Reopen the PO to count it again.">PO closed · not counted</span>} />
            : <Stat label="Remaining" value={money(m.remaining, po.currency)} danger={Number(m.remaining) < 0}
                sub={<span className={Number(m.remainingAfterPlan) < 0 ? 'text-rose-600' : ''} title="Left at the PO end if current staff and open vacancies are billed until then">{plainAmount(m.remainingAfterPlan)} after planned billing</span>} />}
          <Stat label="Staff" wrap value={<People m={m} />} />
        </div>
      </button>}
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
      {consumptionOpen && <Suspense fallback={null}><PoConsumption poId={po.poId} onClose={() => setConsumptionOpen(false)} /></Suspense>}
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
 {posId(v.id)}{v.vacatedByEmployeeId && ` (ex ${v.vacatedByEmployeeId})`} · from {v.availableFrom ? fmtDate(v.availableFrom) : (v.vacatedByEmployeeId ? "after the leaver's last day (not set yet)" : 'now')}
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

      {fullPo && <Deferred open={editing}><EditPoModal open={editing} onClose={() => setEditing(false)} po={fullPo} projects={projects} onSaved={onChanged} /></Deferred>}
      {fullPo && <Deferred open={!!lineModal}><LineModal open={!!lineModal} onClose={() => setLineModal(null)} po={fullPo} line={lineModal?.line} onSaved={onChanged} /></Deferred>}
      {purging && <Suspense fallback={null}><PoPurgeDialog po={po} onClose={() => setPurging(false)} onDone={() => { setPurging(false); onChanged() }} /></Suspense>}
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
      {actionsOpen && <Suspense fallback={null}><ActionCenter open onClose={() => setActionsOpen(false)} poId={po.poId} poNumber={po.poNumber} /></Suspense>}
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
