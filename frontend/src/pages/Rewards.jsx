import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Gift, Plus, Search } from 'lucide-react'
import { api } from '../api'
import { useAuth, useSystem } from '../context'
import { fmtDate, money, plainAmount } from '../format'
import { CardSkeleton, Empty, PageHeader, TableSkeleton, useDebounced } from '../components/ui'
import { GroupHead, Summary, ledger, sumBy, sumText } from '../components/Ledger'
import { monthLabel } from '../components/Rewards'
import { RewardModal } from '../components/RewardModal'

const ym = (r) => `${r.year}-${String(r.month).padStart(2, '0')}`
const waiting = (r) => r.invoicedOn.length === 0
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Every one-time reward: the ones still waiting for an invoice first. A row opens the person's profile. */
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
  const months = useMemo(() => [...new Map((rows || []).map((r) => [ym(r), monthLabel(r.year, r.month)])).entries()].sort((a, b) => b[0].localeCompare(a[0])), [rows])
  const shown = useMemo(() => {
    const needle = dq.trim().toLowerCase()
    return (rows || []).filter((r) => {
      if (month && ym(r) !== month) return false
      if (project && r.projectName !== project) return false
      if (state && (state === 'pending') !== waiting(r)) return false
      return !needle || [r.employeeId, r.employeeName, r.poNumber, `l${r.lineNumber}`, r.lineDescription, r.projectName, r.reference, r.note, r.createdBy, ...r.invoicedOn]
        .some((x) => x && String(x).toLowerCase().includes(needle))
    })
  }, [rows, dq, month, project, state])

  const currencies = [...new Set(shown.map((r) => r.currency))]
  const oneCur = currencies.length === 1 ? currencies[0] : null
  const total = (list) => sumText(sumBy(list, (r) => r.amount), oneCur)
  const pending = shown.filter(waiting), done = shown.filter((r) => !waiting(r))
  const groups = [
    { key: 'pending', title: 'Waiting to be invoiced', list: pending, last: 'Goes on the invoice of' },
    { key: 'done', title: 'Invoiced', list: done, last: 'Invoiced on' },
  ].filter((g) => g.list.length)

  return (
    <div>
      <PageHeader title="Rewards" subtitle="Every one-time reward granted by the client. Click a row to open the person's profile and history."
        actions={can.rewards && <button className="btn-primary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Add reward</button>} />
      {adding && <RewardModal onClose={() => setAdding(false)} onSaved={() => { setAdding(false); refresh() }} />}

      {!rows ? <div className="space-y-4"><CardSkeleton lines={3} /><div className="card overflow-hidden"><TableSkeleton rows={6} cols={5} /></div></div> : (
        <div className="space-y-4">
          <Summary value={sumText(sumBy(shown, (r) => r.amount))} label={shown.length === rows.length ? 'All rewards' : `${shown.length} of ${count(rows.length, 'reward')} shown`}
            facts={[[shown.length, shown.length === 1 ? 'Reward' : 'Rewards'], [new Set(shown.map((r) => r.employeePk)).size, 'People'], [total(pending), 'Waiting'], [total(done), 'Invoiced']]} />

          <div className="flex flex-wrap justify-center gap-2.5">
            <div className="relative w-full sm:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Name, ID, PO, note or invoice" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search rewards" />
            </div>
            <select className="input w-auto max-w-full" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Invoice month">
              <option value="">All months</option>{months.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <select className="input w-auto max-w-full" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
              <option value="">All projects</option>{projects.map((p) => <option key={p}>{p}</option>)}
            </select>
            <select className="input w-auto max-w-full" value={state} onChange={(e) => setState(e.target.value)} aria-label="Status">
              <option value="">Any status</option><option value="pending">Waiting</option><option value="invoiced">Invoiced</option>
            </select>
          </div>

          <div className="card space-y-6 p-3 sm:p-5">
            {groups.map((g) => (
              <section key={g.key} aria-label={g.title}>
                <GroupHead left={count(g.list.length, 'reward')} title={g.title} right={total(g.list)} />
                <table className={ledger.table}>
                  <colgroup className={ledger.cols}><col className="w-[26%]" /><col className="w-[22%]" /><col className="w-[17%]" /><col className="w-[15%]" /><col className="w-[20%]" /></colgroup>
                  <thead className={ledger.head}><tr>
                    <th className={ledger.th}>Employee</th><th className={ledger.th}>Reward</th><th className={ledger.th}>PO and line</th>
                    <th className={ledger.th}>Amount{oneCur && ` (${oneCur})`}</th><th className={ledger.th}>{g.last}</th>
                  </tr></thead>
                  <tbody className={ledger.body}>
                    {g.list.map((r) => (
                      <tr key={r.id} onClick={() => navigate(`/employees/${r.employeePk}`)} title={`Open ${r.employeeName}'s profile`}
                        className={`${ledger.row} cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40`}>
                        <td className={`${ledger.td} col-span-2`}>
                          <Link to={`/employees/${r.employeePk}`} onClick={(e) => e.stopPropagation()} className="font-semibold hover:text-indigo-600 hover:underline dark:hover:text-indigo-300">{r.employeeName}</Link>
                          <p className={ledger.sub}>{r.employeeId}, {r.projectName}</p>
                        </td>
                        <td className={ledger.td}>
                          <p>{r.note || 'One-time reward'}</p>
                          {r.reference && <p className={ledger.sub}>Ref {r.reference}</p>}
                        </td>
                        <td className={ledger.td}><p className="font-semibold">{r.poNumber}</p><p className={ledger.sub}>L{r.lineNumber}{r.lineDescription && `, ${r.lineDescription}`}</p></td>
                        <td className={`${ledger.td} whitespace-nowrap font-bold tabular-nums`}>{oneCur ? plainAmount(r.amount) : money(r.amount, r.currency)}</td>
                        <td className={ledger.td}>
                          {waiting(r)
                            ? <span className={`${ledger.tag} ${ledger.amber}`}>{monthLabel(r.year, r.month)}</span>
                            : <>{r.invoicedOn.map((n) => <span key={n} className={`${ledger.tag} ${ledger.green} mb-0.5`}>{n}</span>)}<p className={ledger.sub}>{monthLabel(r.year, r.month)}</p></>}
                          <p className={ledger.sub}>Added {fmtDate(r.createdAt?.slice(0, 10))}</p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}
            {shown.length === 0 && (
              <Empty icon={Gift} title={rows.length ? 'No matching rewards' : 'No rewards yet'}>
                {rows.length ? 'Change the search or filters.' : 'Add one with “Add reward”, or from an employee’s profile.'}
              </Empty>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
