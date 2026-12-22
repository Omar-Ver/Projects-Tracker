// Issue invoices for several months in one go, for some projects or SPOCs: one invoice per month, like issuing each month.
import { useEffect, useState } from 'react'
import { CheckCircle2, FolderKanban, Stamp, UserRound } from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useSystem } from '../context'
import { money, monthName } from '../format'
import MultiSelect from './MultiSelect'
import { Field, Modal, Spinner } from './ui'

const MAX = 24
const monthsBetween = (from, to) => {
  if (!from || !to || from > to) return []
  const out = []
  let [y, m] = from.split('-').map(Number)
  for (;;) {
    const k = `${y}-${String(m).padStart(2, '0')}`
    if (k > to || out.length > MAX) return out
    out.push(k); m += 1; if (m > 12) { m = 1; y += 1 }
  }
}

const count = (list, one, many) => { const n = new Set(list).size; return `${n} ${n === 1 ? one : many}` }

/** projects: the ones to choose from; scope: project ids of the client chosen on the page (empty = all). */
export function IssueMonthsModal({ projects, spocOptions, scope, start, initial, onIssued, onClose }) {
  const { date } = useSystem()
  const thisMonth = date?.systemDate?.slice(0, 7)
  const [from, setFrom] = useState(start)
  const [to, setTo] = useState(start)
  const [projectIds, setProjectIds] = useState(initial.projectIds)
  const [spocs, setSpocs] = useState(initial.spocs)
  const [drafts, setDrafts] = useState({})      // month -> its draft, or { error }
  const [off, setOff] = useState({})            // months ticked off (or on, for months not over yet)
  const [results, setResults] = useState(null)  // month -> { inv } or { error }
  const [issuing, setIssuing] = useState(false)
  const [warned, setWarned] = useState(false)

  const months = monthsBetween(from, to)
  const tooMany = months.length > MAX
  const ids = projectIds.length ? projectIds : scope
  const params = (k) => ({ year: Number(k.slice(0, 4)), month: Number(k.slice(5)), projectIds: ids.map(Number), poNumbers: initial.poNumbers, spocs })
  const key = JSON.stringify([from, to, ids, spocs])
  useEffect(() => {
    let live = true
    setDrafts({}); setResults(null); setWarned(false)
    if (tooMany) return undefined
    const queue = [...months]
    const next = async () => {
      while (live && queue.length) {
        const k = queue.shift()
        const d = await api.get('/api/invoices/preview' + qs(params(k))).catch((e) => ({ error: errorText(e) }))
        if (live) setDrafts((x) => ({ ...x, [k]: d }))
      }
    }
    next(); next(); next()   // a few at a time
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const mixed = (k) => drafts[k]?.currency === 'MIXED'   // one invoice has one currency
  const has = (k) => !!drafts[k]?.lines?.length && !mixed(k)
  const on = (k) => has(k) && !(off[k] ?? k > thisMonth) && !results?.[k]?.inv
  const picked = months.filter(on)
  const loading = months.some((k) => !drafts[k]) && !tooMany
  const warnings = picked.reduce((n, k) => n + (drafts[k].issues?.length || 0) + (drafts[k].actions?.length || 0), 0)
  const cur = picked.length ? drafts[picked[0]].currency : null
  const issue = async () => {
    setIssuing(true)
    const todo = picked   // oldest first; one month failing doesn't stop the others
    for (const k of todo) {
      const r = await api.post('/api/invoices', params(k)).then((inv) => { onIssued(inv); return { inv } }, (e) => ({ error: errorText(e) }))
      setResults((x) => ({ ...x, [k]: r }))
    }
    setIssuing(false)
  }
  const done = results && Object.values(results).filter((r) => r.inv).length
  const label = (k) => `${monthName(Number(k.slice(5)))} ${k.slice(0, 4)}`
  return (
    <Modal open onClose={issuing ? () => {} : onClose} width="max-w-2xl" title="Issue several months"
      footer={<>
        <button className="btn-secondary" disabled={issuing} onClick={onClose}>{done ? 'Close' : 'Cancel'}</button>
        <button className="btn-primary" disabled={!picked.length || loading || issuing || (warnings > 0 && !warned)} onClick={issue}>
          {issuing ? <Spinner className="h-4 w-4" /> : <Stamp className="h-4 w-4" />}{issuing ? 'Issuing…' : `Issue ${picked.length} invoice${picked.length === 1 ? '' : 's'}`}</button>
      </>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">One invoice per month, for the projects and SPOCs you pick. POs already invoiced for a month are left out.</p>
        <fieldset disabled={issuing} className="grid gap-4 sm:grid-cols-2">
          <Field label="First month" required><input type="month" className="input" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value) }} /></Field>
          <Field label="Last month" required error={tooMany ? `Choose ${MAX} months at most` : from > to ? 'Before the first month' : undefined}><input type="month" className="input" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <div><label className="label">Projects</label>
            <MultiSelect icon={FolderKanban} ariaLabel="Projects to invoice" allLabel="All projects" noun="projects" value={projectIds} onChange={setProjectIds} options={projects.map((p) => ({ value: p.id, label: p.name }))} /></div>
          <div><label className="label">SPOC</label>
            <MultiSelect icon={UserRound} ariaLabel="SPOCs to invoice" allLabel="All SPOCs" noun="SPOCs" value={spocs} onChange={setSpocs} options={spocOptions} /></div>
        </fieldset>
        {initial.poNumbers.length > 0 && <p className="text-xs text-slate-500">Only PO {initial.poNumbers.join(', ')}, as chosen on the page.</p>}
        {!tooMany && months.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {months.map((k) => {
              const d = drafts[k], r = results?.[k], n = (d?.issues?.length || 0) + (d?.actions?.length || 0), left = (d?.waiting || []).filter((w) => w.activeDays > 0).length
              return (
                <li key={k}>
                  <label className="flex items-start gap-3 px-4 py-3">
                    <input type="checkbox" className="mt-0.5" checked={on(k)} disabled={!has(k) || issuing || !!r?.inv} onChange={(e) => setOff((x) => ({ ...x, [k]: !e.target.checked }))} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{label(k)}</span>
                      <span className="block text-xs text-slate-500">
                        {!d ? 'Loading…' : d.error ? <span className="text-rose-600 dark:text-rose-400">{d.error}</span> : mixed(k) ? <span className="text-rose-600 dark:text-rose-400">More than one currency: pick projects or SPOCs billed in the same one</span> : !has(k) ? 'Nothing to invoice' : `${count(d.lines.map((l) => l.poNumber), 'PO', 'POs')} · ${count(d.lines.map((l) => l.employeeId).filter(Boolean), 'person', 'people')}${k > thisMonth ? ' · not started yet' : k === thisMonth ? ' · not over yet' : ''}`}
                        {n > 0 && <span className="font-medium text-amber-700 dark:text-amber-300"> · {n} warning{n === 1 ? '' : 's'}</span>}
                        {left > 0 && ` · ${left} not included (no PO)`}
                      </span>
                      {r?.error && <span className="block text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">{r.error}</span>}
                    </span>
                    {r?.inv ? <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" />{r.inv.summary.invoiceNumber}</span>
                      : has(k) && <b className="tabular-nums">{money(d.total, d.currency)}</b>}
                  </label>
                </li>
              )
            })}
            {picked.length > 0 && !loading && <li className="flex items-center justify-between bg-slate-50 px-4 py-3 dark:bg-white/[.03]"><span>Total of {picked.length} invoice{picked.length === 1 ? '' : 's'}</span><b className="tabular-nums">{money(picked.reduce((s, k) => s + Number(drafts[k].total), 0), cur)}</b></li>}
          </ul>
        )}
        {warnings > 0 && !loading && (
          <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            <input type="checkbox" className="mt-0.5" checked={warned} onChange={(e) => setWarned(e.target.checked)} />
            <span>Issue anyway with {warnings} warning{warnings === 1 ? '' : 's'} (PO lines over their limit, or prices above the line). Open that month on the page to see them.</span>
          </label>
        )}
      </div>
    </Modal>
  )
}
