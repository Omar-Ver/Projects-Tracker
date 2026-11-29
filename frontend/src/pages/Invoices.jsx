import { useEffect, useState } from 'react'
import { FileSpreadsheet, FileDown, Printer, Stamp, FileText, Eye, ArrowLeft, Info, Trash2 } from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useAuth, useSettings, useSystem, useToast } from '../context'
import { fmtDate, fmtDateTime, money, monthName } from '../format'
import { ConfirmDialog, Empty, IconButton, PageHeader, Spinner, Tabs } from '../components/ui'

export default function Invoices() {
  const [tab, setTab] = useState('generate')
  const [viewing, setViewing] = useState(null)
  return (
    <div>
      <PageHeader title="Monthly Invoices" subtitle="Pro-rata = (monthly line item rate ÷ calendar days in month) × billable active days" />
      <div className="mb-4 print:hidden">
        <Tabs active={tab} onChange={(t) => { setTab(t); setViewing(null) }} tabs={[{ key: 'generate', label: 'Generate' }, { key: 'issued', label: 'Issued invoices' }]} />
      </div>
      {tab === 'generate' ? <Generator onIssued={(inv) => { setTab('issued'); setViewing(inv) }} /> : <Issued viewing={viewing} setViewing={setViewing} />}
    </div>
  )
}

function Generator({ onIssued }) {
  const { date, version } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const [period, setPeriod] = useState('')
  const [projectId, setProjectId] = useState('')
  const [poNumber, setPoNumber] = useState('')
  const [projects, setProjects] = useState([])
  const [pos, setPos] = useState([])
  const [preview, setPreview] = useState(null)
  const [loading, setLoading] = useState(false)
  const [issuing, setIssuing] = useState(false)

  useEffect(() => { if (date && !period) setPeriod(date.systemDate.slice(0, 7)) }, [date]) // eslint-disable-line
  useEffect(() => {
    Promise.all([api.get('/api/projects'), api.get('/api/purchase-orders')]).then(([p, o]) => { setProjects(p); setPos(o) }).catch(() => {})
  }, [version])

  const [year, month] = period ? period.split('-').map(Number) : [null, null]
  const params = { year, month, projectId, poNumber }

  useEffect(() => {
    if (!period) return
    setLoading(true)
    api.get('/api/invoices/preview' + qs(params))
      .then(setPreview)
      .catch((e) => toast.error('Could not generate invoice', e.message))
      .finally(() => setLoading(false))
  }, [period, projectId, poNumber, version]) // eslint-disable-line

  const visiblePos = projectId ? pos.filter((p) => String(p.projectId) === String(projectId)) : pos

  const exportAs = (format) => api.download('/api/invoices/preview/export' + qs({ ...params, format })).catch((e) => toast.error('Export failed', e.message))

  const issue = async () => {
    setIssuing(true)
    try {
      const inv = await api.post('/api/invoices', { year, month, projectId: projectId ? Number(projectId) : null, poNumber: poNumber || null })
      toast.success('Invoice issued', `${inv.summary.invoiceNumber} · ${money(inv.summary.totalAmount, inv.summary.currency)}`)
      onIssued(inv)
    } catch (e) { toast.error('Could not issue invoice', e.message) } finally { setIssuing(false) }
  }

  return (
    <>
      <div className="card mb-6 grid grid-cols-1 gap-3 p-4 print:hidden sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        <div>
          <label className="label">Billing month</label>
          <input type="month" className="input" value={period} onChange={(e) => setPeriod(e.target.value)} />
        </div>
        <div>
          <label className="label">Project (optional)</label>
          <select className="input" value={projectId} onChange={(e) => { setProjectId(e.target.value); setPoNumber('') }}>
            <option value="">All projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">PO number (optional)</label>
          <select className="input" value={poNumber} onChange={(e) => setPoNumber(e.target.value)}>
            <option value="">All POs</option>
            {visiblePos.map((p) => <option key={p.id} value={p.poNumber}>{p.poNumber}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <button className="btn-secondary" disabled={!preview?.lines.length} onClick={() => exportAs('csv')}><FileDown className="h-4 w-4" />CSV</button>
          <button className="btn-secondary" disabled={!preview?.lines.length} onClick={() => exportAs('xlsx')}><FileSpreadsheet className="h-4 w-4" />Excel</button>
          <button className="btn-secondary" disabled={!preview?.lines.length} onClick={() => exportAs('pdf')} title="Download a print-ready PDF (A4 landscape)"><Printer className="h-4 w-4" />PDF</button>
          {can.invoices && <button className="btn-primary" disabled={!preview?.lines.length || issuing} onClick={issue} title="Save this invoice with a number"><Stamp className="h-4 w-4" />Issue</button>}
        </div>
      </div>
      {loading && !preview ? <div className="flex justify-center p-16"><Spinner /></div> : preview && <InvoiceDocument p={preview} title="Invoice (draft)" />}
    </>
  )
}

function Issued({ viewing, setViewing }) {
  const toast = useToast()
  const { can } = useAuth()
  const { version } = useSystem()
  const [rows, setRows] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = () => api.get('/api/invoices').then(setRows).catch(() => setRows([]))
  useEffect(() => { load() }, [version, viewing]) // eslint-disable-line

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
    const exportAs = (format) => api.download(`/api/invoices/${s.id}/export?format=${format}`).catch((e) => toast.error('Export failed', e.message))
    return (
      <>
        <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
          <button className="btn-ghost" onClick={() => setViewing(null)}><ArrowLeft className="h-4 w-4" />All invoices</button>
          <div className="ml-auto flex gap-2">
            <button className="btn-secondary" onClick={() => exportAs('csv')}><FileDown className="h-4 w-4" />CSV</button>
            <button className="btn-secondary" onClick={() => exportAs('xlsx')}><FileSpreadsheet className="h-4 w-4" />Excel</button>
            <button className="btn-secondary" onClick={() => exportAs('pdf')}><Printer className="h-4 w-4" />PDF</button>
            {can.del.invoices && <button className="btn-ghost text-rose-600 dark:text-rose-400" onClick={() => setDeleting(s)}><Trash2 className="h-4 w-4" />Delete</button>}
          </div>
        </div>
        <InvoiceDocument p={viewing.content} title={`Invoice ${s.invoiceNumber}`} issuedAt={s.issuedAt} />
        {confirmDialog}
      </>
    )
  }

  return (
    <div className="card overflow-x-auto">
      {confirmDialog}
      <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
        <thead><tr><th className="th">Invoice #</th><th className="th">Period</th><th className="th">Scope</th><th className="th text-center">Lines</th><th className="th text-right">Total</th><th className="th">Issued</th><th className="th" /></tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows?.map((r) => (
            <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
              <td className="td font-mono text-xs font-semibold">{r.invoiceNumber}</td>
              <td className="td">{monthName(r.month)} {r.year}</td>
              <td className="td">{[r.projectName, r.poNumber].filter(Boolean).join(' · ') || 'All projects'}</td>
              <td className="td text-center">{r.lineCount}</td>
              <td className="td text-right font-semibold tabular-nums">{money(r.totalAmount, r.currency)}</td>
              <td className="td">{fmtDateTime(r.issuedAt)}</td>
              <td className="td text-right">
                <div className="flex items-center justify-end gap-1">
                  <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => api.get(`/api/invoices/${r.id}`).then(setViewing)}><Eye className="h-3.5 w-3.5" />View</button>
                  {can.del.invoices && <IconButton icon={Trash2} label="Delete invoice" danger onClick={() => setDeleting(r)} />}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows && <div className="flex justify-center p-10"><Spinner /></div>}
      {rows && rows.length === 0 && <Empty icon={FileText} title="No invoices issued yet">Generate a month and click “Issue” to store an immutable invoice.</Empty>}
    </div>
  )
}

/** Printable invoice document (the browser's "Save as PDF" produces the PDF). */
function InvoiceDocument({ p, title, issuedAt }) {
  const { settings } = useSettings()
  return (
    <div className="card p-6 print:border-0 print:p-0">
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
          <p className="text-sm text-slate-500">{p.projectName || 'All projects'}{p.poNumber ? ` · ${p.poNumber}` : ''}</p>
          <p className="text-xs uppercase tracking-wide text-slate-500">Amount due</p>
          <p className="text-3xl font-bold tabular-nums">{money(p.total, p.currency)}</p>
        </div>
      </div>

      {p.lines.length === 0 ? (
        <Empty icon={FileText} title="Nothing billable">No employees were active on the selected POs during this month.</Empty>
      ) : (
        <>
          <div className="mt-5 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-800">
              <thead><tr>
                <th className="th">PO number</th><th className="th">Line item</th><th className="th">Employee ID</th><th className="th">Employee name</th>
                <th className="th">Billing period</th><th className="th text-center">Active / total days</th><th className="th text-right">Monthly rate</th><th className="th text-right">Billed amount</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {p.lines.map((l, i) => (
                  <tr key={i} className={l.kind === 'REWARD' ? 'bg-emerald-50/60 dark:bg-emerald-500/5' : l.proRated ? 'bg-amber-50/40 dark:bg-amber-500/5' : ''}>
                    <td className="td font-semibold">{l.poNumber}</td>
                    <td className="td">{l.lineNumber}{l.lineDescription && <span className="text-slate-500"> · {l.lineDescription}</span>}</td>
                    <td className="td font-mono text-xs">{l.employeeId}</td>
                    <td className="td">
                      {l.employeeName}
                      {l.note && <p className={`text-xs ${l.kind === 'REWARD' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>{l.note}</p>}
                    </td>
                    <td className="td">
                      {l.kind === 'REWARD'
                        ? <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">One-time reward</span>
                        : <>{fmtDate(l.periodFrom)} – {fmtDate(l.periodTo)}</>}
                    </td>
                    <td className="td text-center tabular-nums">{l.kind === 'REWARD' ? '—' : <>{l.activeDays} / {l.totalDays}</>}{l.proRated && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">PRO-RATA</span>}</td>
                    <td className="td text-right tabular-nums">{money(l.monthlyRate, l.currency)}</td>
                    <td className="td text-right font-semibold tabular-nums">{money(l.amount, l.currency)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {p.subtotals.length > 1 && p.subtotals.map((s) => (
                  <tr key={s.poNumber} className="text-slate-500">
                    <td className="td" colSpan={7}>Subtotal {s.poNumber} ({s.lines} line{s.lines > 1 ? 's' : ''})</td>
                    <td className="td text-right tabular-nums">{money(s.amount, s.currency)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-slate-300 text-base font-bold dark:border-slate-700">
                  <td className="td" colSpan={7}>Total</td>
                  <td className="td text-right tabular-nums">{money(p.total, p.currency)}</td>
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
