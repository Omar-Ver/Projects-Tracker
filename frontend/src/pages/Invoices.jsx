import { useEffect, useState } from 'react'
import { FileSpreadsheet, FileDown, Printer, Stamp, FileText, Eye, ArrowLeft, Info, Trash2, Sheet, AlertTriangle, FolderKanban, ClipboardList, UserRound, X, CalendarRange } from 'lucide-react'
import { Link } from 'react-router-dom'
import MultiSelect from '../components/MultiSelect'
import { api, errorText, qs } from '../api'
import { useAuth, useSettings, useSystem, useToast } from '../context'
import { fmtDate, fmtDateTime, money, monthName, plainAmount } from '../format'
import { ConfirmDialog, Empty, IconButton, Modal, PageHeader, Tabs, CardSkeleton, TableSkeleton } from '../components/ui'
import { ClientFilter, clientMatches, useClients } from '../components/Clients'
import { WaitingForPoCard } from '../components/WaitingForPo'
import { PoEndedCard } from '../components/PoEnded'
import { IssueMonthsModal } from '../components/IssueMonths'

const SHEET_TIP = 'Formatted Excel billing sheet: one tab per PO with PO No., item, name, short name, HR code, position, joining date, working days, monthly and period pay'

export default function Invoices() {
  const [tab, setTab] = useState('generate')
  const [viewing, setViewing] = useState(null)
  return (
    <div>
      <PageHeader title="Monthly Invoices" subtitle="Pro-rata = (monthly line item rate ÷ calendar days in month) × billable active days" />
      <div className="mb-4 print:hidden">
        <Tabs active={tab} onChange={(t) => { setTab(t); setViewing(null) }} tabs={[{ key: 'generate', label: 'Generate' }, { key: 'issued', label: 'Issued invoices' }]} />
      </div>
      {/* Generate stays mounted (just hidden) so the month and filters are still there when coming back from Issued invoices */}
      <div className={tab === 'generate' ? '' : 'hidden'}><Generator onView={(inv) => { setTab('issued'); setViewing(inv) }} /></div>
      {tab === 'issued' && <Issued viewing={viewing} setViewing={setViewing} />}
    </div>
  )
}

function Generator({ onView }) {
  const { date, version } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const [period, setPeriod] = useState('')
  // filters: several of each can be ticked; none = all
  const [projectIds, setProjectIds] = useState([])
  const [poNumbers, setPoNumbers] = useState([])
  const [spocs, setSpocs] = useState([])
  const clientsInfo = useClients()
  const [client, setClient] = useState('')   // a client id: the draft covers only its projects
  const [projects, setProjects] = useState([])
  const [pos, setPos] = useState([])
  const [preview, setPreview] = useState(null)
  const [loading, setLoading] = useState(false)
  const [issuing, setIssuing] = useState(false)
  const [months, setMonths] = useState(false)       // issuing several months at once
  const [askIssue, setAskIssue] = useState(false)   // amounts left out: confirm before issuing
  const [fileName, setFileName] = useState('')   // empty = the default name
  const [justIssued, setJustIssued] = useState([])   // issued from here this visit: each gets a "View invoice" button until dismissed
  const [reload, setReload] = useState(0)            // re-reads the draft and billing state after issuing

  useEffect(() => { if (date && !period) setPeriod(date.systemDate.slice(0, 7)) }, [date]) // eslint-disable-line
  useEffect(() => {
    Promise.all([api.get('/api/projects'), api.get('/api/purchase-orders')]).then(([p, o]) => { setProjects(p); setPos(o) }).catch(() => {})
  }, [version])

  const [year, month] = period ? period.split('-').map(Number) : [null, null]
  // a client with no project ticked means all of its projects; when it has none there is nothing to bill or wait for
  const clientProjectIds = client ? projects.filter((p) => clientMatches(client, p.clientId)).map((p) => p.id) : []
  const scopeIds = projectIds.length || !client ? projectIds : clientProjectIds
  const noProjects = !!client && !scopeIds.length
  const params = { year, month, projectIds: scopeIds, poNumbers, spocs }
  const filterKey = JSON.stringify([noProjects, scopeIds, poNumbers, spocs])

  useEffect(() => {
    if (!period) return undefined
    if (noProjects) { setPreview(null); setLoading(false); return undefined }
    let live = true   // a slower answer for earlier filters must not replace this one
    setLoading(true)
    api.get('/api/invoices/preview' + qs(params))
      .then((p) => { if (live) setPreview(p) })
      .catch((e) => { if (live) { setPreview(null); toast.error('Could not generate invoice', e.message) } })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [period, filterKey, version, reload]) // eslint-disable-line
  useEffect(() => { setFileName('') }, [period, filterKey])

  // POs with billable time this month that aren't (fully) invoiced yet: a banner whose Review button opens the list
  const [billing, setBilling] = useState(null)
  const [gapsOpen, setGapsOpen] = useState(false)
  const [issuesOpen, setIssuesOpen] = useState(false)   // the issues of the draft, in a pop-up
  useEffect(() => {
    if (!period) return
    let cancel = false
    api.get('/api/invoices/billing-state' + qs({ year, month })).then((s) => {
      if (!cancel) setBilling(s)
    }).catch(() => { if (!cancel) setBilling(false) })   // false = could not tell: the lists then show every PO
    return () => { cancel = true }
  }, [period, version, reload]) // eslint-disable-line react-hooks/exhaustive-deps
  // the banner and its list follow the filters above
  const low = (s) => String(s || '').trim().toLowerCase()
  const spocOf = (s) => low(pos.find((p) => low(p.poNumber) === low(s.poNumber))?.spocName) || low(projects.find((p) => p.id === s.projectId)?.spocName)
  const billingShown = billing && { ...billing, pos: noProjects ? [] : billing.pos.filter((s) => (!scopeIds.length || scopeIds.some((id) => String(id) === String(s.projectId)))
    && (!poNumbers.length || poNumbers.some((n) => low(n) === low(s.poNumber))) && (!spocs.length || spocs.some((n) => low(n) === spocOf(s)))) }
  if (billingShown) ['NOT_INVOICED', 'PARTLY'].forEach((k) => { billingShown[k === 'PARTLY' ? 'partly' : 'notInvoiced'] = billingShown.pos.filter((s) => s.state === k).length })
  const gaps = billingShown ? billingShown.notInvoiced + billingShown.partly : 0
  const pickPo = (po) => { setClient(''); setProjectIds([]); setSpocs([]); setPoNumbers([po]); setGapsOpen(false); toast.info('Draft ready', `${po} for ${monthName(month)} ${year}: check it, then press Issue.`) }
  const pickProject = (id, name) => { setClient(''); setProjectIds([id]); setPoNumbers([]); setSpocs([]); setGapsOpen(false); toast.info('Draft ready', `${name} for ${monthName(month)} ${year}: check it, then press Issue.`) }

  // The three lists narrow each other: each shows only what goes with the picks in the other two (e.g. a SPOC leaves
  // only their projects and POs). A PO answers to its own SPOC, else its project's. Picks stay listed so they can be unticked.
  // Only POs with something to bill in the chosen month are offered: a PO with no billable time that month (e.g. ended
  // before it, or nobody on it) is not listed, and neither is one already invoiced for the month (Issued invoices has it;
  // deleting its invoice brings it back). A project is listed only while it has such a PO. Picks stay so they can be unticked.
  const monthKnown = billing && billing.year === year && billing.month === month
  const toBill = monthKnown ? billing.pos.filter((s) => s.state === 'NOT_INVOICED') : []
  const toBillPos = new Set(toBill.map((s) => String(s.poNumber).toUpperCase()))
  // also projects with people still waiting for a PO: their expected amount can be looked at on its own
  const toBillProjects = new Set([...toBill.filter((s) => s.projectId != null).map((s) => s.projectId), ...((monthKnown && billing.waitingProjectIds) || [])].map(String))
  const { visibleProjects, visiblePos, spocOptions } = narrowFilters({
    pos: (monthKnown ? pos.filter((p) => toBillPos.has(String(p.poNumber).toUpperCase()) || poNumbers.includes(p.poNumber)) : billing === false ? pos : [])
      .filter((p) => clientMatches(client, clientsInfo.clientOf(p.projectId)) || poNumbers.includes(p.poNumber)),
    projects: (monthKnown ? projects.filter((p) => toBillProjects.has(String(p.id)) || projectIds.some((id) => String(id) === String(p.id))) : billing === false ? projects : [])
      .filter((p) => clientMatches(client, p.clientId) || projectIds.some((id) => String(id) === String(p.id))),
    projectIds, poNumbers, spocs })

  // for several months: every SPOC, whatever is left to invoice in the month on the page
  const allSpocs = narrowFilters({ pos: pos.filter((p) => clientMatches(client, clientsInfo.clientOf(p.projectId))), projects: projects.filter((p) => clientMatches(client, p.clientId)), projectIds: [], poNumbers: [], spocs: [] }).spocOptions

  const defaultName = defaultInvoiceName(preview, pos)
  const exportAs = (format) => downloadAs('/api/invoices/preview/export' + qs({ ...params, format }), format, fileName, defaultName).catch((e) => toast.error('Export failed', e.message))

  // the billing sheet of the people waiting for a PO, under the same filters
  const waitingSheet = () => {
    const rows = preview.waiting.filter((r) => r.activeDays > 0 && !r.poEnded), noPrice = rows.filter((r) => r.monthlyRate == null).length
    const names = [...new Set(rows.map((r) => r.projectName))]
    return downloadAs('/api/invoices/waiting/export' + qs(params), 'sheet', '', safeName(`Waiting for PO - ${names.length === 1 && names[0] ? `${names[0]} - ` : ''}${englishMonth(month)} ${year}`))
      .then(() => { if (noPrice) toast.warning('Some prices are missing', `${noPrice} ${noPrice === 1 ? 'person has' : 'people have'} no temporary price, so their pay is empty in the sheet.`) })
      .catch((e) => toast.error('Export failed', e.message))
  }

  const issue = async () => {
    setIssuing(true)
    try {
      const inv = await api.post('/api/invoices', { year, month, projectIds: scopeIds.map(Number), poNumbers, spocs })
      toast.success('Invoice issued', `${inv.summary.invoiceNumber} · ${money(inv.summary.totalAmount, inv.summary.currency)}`)
      // stay here with the same month and filters (the draft refreshes: what was just invoiced drops out)
      setJustIssued((x) => [inv, ...x.filter((i) => i.summary.id !== inv.summary.id)])
      setReload((n) => n + 1)
    } catch (e) { toast.error('Could not issue invoice', e.message) } finally { setIssuing(false) }
  }

  return (
    <>
      {justIssued.length > 0 && (
        <div className="mb-4 space-y-2 print:hidden" role="status">
          {justIssued.map((inv) => (
            <div key={inv.summary.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm dark:border-emerald-500/30 dark:bg-emerald-500/10">
              <Stamp className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
              <span className="min-w-0 flex-1 text-emerald-900 dark:text-emerald-100">
                <span className="font-semibold">{inv.summary.invoiceNumber}</span> issued · {money(inv.summary.totalAmount, inv.summary.currency)}
                <span className="text-emerald-700/80 dark:text-emerald-200/70"> · it's under Issued invoices; you can keep issuing here</span>
              </span>
              <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => onView(inv)}><Eye className="h-3.5 w-3.5" />View invoice</button>
              <IconButton icon={X} label="Dismiss" onClick={() => setJustIssued((x) => x.filter((i) => i.summary.id !== inv.summary.id))} />
            </div>
          ))}
        </div>
      )}
      <div className={`card mb-6 grid grid-cols-1 gap-3 p-4 print:hidden sm:grid-cols-2 ${clientsInfo.list.length > 1 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
        <div>
          <label className="label">Billing month</label>
          <input type="month" className="input" value={period} onChange={(e) => setPeriod(e.target.value)} />
        </div>
        {clientsInfo.list.length > 1 && (
          <div>
            <label className="label">Client</label>
            <ClientFilter value={client} onChange={(v) => { setClient(v); setProjectIds([]); setPoNumbers([]) }} clients={clientsInfo.list} />
          </div>
        )}
        <div>
          <label className="label">Projects</label>
          <MultiSelect icon={FolderKanban} ariaLabel="Projects" allLabel="All projects" noun="projects" value={projectIds} onChange={setProjectIds}
            options={visibleProjects.map((p) => ({ value: p.id, label: p.name }))} />
        </div>
        <div>
          <label className="label">PO numbers</label>
          <MultiSelect icon={ClipboardList} ariaLabel="PO numbers" allLabel="All POs" noun="POs" value={poNumbers} onChange={setPoNumbers}
            options={visiblePos.map((p) => ({ value: p.poNumber, label: p.poNumber, hint: projectIds.length === 1 ? undefined : p.projectName }))} />
        </div>
        <div>
          <label className="label">SPOC</label>
          <MultiSelect icon={UserRound} ariaLabel="SPOC" allLabel="All SPOCs" noun="SPOCs" value={spocs} onChange={setSpocs} options={spocOptions} />
        </div>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-4">
          <FileNameField value={fileName} onChange={setFileName} fallback={defaultName} />
          <button className="btn-secondary" disabled={!preview?.lines.length} onClick={() => exportAs('csv')}><FileDown className="h-4 w-4" />CSV</button>
          <button className="btn-secondary" disabled={!preview?.lines.length} onClick={() => exportAs('xlsx')}><FileSpreadsheet className="h-4 w-4" />Excel</button>
          <button className="btn-secondary" disabled={!preview?.lines.length} onClick={() => exportAs('sheet')} title={SHEET_TIP}><Sheet className="h-4 w-4" />Billing sheet</button>
          <button className="btn-secondary" disabled={!preview?.lines.length} onClick={() => exportAs('pdf')} title="Download a print-ready PDF (A4 landscape)"><Printer className="h-4 w-4" />PDF</button>
          {can.invoices && <button className="btn-secondary" disabled={!period || noProjects} onClick={() => setMonths(true)} title="One invoice per month, for the projects or SPOCs you pick"><CalendarRange className="h-4 w-4" />Several months</button>}
          {can.invoices && <button className="btn-primary" disabled={!preview?.lines.length || issuing} onClick={() => (preview?.actions?.length || preview?.issues?.length ? setAskIssue(true) : issue())} title="Save this invoice with a number"><Stamp className="h-4 w-4" />Issue</button>}
        </div>
      </div>
      {gaps > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 print:hidden dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="flex-1"><b>{gaps} PO{gaps === 1 ? '' : 's'}</b> with billable time in {monthName(month)} {year} {gaps === 1 ? 'is' : 'are'} not fully invoiced yet.</span>
          <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setGapsOpen(true)}>Review</button>
        </div>
      )}
      {preview?.issues?.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 print:hidden dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="flex-1"><b>{preview.issues.length} issue{preview.issues.length === 1 ? '' : 's'}</b> to review: {preview.issues.length === 1 ? 'a PO line' : 'PO lines'} on this draft {preview.issues.length === 1 ? 'is' : 'are'} over {preview.issues.length === 1 ? 'its' : 'their'} limit ({[...new Set(preview.issues.map((i) => i.poNumber))].join(', ')}). Fix {preview.issues.length === 1 ? 'it' : 'them'} before issuing.</span>
          <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setIssuesOpen(true)}>Review</button>
        </div>
      )}
      {issuesOpen && preview && (
        <Modal open onClose={() => setIssuesOpen(false)} width="max-w-2xl" title={`Issues to review · ${monthName(month)} ${year}`}
          footer={<button className="btn-secondary" onClick={() => setIssuesOpen(false)}>Close</button>}>
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">These PO lines go over their budget by the end of this month (counted as if the whole month had passed, so a start or reward later in the month already counts) or bill more this month than unit price × headcount. Their rows are marked in the draft. Fix the PO line (raise it, amend the PO or move people), or issue anyway.</p>
          <IssueList issues={preview.issues} />
        </Modal>
      )}
      {preview?.actions?.length > 0 && <ActionsNeeded actions={preview.actions} />}
      <ConfirmDialog open={askIssue} onClose={() => setAskIssue(false)} busy={issuing} title="Issue with lines over their limit?" confirmLabel="Issue anyway"
        onConfirm={async () => { await issue(); setAskIssue(false) }}>
        {preview?.issues?.length > 0 && <>
          <p><b>{preview.issues.length} PO line{preview.issues.length === 1 ? '' : 's'}</b> on this draft {preview.issues.length === 1 ? 'is' : 'are'} over {preview.issues.length === 1 ? 'its' : 'their'} limit:</p>
          <IssueList issues={preview.issues} compact />
        </>}
        {preview?.actions?.length > 0 && <p>{preview.actions.length} amount{preview.actions.length === 1 ? '' : 's'} above a PO line item's price ({money(missingTotal(preview.actions), preview.currency)}) {preview.actions.length === 1 ? 'is' : 'are'} <b>not on this invoice</b>.</p>}
        <p className="text-xs">Fix them first, or issue the invoice as it is. Issuing anyway is noted in the activity log.</p>
      </ConfirmDialog>
      {gapsOpen && billing && <UninvoicedModal state={billingShown} canIssue={can.invoices} onPickPo={pickPo} onPickProject={pickProject} onClose={() => setGapsOpen(false)} />}
      {months && <IssueMonthsModal start={period} projects={projects.filter((p) => clientMatches(client, p.clientId))} spocOptions={allSpocs} scope={client ? clientProjectIds : []}
        initial={{ projectIds, poNumbers, spocs }} onClose={() => { setMonths(false); setReload((n) => n + 1) }}
        onIssued={(inv) => setJustIssued((x) => [inv, ...x.filter((i) => i.summary.id !== inv.summary.id)])} />}
      {preview && <PoEndedCard preview={preview} onSaved={() => setReload((n) => n + 1)} />}
      {preview && <WaitingForPoCard preview={preview} onSheet={waitingSheet} />}
      {noProjects && <div className="card"><Empty icon={FileText} title={`${clientsInfo.byId.get(client)?.name || 'This client'} has no projects yet`}>There is nothing to invoice, and nobody waiting for a PO.</Empty></div>}
      {loading && !preview ? <CardSkeleton lines={10} /> : preview && <InvoiceDocument p={preview} title="Invoice (draft)" issues={preview.issues} />}
    </>
  )
}

/** The issues as one list: PO and line, then what is wrong. */
function IssueList({ issues, compact }) {
  return (
    <ul className={`divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700 ${compact ? 'max-h-64 overflow-y-auto' : ''}`}>
      {issues.map((i, n) => (
        <li key={n} className="flex gap-2.5 px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
          <div className="min-w-0">
            <p className="font-semibold">{i.poNumber}{i.lineNumber ? ` · Line ${i.lineNumber}` : ''}</p>
            <p className="text-xs text-slate-600 dark:text-slate-400">{i.message}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

/**
 * Projects, POs and SPOCs that go with the other two filters (each empty = any), sorted by name. What is picked stays in
 * its own list even when it no longer matches, so it can be unticked.
 */
function narrowFilters({ pos, projects, projectIds, poNumbers, spocs }) {
  const low = (s) => (s || '').trim().toLowerCase()
  const projectById = new Map(projects.map((p) => [String(p.id), p]))
  const spocOf = (po) => (po.spocName || '').trim() || (projectById.get(String(po.projectId))?.spocName || '').trim()
  const inProjects = (po) => !projectIds.length || projectIds.some((id) => String(id) === String(po.projectId))
  const inPos = (po) => !poNumbers.length || poNumbers.includes(po.poNumber)
  const inSpocs = (po) => !spocs.length || spocs.some((s) => low(s) === low(spocOf(po)))
  const byName = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true })

  const posShown = pos.filter((p) => poNumbers.includes(p.poNumber) || (inProjects(p) && inSpocs(p)))
    .sort((a, b) => byName(a.poNumber, b.poNumber))
  const narrowsProjects = poNumbers.length || spocs.length
  const projectsShown = projects.filter((pr) => !narrowsProjects || projectIds.some((id) => String(id) === String(pr.id))
    || pos.some((p) => String(p.projectId) === String(pr.id) && inPos(p) && inSpocs(p))
    // a project with no PO yet still goes with its own SPOC
    || (!poNumbers.length && !pos.some((p) => String(p.projectId) === String(pr.id)) && spocs.some((s) => low(s) === low(pr.spocName))))
    .sort((a, b) => byName(a.name, b.name))
  const names = new Map()
  pos.filter((p) => inProjects(p) && inPos(p)).forEach((p) => { const s = spocOf(p); if (s) names.set(low(s), s) })
  if (!poNumbers.length) projects.filter((pr) => !projectIds.length || projectIds.some((id) => String(id) === String(pr.id)))
    .forEach((pr) => { const s = (pr.spocName || '').trim(); if (s && !names.has(low(s))) names.set(low(s), s) })
  spocs.forEach((s) => { if (!names.has(low(s))) names.set(low(s), s) })
  const spocOptions = [...names.values()].sort(byName).map((s) => ({ value: s, label: s }))
  return { visibleProjects: projectsShown, visiblePos: posShown, spocOptions }
}

/** Total left out of the invoice. */
const missingTotal = (actions) => (actions || []).reduce((s, a) => s + Number(a.missingAmount), 0)

/**
 * People billed above their PO line item's price with no split for the rest: the line bills only its own price, so the
 * rest is not on the invoice until it is split onto another PO line from their profile.
 */
function ActionsNeeded({ actions }) {
  return (
    <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 print:hidden dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
      <p className="flex items-center gap-2 font-semibold"><AlertTriangle className="h-4 w-4 shrink-0" />Action needed: {money(missingTotal(actions), actions[0].currency)} is not on this invoice</p>
      <p className="mt-1 text-xs">A PO line item never bills more than its own unit price. These people have a special unit price above it and no cost split
        {' '}for the rest, so that part is left out. Split it onto another PO line from their profile, then generate the invoice again.</p>
      <ul className="mt-2 space-y-1">
        {actions.map((a, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg bg-white/70 px-2.5 py-1.5 dark:bg-slate-900/40">
            <Link to={`/employees/${a.employeePk}`} className="font-semibold text-indigo-700 hover:underline dark:text-indigo-300">{a.employeeName}</Link>
            <span className="font-mono text-xs">{a.employeeId}</span>
            <span className="text-xs">{a.poNumber} line {a.lineNumber} · special {plainAmount(a.unitPrice)} vs line {plainAmount(a.linePrice)} · {fmtDate(a.periodFrom)} → {fmtDate(a.periodTo)}</span>
            <b className="ml-auto tabular-nums">{money(a.missingAmount, a.currency)} not billed</b>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** POs of the billing month that still need invoicing, by project: invoice one PO, or the whole project. */
function UninvoicedModal({ state, canIssue, onPickPo, onPickProject, onClose }) {
  const [showDone, setShowDone] = useState(false)
  const groups = new Map()
  state.pos.forEach((p) => {
    const k = p.projectId ?? 0
    if (!groups.has(k)) groups.set(k, { id: p.projectId, name: p.projectName || 'No project', pos: [] })
    groups.get(k).pos.push(p)
  })
  const projects = [...groups.values()].filter((g) => showDone || g.pos.some((p) => p.state !== 'INVOICED'))
  const label = { NOT_INVOICED: 'Not invoiced', PARTLY: 'Partly invoiced', INVOICED: 'Invoiced' }
  const tone = { NOT_INVOICED: 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300', PARTLY: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200', INVOICED: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' }
  const total = state.notInvoiced + state.partly
  return (
    <Modal open onClose={onClose} width="max-w-3xl" title={`Not invoiced yet · ${monthName(state.month)} ${state.year}`}
      footer={<><label className="mr-auto flex items-center gap-2 text-xs text-slate-500"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />Also show invoiced POs</label>
        <button className="btn-secondary" onClick={onClose}>Close</button></>}>
      <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
        {total === 0 ? 'Every PO with billable time this month is invoiced.' : <><b>{state.notInvoiced}</b> PO{state.notInvoiced === 1 ? '' : 's'} not invoiced{state.partly ? <> and <b>{state.partly}</b> partly invoiced</> : ''} for this month. Pick one to open its draft invoice, check it, then press <b>Issue</b>.</>}
      </p>
      <div className="space-y-4">
        {projects.map((g) => {
          const open = g.pos.filter((p) => p.state !== 'INVOICED')
          const done = g.pos.filter((p) => p.state !== 'NOT_INVOICED')
          const currency = open[0]?.currency || g.pos[0]?.currency
          const pending = open.reduce((s, p) => s + Number(p.billable) - Number(p.invoiced), 0)
          return (
            <section key={g.id ?? 'none'} className="rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{g.name}</p>
                  <p className="text-xs text-slate-500">{open.length} PO{open.length === 1 ? '' : 's'} to invoice · about {money(pending, currency)} still to bill</p>
                </div>
                {canIssue && g.id && open.length > 0 && (
                  <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => onPickProject(g.id, g.name)}
                    title={done.length ? 'One invoice for the POs of this project not invoiced yet this month' : 'One invoice for every PO of this project'}>
                    Invoice whole project
                  </button>
                )}
              </div>
              {done.length > 0 && open.length > 0 && (
                <p className="bg-amber-50/60 px-4 py-1.5 text-xs text-amber-800 dark:bg-amber-500/5 dark:text-amber-200">
                  {done.length} PO{done.length === 1 ? ' is' : 's are'} already (partly) invoiced this month: the project's invoice now covers only the POs not invoiced yet.
                </p>
              )}
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {g.pos.filter((p) => showDone || p.state !== 'INVOICED').map((p) => (
                  <li key={p.poNumber} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
                    <span className="min-w-[8rem] font-semibold">{p.poNumber}</span>
                    <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${tone[p.state]}`}>{label[p.state]}</span>
                    {p.poStatus && p.poStatus !== 'ACTIVE' && <span className="text-xs text-slate-500">PO {p.poStatus.toLowerCase()}</span>}
                    {p.issues > 0 && <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" title="Open its draft to see what to check before issuing"><AlertTriangle className="h-3 w-3" />{p.issues} to check</span>}
                    <span className="flex-1 text-xs text-slate-500">{p.people} {p.people === 1 ? 'person' : 'people'} · billable {money(p.billable, p.currency)}{p.state === 'PARTLY' && <> · invoiced {money(p.invoiced, p.currency)}</>}</span>
                    {canIssue && p.state === 'NOT_INVOICED' && (
                      <button className="btn-primary px-2.5 py-1.5 text-xs" onClick={() => onPickPo(p.poNumber)}
                        title="Open the draft invoice for this PO">
                        Invoice this PO
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </Modal>
  )
}

function Issued({ viewing, setViewing }) {
  const toast = useToast()
  const { can } = useAuth()
  const { version, date } = useSystem()
  const [monthView, setMonthView] = useState('')     // '' = all months, else YYYY-MM
  const [sort, setSort] = useState('issuedDesc')
  const [selected, setSelected] = useState([])       // invoice ids ticked for a bulk action
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [rows, setRows] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)
  const [issuedName, setIssuedName] = useState('')   // empty = the default name
  const [pos, setPos] = useState([])
  const [projects, setProjects] = useState([])
  const [projectIds, setProjectIds] = useState([])   // filters: none ticked = all
  const [spocs, setSpocs] = useState([])
  useEffect(() => {
    api.get('/api/purchase-orders').then(setPos).catch(() => {})
    api.get('/api/projects').then(setProjects).catch(() => {})
  }, [version])
  useEffect(() => { setIssuedName('') }, [viewing])
  const load = () => api.get('/api/invoices').then(setRows).catch(() => setRows([]))
  useEffect(() => { load() }, [version, viewing]) // eslint-disable-line
  useEffect(() => { setSelected((s) => s.filter((id) => (rows || []).some((r) => r.id === id))) }, [rows])

  const remove = async () => {
    setBusy(true)
    try {
      await api.del(`/api/invoices/${deleting.id}`)
      toast.success('Invoice deleted', deleting.invoiceNumber)
      setDeleting(null)
      setViewing(null)
      load()
    } catch (e) { toast.error('Could not delete invoice', errorText(e)) } finally { setBusy(false) }
  }
  const confirmDialog = (
    <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} busy={busy}
      title="Delete issued invoice?" confirmLabel="Delete invoice" requireText={deleting?.invoiceNumber}>
      <p>Delete <b>{deleting?.invoiceNumber}</b> ({deleting && money(deleting.totalAmount, deleting.currency)})? Do this only for an invoice issued by mistake that was never sent.</p>
      <p className="text-xs">Its number is not reused. The deletion is recorded in the activity log.</p>
    </ConfirmDialog>
  )

  if (viewing) {
    const s = viewing.summary
    const issuedDefault = defaultInvoiceName(viewing.content, pos)
    const exportAs = (format) => downloadAs(`/api/invoices/${s.id}/export?format=${format}`, format, issuedName, issuedDefault).catch((e) => toast.error('Export failed', e.message))
    return (
      <>
        <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
          <button className="btn-ghost" onClick={() => setViewing(null)}><ArrowLeft className="h-4 w-4" />All invoices</button>
          <div className="ml-auto flex flex-wrap items-end gap-2">
            <div className="w-64"><FileNameField value={issuedName} onChange={setIssuedName} fallback={issuedDefault} /></div>
            <button className="btn-secondary" onClick={() => exportAs('csv')}><FileDown className="h-4 w-4" />CSV</button>
            <button className="btn-secondary" onClick={() => exportAs('xlsx')}><FileSpreadsheet className="h-4 w-4" />Excel</button>
            <button className="btn-secondary" onClick={() => exportAs('sheet')} title={SHEET_TIP}><Sheet className="h-4 w-4" />Billing sheet</button>
            <button className="btn-secondary" onClick={() => exportAs('pdf')}><Printer className="h-4 w-4" />PDF</button>
            {can.del.invoices && <button className="btn-ghost text-rose-600 dark:text-rose-400" onClick={() => setDeleting(s)}><Trash2 className="h-4 w-4" />Delete</button>}
          </div>
        </div>
        <InvoiceDocument p={viewing.content} title={`Invoice ${s.invoiceNumber}`} issuedAt={s.issuedAt} />
        {confirmDialog}
      </>
    )
  }

  // ---- month view, sort, selection
  const thisMonth = date?.systemDate?.slice(0, 7) || ''
  const ym = (r) => `${r.year}-${String(r.month).padStart(2, '0')}`
  const monthsIn = [...new Set((rows || []).map(ym))].sort().reverse()
  // project and SPOC: an invoice goes with those of its POs (a PO answers to its own SPOC, else its project's)
  const low = (s) => String(s || '').trim().toLowerCase()
  const poByNumber = new Map(pos.map((p) => [low(p.poNumber), p])), projectById = new Map(projects.map((p) => [String(p.id), p]))
  const partsOf = (r) => (r.pos || []).map((x) => {
    const po = poByNumber.get(low(x.poNumber))
    // issued for one project: all of it is that project's
    const projectId = r.projectId ?? po?.projectId
    return { amount: Number(x.amount), poNumber: x.poNumber, projectId, spocName: String(po?.spocName || '').trim() || String(projectById.get(String(projectId))?.spocName || '').trim() }
  })
  const inFilter = (x) => (!projectIds.length || projectIds.some((id) => String(id) === String(x.projectId))) && (!spocs.length || spocs.some((s) => low(s) === low(x.spocName)))
  const filtering = projectIds.length > 0 || spocs.length > 0
  // what of an invoice belongs to the picks: all of it, or a part when it also bills other projects or SPOCs
  const share = (r) => (filtering ? partsOf(r).filter(inFilter).reduce((s, x) => s + x.amount, 0) : Number(r.totalAmount))
  const isPart = (r) => filtering && partsOf(r).some((x) => !inFilter(x))
  // only projects and SPOCs that were invoiced, each list narrowed by the other
  const invoicedParts = (rows || []).flatMap(partsOf)
  const { visibleProjects, spocOptions } = narrowFilters({ pos: invoicedParts, projectIds, poNumbers: [], spocs,
    projects: projects.filter((p) => invoicedParts.some((x) => String(x.projectId) === String(p.id))) })
  const shown = (rows || []).filter((r) => (!monthView || ym(r) === monthView) && (!filtering || partsOf(r).some(inFilter)))
  const sums = shown.reduce((m, r) => ({ ...m, [r.currency]: (m[r.currency] || 0) + share(r) }), {})
  const sorted = [...shown].sort(INVOICE_SORTS[sort].cmp)
  const picked = sorted.filter((r) => selected.includes(r.id))
  const allPicked = sorted.length > 0 && picked.length === sorted.length
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const toggleAll = () => setSelected(allPicked ? [] : sorted.map((r) => r.id))
  const bulkDownload = (format) => {
    setBusy(true)
    api.download(`/api/invoices/bulk-export?ids=${picked.map((r) => r.id).join(',')}&format=${format}`)
      .then(() => toast.success('Download ready', `${picked.length} invoice${picked.length === 1 ? '' : 's'}`))
      .catch((e) => toast.error('Download failed', errorText(e))).finally(() => setBusy(false))
  }
  const bulkRemove = async () => {
    setBusy(true)
    try {
      const res = await api.del(`/api/invoices?ids=${picked.map((r) => r.id).join(',')}`)
      const ok = (res || []).filter((x) => x.deleted).length
      const failed = (res || []).filter((x) => !x.deleted)
      if (ok) toast.success(`${ok} invoice${ok === 1 ? '' : 's'} deleted`)
      if (failed.length) toast.error(`${failed.length} could not be deleted`, failed[0].message)
      setBulkDeleting(false)
      setSelected([])
      load()
    } catch (e) { toast.error('Could not delete invoices', errorText(e)) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-3">
    <div className="card flex flex-wrap items-end gap-3 p-4">
      <div>
        <label className="label">Billing month</label>
        <div className="flex flex-wrap gap-1.5">
          <button className={chip(!monthView)} onClick={() => { setMonthView(''); setSelected([]) }}>All months</button>
          {thisMonth && <button className={chip(monthView === thisMonth)} onClick={() => { setMonthView(thisMonth); setSelected([]) }}>This month</button>}
          <select className="input h-9 w-auto py-1 text-sm" value={monthView && monthView !== thisMonth ? monthView : ''} aria-label="Pick a billing month"
            onChange={(e) => { setMonthView(e.target.value); setSelected([]) }}>
            <option value="">Pick a month…</option>
            {monthsIn.filter((m) => m !== thisMonth).map((m) => <option key={m} value={m}>{monthName(Number(m.slice(5)))} {m.slice(0, 4)}</option>)}
          </select>
        </div>
      </div>
      <div className="w-full sm:w-56">
        <label className="label">Projects</label>
        <MultiSelect icon={FolderKanban} ariaLabel="Projects of issued invoices" allLabel="All projects" noun="projects" value={projectIds} onChange={(v) => { setProjectIds(v); setSelected([]) }}
          options={visibleProjects.map((p) => ({ value: p.id, label: p.name }))} />
      </div>
      <div className="w-full sm:w-56">
        <label className="label">SPOC</label>
        <MultiSelect icon={UserRound} ariaLabel="SPOC of issued invoices" allLabel="All SPOCs" noun="SPOCs" value={spocs} onChange={(v) => { setSpocs(v); setSelected([]) }} options={spocOptions} />
      </div>
      <div className="ml-auto">
        <label className="label">Sort by</label>
        <select className="input h-9 w-auto py-1 text-sm" value={sort} onChange={(e) => setSort(e.target.value)}>
          {Object.entries(INVOICE_SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </div>
      {filtering && shown.length > 0 && <p className="w-full text-sm text-slate-600 dark:text-slate-400" role="status">
        {shown.length} invoice{shown.length === 1 ? '' : 's'} · <b className="tabular-nums">{Object.entries(sums).map(([c, v]) => money(v, c)).join(' + ')}</b> for {projectIds.length ? 'the projects' : ''}{projectIds.length && spocs.length ? ' and ' : ''}{spocs.length ? 'the SPOCs' : ''} picked
      </p>}
    </div>
    {picked.length > 0 && (
      <div className="card sticky top-2 z-10 flex flex-wrap items-center gap-2 border-indigo-200 bg-indigo-50/80 p-3 text-sm backdrop-blur dark:border-indigo-500/30 dark:bg-indigo-500/10">
        <b>{picked.length} selected</b>
        <span className="text-slate-500">· download as</span>
        <button disabled={busy} className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => bulkDownload('sheet')} title={SHEET_TIP}><Sheet className="h-3.5 w-3.5" />Billing sheets</button>
        <button disabled={busy} className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => bulkDownload('xlsx')}><FileSpreadsheet className="h-3.5 w-3.5" />Excel</button>
        <button disabled={busy} className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => bulkDownload('pdf')}><Printer className="h-3.5 w-3.5" />PDF</button>
        <button disabled={busy} className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => bulkDownload('csv')}><FileDown className="h-3.5 w-3.5" />CSV</button>
        <span className="text-xs text-slate-500">(one zip)</span>
        <div className="ml-auto flex gap-2">
          {can.del.invoices && <button disabled={busy} className="btn-ghost px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-400" onClick={() => setBulkDeleting(true)}><Trash2 className="h-3.5 w-3.5" />Delete</button>}
          <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setSelected([])}>Clear</button>
        </div>
      </div>
    )}
    <ConfirmDialog open={bulkDeleting} onClose={() => setBulkDeleting(false)} onConfirm={bulkRemove} busy={busy}
      title={`Delete ${picked.length} issued invoice${picked.length === 1 ? '' : 's'}?`} confirmLabel="Delete invoices" requireText="DELETE">
      <p>Delete these invoices? Do this only for invoices issued by mistake that were never sent.</p>
      <ul className="max-h-40 overflow-y-auto text-xs">{picked.map((r) => <li key={r.id} className="font-mono">{r.invoiceNumber} · {money(r.totalAmount, r.currency)}</li>)}</ul>
      <p className="text-xs">Their numbers are not reused. Each deletion is recorded in the activity log.</p>
    </ConfirmDialog>
    <div className="card overflow-hidden">
      {confirmDialog}
      <div className="overflow-x-auto">
      <table className="w-full min-w-[36rem] table-fixed divide-y divide-slate-200 sm:min-w-0 dark:divide-slate-800">
        <colgroup><col className="w-10" /><col className="w-[30%]" /><col className="w-[28%]" /><col className="w-[20%]" /><col className="w-[22%]" /></colgroup>
        <thead><tr>
          <th className="th"><input type="checkbox" checked={allPicked} onChange={toggleAll} aria-label="Select all invoices shown" disabled={!sorted.length} /></th>
          <th className="th whitespace-normal">Invoice</th><th className="th whitespace-normal">Scope</th>
          <th className="th whitespace-normal text-right">Total</th><th className="th" />
        </tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {sorted.map((r) => (
            <tr key={r.id} className={`align-top hover:bg-slate-50 dark:hover:bg-slate-800/40 ${selected.includes(r.id) ? 'bg-indigo-50/60 dark:bg-indigo-500/10' : ''}`}>
              <td className="px-4 py-3"><input type="checkbox" checked={selected.includes(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.invoiceNumber}`} /></td>
              <td className="px-4 py-3 text-sm">
                <p className="break-all font-mono text-xs font-semibold">{r.invoiceNumber}</p>
                <p>{monthName(r.month)} {r.year}{ym(r) === thisMonth && <span className="ml-1.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">This month</span>}</p>
                <p className="text-xs text-slate-500">issued {fmtDateTime(r.issuedAt)}</p>
              </td>
              <td className="px-4 py-3 text-sm">
                <p className="break-words">{[r.projectName, r.poNumber].filter(Boolean).join(' · ') || 'All projects'}</p>
                <p className="text-xs text-slate-500">{r.lineCount} line{r.lineCount === 1 ? '' : 's'}</p>
              </td>
              <td className="px-4 py-3 text-right text-sm font-semibold tabular-nums">{money(r.totalAmount, r.currency)}
                {isPart(r) && <p className="text-xs font-normal text-slate-500">{money(share(r), r.currency)} for this filter</p>}</td>
              <td className="px-4 py-3 text-right">
                <div className="flex flex-wrap items-center justify-end gap-1">
                  <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => api.get(`/api/invoices/${r.id}`).then(setViewing)}><Eye className="h-3.5 w-3.5" />View</button>
                  {can.del.invoices && <IconButton icon={Trash2} label="Delete invoice" danger onClick={() => setDeleting(r)} />}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {!rows && <TableSkeleton rows={6} cols={6} />}
      {rows && rows.length === 0 && <Empty icon={FileText} title="No invoices issued yet">Generate a month and click “Issue” to store an immutable invoice.</Empty>}
      {rows && rows.length > 0 && sorted.length === 0 && <Empty icon={FileText} title={filtering ? 'No invoices match' : 'No invoices for this month'}>{filtering ? 'Nothing was issued for these projects and SPOCs in the months shown.' : 'Pick another month or show all months.'}</Empty>}
    </div>
    </div>
  )
}

/** Sort choices for issued invoices. */
const INVOICE_SORTS = {
  issuedDesc: { label: 'Issued: newest first', cmp: (a, b) => String(b.issuedAt).localeCompare(String(a.issuedAt)) },
  issuedAsc: { label: 'Issued: oldest first', cmp: (a, b) => String(a.issuedAt).localeCompare(String(b.issuedAt)) },
  monthDesc: { label: 'Billing month: newest first', cmp: (a, b) => (b.year - a.year) || (b.month - a.month) || String(b.issuedAt).localeCompare(String(a.issuedAt)) },
  monthAsc: { label: 'Billing month: oldest first', cmp: (a, b) => (a.year - b.year) || (a.month - b.month) || String(a.issuedAt).localeCompare(String(b.issuedAt)) },
  totalDesc: { label: 'Total: highest first', cmp: (a, b) => Number(b.totalAmount) - Number(a.totalAmount) },
  totalAsc: { label: 'Total: lowest first', cmp: (a, b) => Number(a.totalAmount) - Number(b.totalAmount) },
  number: { label: 'Invoice number', cmp: (a, b) => String(a.invoiceNumber).localeCompare(String(b.invoiceNumber), undefined, { numeric: true }) },
}

/** Printable invoice document (the browser's "Save as PDF" produces the PDF). */
/** What the invoice covers: the one project / PO chosen, else the projects and POs its lines are on. */
function scopeLabel(p) {
  const few = (xs) => (xs.length <= 3 ? xs.join(', ') : `${xs.slice(0, 2).join(', ')} +${xs.length - 2} more`)
  const projects = p.projectName ? [p.projectName] : [...new Set(p.lines.map((l) => l.projectName).filter(Boolean))].sort()
  const pos = p.poNumber ? [p.poNumber] : [...new Set(p.lines.map((l) => l.poNumber).filter(Boolean))].sort()
  if (!projects.length && !pos.length) return 'All projects'
  return [few(projects), pos.length && few(pos)].filter(Boolean).join(' · ')
}

function InvoiceDocument({ p, title, issuedAt, issues = [] }) {
  // rows of a PO or line with something to check (draft only): a red or amber edge and a CHECK tag
  const flagOf = (l) => {
    const hits = issues.filter((i) => i.poNumber === l.poNumber && (!i.lineNumber || i.lineNumber === l.lineNumber))
    if (!hits.length) return null
    return { high: hits.some((i) => i.severity === 'HIGH'), text: hits.map((i) => i.message).join('\n') }
  }
  const poFlag = (po) => issues.some((i) => i.poNumber === po)
  const { settings } = useSettings()
  // one currency: show it once in the headers and plain numbers in the cells
  const oneCur = p.currency && p.currency !== 'MIXED'
  const amt = (v, c) => (oneCur && c === p.currency ? plainAmount(v) : money(v, c))
  return (
    <div className="card p-4 sm:p-6 print:border-0 print:p-0">
      {/* Company letterhead (Settings → Company) */}
      <div className="mb-5 flex items-start gap-3 border-b-4 border-indigo-500 pb-4">
        {settings?.logoDataUrl && <img src={settings.logoDataUrl} alt="" className="h-12 w-12 object-contain" />}
        <div className="min-w-0">
          <p className="text-lg font-bold text-indigo-950 dark:text-white print:text-indigo-950">{settings?.companyName}</p>
          {settings?.companyAddress && <p className="whitespace-pre-line text-xs text-slate-500">{settings.companyAddress}</p>}
        </div>
      </div>
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">{title}</p>
          <h2 className="mt-1 text-2xl font-bold">{monthName(p.month)} {p.year}</h2>
          <p className="text-sm text-slate-500">Billing period {fmtDate(p.periodStart)} – {fmtDate(p.periodEnd)} · {p.totalDays} calendar days</p>
          {issuedAt && <p className="text-sm text-slate-500">Issued {fmtDateTime(issuedAt)}</p>}
        </div>
        <div className="text-left sm:text-right">
          <p className="text-sm text-slate-500">{scopeLabel(p)}</p>
          <p className="text-xs uppercase tracking-wide text-slate-500">Amount due</p>
          <p className="break-words text-2xl font-bold tabular-nums sm:text-3xl">{money(p.total, p.currency)}</p>
        </div>
      </div>

      {p.lines.length === 0 ? (
        <Empty icon={FileText} title="Nothing billable">No employees were active on the selected POs during this month.</Empty>
      ) : (
        <>
          {/* 4 fixed-width columns that wrap: no sideways scrolling. Amounts are in the invoice currency (in the headers).
              Phones: each line is a small two-column block (the table comes back for print). */}
          <div className="mt-5">
            {oneCur && <p className="mb-1 text-right text-xs text-slate-500 sm:hidden print:hidden">Amounts in {p.currency}</p>}
            <table className="block w-full divide-y divide-slate-200 text-sm sm:table sm:table-fixed print:table print:table-fixed dark:divide-slate-800">
              <colgroup className="hidden sm:table-column-group print:table-column-group"><col className="w-[32%]" /><col className="w-[28%]" /><col className="w-[19%]" /><col className="w-[21%]" /></colgroup>
              <thead className="hidden sm:table-header-group print:table-header-group"><tr>
                <th className="th whitespace-normal">Employee</th>
                <th className="th whitespace-normal">PO / line item</th>
                <th className="th whitespace-normal">Billing period / days</th>
                <th className="th whitespace-normal text-right">Amount / rate{oneCur && <span className="font-normal normal-case"> ({p.currency})</span>}</th>
              </tr></thead>
              <tbody className="block divide-y divide-slate-100 sm:table-row-group print:table-row-group dark:divide-slate-800">
                {p.lines.map((l, i) => { const flag = flagOf(l); return (
                  <tr key={i} className={`grid grid-cols-2 gap-x-3 gap-y-2 px-2 py-3 align-top sm:table-row sm:p-0 print:table-row ${flag ? (flag.high ? 'shadow-[inset_4px_0_0_0_#e11d48] ' : 'shadow-[inset_4px_0_0_0_#d97706] ') : ''}${l.kind === 'REWARD' ? 'bg-emerald-50/60 dark:bg-emerald-500/5' : l.adjustment === 'ONE_OFF' ? 'bg-orange-50 dark:bg-orange-500/10' : l.adjustment === 'ONGOING' ? 'bg-violet-50 dark:bg-violet-500/10' : l.proRated ? 'bg-amber-50/40 dark:bg-amber-500/5' : ''}`}>
                    <td className="block min-w-0 sm:table-cell sm:px-3 sm:py-2.5 print:table-cell print:px-3 print:py-2.5">
                      <p className="break-words font-medium">{l.employeeName}</p>
                      <p className="font-mono text-xs text-slate-500">{l.employeeId}</p>
                      {flag && <span title={flag.text} className={`mr-1 inline-flex cursor-help items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold print:hidden ${flag.high ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'}`}><AlertTriangle className="h-3 w-3" />CHECK</span>}
                      {l.kind === 'CHARGE' && <span className="mr-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200">NO CANDIDATE</span>}
                      {l.adjustment === 'ONE_OFF' && <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-800 dark:bg-orange-500/20 dark:text-orange-300">ONE-OFF ADJUSTMENT</span>}
                      {l.adjustment === 'ONGOING' && <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-800 dark:bg-violet-500/20 dark:text-violet-300">ONGOING ADJUSTMENT</span>}
                      {l.note && <p className={`text-xs [overflow-wrap:anywhere] ${l.kind === 'REWARD' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>{l.note}</p>}
                    </td>
                    <td className="block min-w-0 text-right sm:table-cell sm:px-3 sm:py-2.5 sm:text-left print:table-cell print:px-3 print:py-2.5 print:text-left">
                      <p className="break-words font-semibold">{l.poNumber} · L{l.lineNumber}</p>
                      {l.lineDescription && <p className="text-xs text-slate-500 [overflow-wrap:anywhere]">{l.lineDescription}</p>}
                    </td>
                    <td className="block min-w-0 sm:table-cell sm:px-3 sm:py-2.5 print:table-cell print:px-3 print:py-2.5">
                      {l.kind === 'REWARD'
                        ? <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">One-time reward</span>
                        : <>
                          <p className="whitespace-nowrap text-xs">{fmtDate(l.periodFrom)} –</p>
                          <p className="whitespace-nowrap text-xs">{fmtDate(l.periodTo)}</p>
                          <p className="mt-0.5 text-xs tabular-nums text-slate-500">{l.activeDays} / {l.totalDays} days
                            {l.proRated && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">PRO-RATA</span>}</p>
                        </>}
                    </td>
                    <td className="block min-w-0 text-right tabular-nums sm:table-cell sm:px-3 sm:py-2.5 print:table-cell print:px-3 print:py-2.5">
                      <p className="break-words font-semibold">{amt(l.amount, l.currency)}</p>
                      {l.kind !== 'REWARD' && <p className="text-xs text-slate-500">of {amt(l.monthlyRate, l.currency)}/mo</p>}
                    </td>
                  </tr>
                ) })}
              </tbody>
              <tfoot className="block sm:table-footer-group print:table-footer-group">
                {p.subtotals.length > 1 && p.subtotals.map((s) => (
                  <tr key={s.poNumber} className="flex justify-between gap-3 text-slate-500 sm:table-row print:table-row">
                    <td className="block px-2 py-2 sm:table-cell sm:px-4 print:table-cell print:px-4" colSpan={3}>{poFlag(s.poNumber) && <AlertTriangle className="mr-1 inline h-3.5 w-3.5 text-rose-600 print:hidden" />}Subtotal {s.poNumber} ({s.lines} line{s.lines > 1 ? 's' : ''})</td>
                    <td className="block px-2 py-2 text-right tabular-nums sm:table-cell sm:px-4 print:table-cell print:px-4">{amt(s.amount, s.currency)}</td>
                  </tr>
                ))}
                <tr className="flex justify-between gap-3 border-t-2 border-slate-300 text-base font-bold sm:table-row print:table-row dark:border-slate-700">
                  <td className="block px-2 py-3 sm:table-cell sm:px-4 print:table-cell print:px-4" colSpan={3}>Total</td>
                  <td className="block px-2 py-3 text-right tabular-nums [overflow-wrap:anywhere] sm:table-cell sm:px-3 print:table-cell print:px-3">{amt(p.total, p.currency)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-4 flex items-start gap-1.5 text-xs text-slate-500 print:hidden">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Highlighted rows are pro-rated (mid-month hire, resignation or PO change). When a replacement joins the same line item in the same month, both people appear as separate rows.
          </p>
        </>
      )}
      {settings?.invoiceFooter && (
        <p className="mt-6 whitespace-pre-line border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-slate-800">{settings.invoiceFooter}</p>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ file names for invoice downloads

const EXT = { pdf: '.pdf', sheet: '.xlsx', xlsx: '.xlsx', csv: '.csv' }
const englishMonth = (m) => new Date(2000, m - 1, 1).toLocaleString('en-US', { month: 'long' })
/** Characters Windows doesn't allow in file names are dropped. */
const safeName = (s) => String(s || '').replace(/[\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Default name of an invoice file:
 * one PO -> "Project - November - PO-123" (the PO's own project); one project -> "Project - November";
 * anything wider -> "Invoice - November".
 */
function defaultInvoiceName(p, pos) {
  if (!p) return ''
  const month = englishMonth(p.month)
  const byNo = new Map((pos || []).map((o) => [String(o.poNumber).toUpperCase(), o]))
  if (p.poNumber) {
    const project = byNo.get(String(p.poNumber).toUpperCase())?.projectName || p.projectName
    return safeName(project ? `${project} - ${month} - ${p.poNumber}` : `Invoice - ${month} - ${p.poNumber}`)
  }
  // the POs on the invoice all belong to one project (or one project was chosen): the whole project
  const projects = new Set((p.lines || []).map((l) => byNo.get(String(l.poNumber).toUpperCase())?.projectName).filter(Boolean))
  const project = projects.size === 1 ? [...projects][0] : p.projectName
  return safeName(project ? `${project} - ${month}` : `Invoice - ${month}`)
}

/** The file name box next to the download buttons: empty = the default (shown greyed). */
function FileNameField({ value, onChange, fallback }) {
  return (
    <div className="min-w-[16rem] flex-1">
      <label className="label">File name</label>
      <input className="input" value={value} placeholder={fallback} maxLength={150} onChange={(e) => onChange(e.target.value)}
        title="Name of the downloaded billing sheet, PDF, Excel or CSV. Leave empty for the default." />
    </div>
  )
}

/** Downloads one format with the chosen (or default) name. */
const downloadAs = (url, format, chosen, fallback) =>
  api.download(url, undefined, (safeName(chosen) || fallback || 'Invoice') + EXT[format])

/** A month filter chip (on = picked). */
const chip = (on) => `h-9 rounded-lg border px-3 text-sm font-medium transition ${on
  ? 'border-indigo-500 bg-indigo-600 text-white'
  : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`
