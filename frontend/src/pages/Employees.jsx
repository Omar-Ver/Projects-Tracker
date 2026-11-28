import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Search, Users, UserPlus, Briefcase, Ban } from 'lucide-react'
import { api, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { fmtDate, money } from '../format'
import { Empty, PageHeader, Spinner, StatusBadge, Tabs, useDebounced } from '../components/ui'

export default function Employees() {
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'employees'
  return (
    <div>
      <PageHeader
        title="Employees | Candidates"
        subtitle="Unique Employee IDs, contact details, PO allocation and resignation status"
        actions={can.employees && <Link to="/add" className="btn-primary"><UserPlus className="h-4 w-4" />Add candidate</Link>}
      />
      <div className="mb-4">
        <Tabs active={tab} onChange={(t) => setParams({ tab: t })}
          tabs={[{ key: 'employees', label: 'Employees' }, { key: 'vacancies', label: 'Vacant positions' }]} />
      </div>
      {tab === 'employees' ? <EmployeeTable /> : <VacancyTable />}
    </div>
  )
}

function EmployeeTable() {
  const { version } = useSystem()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const dq = useDebounced(q, 250)
  const [rows, setRows] = useState(null)

  useEffect(() => {
    api.get('/api/employees' + qs({ q: dq, status })).then(setRows).catch(() => setRows([]))
  }, [dq, status, version])

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-slate-800 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search by Employee ID, name, email, phone, role, PO or project…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex gap-1.5">
          {['', 'HIRED', 'RESIGNING', 'RESIGNED'].map((s) => (
            <button key={s || 'all'} onClick={() => setStatus(s)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${status === s ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`}>
              {s ? s.charAt(0) + s.slice(1).toLowerCase() : 'All'}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
          <thead><tr>
            <th className="th">Employee ID</th><th className="th">Name / role</th><th className="th">Contact</th>
            <th className="th">PO / line</th><th className="th text-right">Rate / mo</th><th className="th">Hire date</th><th className="th">Last working day</th><th className="th">Status</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows?.map((e) => (
              <tr key={e.id} onClick={() => navigate(`/employees/${e.id}`)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="td font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">{e.employeeId}</td>
                <td className="td"><p className="font-semibold">{e.fullName}</p><p className="text-xs text-slate-500">{e.role}</p></td>
                <td className="td"><p>{e.email}</p><p className="text-xs text-slate-500">{e.phone}</p></td>
                <td className="td">{e.currentPoNumber ? <><p className="font-medium">{e.currentPoNumber} · L{e.currentLineNumber}</p><p className="text-xs text-slate-500">{e.projectName}</p></> : '—'}</td>
                <td className="td text-right tabular-nums">{e.billingRate ? money(e.billingRate, e.currency) : '—'}</td>
                <td className="td">{fmtDate(e.hireDate)}</td>
                <td className="td">{fmtDate(e.lastWorkingDay)}</td>
                <td className="td"><StatusBadge status={e.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows && <div className="flex justify-center p-10"><Spinner /></div>}
        {rows && rows.length === 0 && <Empty icon={Users} title="No employees found">Adjust the search or status filter.</Empty>}
      </div>
    </div>
  )
}

function VacancyTable() {
  const { version, refresh } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  const [status, setStatus] = useState('OPEN')
  const [rows, setRows] = useState(null)

  useEffect(() => {
    api.get('/api/vacancies' + qs({ status })).then(setRows).catch(() => setRows([]))
  }, [status, version])

  const cancel = async (v) => {
    if (!window.confirm(`Cancel vacancy #${v.id} on ${v.poNumber} line ${v.lineNumber}? The slot will be released.`)) return
    try {
      await api.post(`/api/vacancies/${v.id}/cancel`)
      toast.success('Vacancy cancelled', `#${v.id} on ${v.poNumber}`)
      refresh()
    } catch (e) { toast.error('Could not cancel', e.message) }
  }

  return (
    <div className="card overflow-hidden">
      <div className="flex gap-1.5 border-b border-slate-200 p-4 dark:border-slate-800">
        {['OPEN', 'FILLED', 'CANCELLED', ''].map((s) => (
          <button key={s || 'all'} onClick={() => setStatus(s)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${status === s ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'}`}>
            {s ? s.charAt(0) + s.slice(1).toLowerCase() : 'All'}
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
          <thead><tr>
            <th className="th">#</th><th className="th">Role</th><th className="th">PO / line</th><th className="th text-right">Rate / mo</th>
            <th className="th">Vacated by</th><th className="th">Available from</th><th className="th">Filled by</th><th className="th">Status</th><th className="th" />
          </tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows?.map((v) => (
              <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="td font-mono text-xs">#{v.id}</td>
                <td className="td font-semibold">{v.role}</td>
                <td className="td"><p className="font-medium">{v.poNumber} · L{v.lineNumber}</p><p className="text-xs text-slate-500">{v.projectName} · {v.lineDescription}</p></td>
                <td className="td text-right tabular-nums">{money(v.monthlyRate, v.currency)}</td>
                <td className="td">{v.vacatedByEmployeeId ? <><p className="font-mono text-xs">{v.vacatedByEmployeeId}</p><p className="text-xs text-slate-500">{v.vacatedByName}</p></> : '—'}</td>
                <td className="td">{fmtDate(v.availableFrom)}</td>
                <td className="td">{v.filledByEmployeeId ? <><p className="font-mono text-xs">{v.filledByEmployeeId}</p><p className="text-xs text-slate-500">{v.filledByName} · {fmtDate(v.filledAt)}</p></> : '—'}</td>
                <td className="td"><StatusBadge status={v.status} /></td>
                <td className="td text-right">
                  {v.status === 'OPEN' && (can.employees || can.pos) && (
                    <div className="flex justify-end gap-2">
                      {can.employees && <Link to={`/add?vacancy=${v.id}`} className="btn-primary px-2.5 py-1.5 text-xs"><UserPlus className="h-3.5 w-3.5" />Fill</Link>}
                      {can.pos && <button onClick={() => cancel(v)} className="btn-secondary px-2.5 py-1.5 text-xs"><Ban className="h-3.5 w-3.5" />Cancel</button>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows && <div className="flex justify-center p-10"><Spinner /></div>}
        {rows && rows.length === 0 && <Empty icon={Briefcase} title="No vacancies">Vacancies are created when a departing employee needs a replacement.</Empty>}
      </div>
    </div>
  )
}
