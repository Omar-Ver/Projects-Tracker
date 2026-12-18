import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Gift, Plus, Search } from 'lucide-react'
import { api } from '../api'
import { useAuth, useSystem } from '../context'
import { fmtDate, money, plainAmount } from '../format'
import { Empty, PageHeader, Spinner, useDebounced } from '../components/ui'
import { monthLabel } from '../components/Rewards'
import { RewardModal } from '../components/RewardModal'

/** History of every one-time reward; a row opens the person's profile (rewards + change history). */
export default function Rewards() {
  const { version, refresh } = useSystem()
  const { can } = useAuth()
  const [adding, setAdding] = useState(false)
  const navigate = useNavigate()
  const [rows, setRows] = useState(null)
  const [q, setQ] = useState('')
  const [month, setMonth] = useState('')
  const [project, setProject] = useState('')
  const [state, setState] = useState('')
  const dq = useDebounced(q, 200)

  useEffect(() => { api.get('/api/rewards').then(setRows).catch(() => setRows([])) }, [version])

  const projects = useMemo(() => [...new Set((rows || []).map((r) => r.projectName))].sort(), [rows])
  const shown = useMemo(() => {
    const needle = dq.trim().toLowerCase()
    return (rows || []).filter((r) => {
      if (month && `${r.year}-${String(r.month).padStart(2, '0')}` !== month) return false
      if (project && r.projectName !== project) return false
      if (state === 'invoiced' && r.invoicedOn.length === 0) return false
      if (state === 'pending' && r.invoicedOn.length > 0) return false
      return !needle || [r.employeeId, r.employeeName, r.poNumber, `l${r.lineNumber}`, r.lineDescription, r.projectName, r.reference, r.note, r.createdBy, ...r.invoicedOn]
        .some((x) => x && String(x).toLowerCase().includes(needle))
    })
  }, [rows, dq, month, project, state])

  // totals per currency for what is shown
  const totals = useMemo(() => {
    const t = {}
    shown.forEach((r) => { t[r.currency] = (t[r.currency] || 0) + Number(r.amount) })
    return Object.entries(t)
  }, [shown])

  return (
    <div>
      <PageHeader title="Rewards" subtitle="Every one-time reward granted by the client. Click a row to open the person's profile and history."
        actions={can.rewards && <button className="btn-primary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Add reward</button>} />
      {adding && <RewardModal onClose={() => setAdding(false)} onSaved={() => { setAdding(false); refresh() }} />}
      <div className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-slate-800 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search by name, Employee ID, PO, line, reference, note or invoice…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search rewards" />
          </div>
          <input type="month" className="input lg:w-44" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Invoice month" title="Invoice month" />
          <select className="input lg:w-44" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
            <option value="">All projects</option>{projects.map((p) => <option key={p}>{p}</option>)}
          </select>
          <div className="flex flex-wrap gap-1.5">
            {[['', 'All'], ['pending', 'Not invoiced'], ['invoiced', 'Invoiced']].map(([k, label]) => (
              <button key={k || 'all'} onClick={() => setState(k)}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${state === k ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`}>{label}</button>
            ))}
          </div>
        </div>
        {rows && (
          <p className="flex flex-wrap gap-x-4 border-b border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
            <span>{shown.length} of {rows.length} rewards</span>
            {totals.map(([c, v]) => <span key={c}>Total <b className="tabular-nums text-slate-700 dark:text-slate-200">{money(v, c)}</b></span>)}
          </p>
        )}
        <div className="overflow-x-auto">
        <table className="table-stack w-full min-w-[42rem] table-fixed divide-y divide-slate-200 lg:min-w-0 dark:divide-slate-800">
          <colgroup><col className="w-[28%]" /><col className="w-[16%]" /><col className="w-[22%]" /><col className="w-[16%]" /><col className="w-[18%]" /></colgroup>
          <thead><tr>
            <th className="th whitespace-normal">Employee</th>
            <th className="th whitespace-normal">Invoice month</th>
            <th className="th whitespace-normal">PO / line</th>
            <th className="th whitespace-normal text-right">Amount</th>
            <th className="th whitespace-normal">Status</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {shown.map((r) => (
              <tr key={r.id} onClick={() => navigate(`/employees/${r.employeePk}`)} className="cursor-pointer align-top hover:bg-slate-50 dark:hover:bg-slate-800/40"
                title={`Open ${r.employeeName}'s profile`}>
                <td className="px-4 py-3 text-sm">
                  <p className="break-words font-semibold">{r.employeeName}</p>
                  <p className="text-xs text-slate-500"><span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">{r.employeeId}</span> · {r.projectName}</p>
                </td>
                <td className="px-4 py-3 text-sm">{monthLabel(r.year, r.month)}<p className="text-xs text-slate-400">added {fmtDate(r.createdAt?.slice(0, 10))}</p></td>
                <td className="px-4 py-3 text-sm">
                  <p className="font-medium">{r.poNumber} · L{r.lineNumber}</p>
                  <p className="text-xs text-slate-500 [overflow-wrap:anywhere]">{[r.reference && `ref ${r.reference}`, r.note].filter(Boolean).join(' · ') || r.lineDescription}</p>
                </td>
                <td className="px-4 py-3 text-right text-sm font-semibold tabular-nums">{plainAmount(r.amount)}<p className="text-xs font-normal text-slate-500">{r.currency}</p></td>
                <td className="px-4 py-3 text-sm">
                  {r.invoicedOn.length > 0
                    ? <><span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">Invoiced</span><p className="mt-1 break-words text-xs text-slate-500">{r.invoicedOn.join(', ')}</p></>
                    : <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">Not invoiced yet</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {!rows && <div className="flex justify-center p-10"><Spinner /></div>}
        {rows && shown.length === 0 && (
          <Empty icon={Gift} title={rows.length ? 'No matching rewards' : 'No rewards yet'}>
            {rows.length ? 'Change the search or filters.' : 'Add one from an employee’s profile: Rewards → Add reward.'}
          </Empty>
        )}
      </div>
    </div>
  )
}
