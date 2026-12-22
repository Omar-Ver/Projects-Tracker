import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ScrollText, Search, FileDown, FilterX, Lock } from 'lucide-react'
import { api } from '../api'
import { useSystem } from '../context'
import { fmtDateTime } from '../format'
import { Empty, PageHeader, TableSkeleton } from '../components/ui'
import { actionLabel } from '../components/History'
import { OnBehalf } from '../components/Delegation'

const ENTITY_LABEL = { Project: 'Project', PurchaseOrder: 'Purchase order', Employee: 'Employee', Invoice: 'Invoice', User: 'User', Settings: 'Settings' }

const CATEGORIES = [
  { key: '', label: 'All actions' },
  { key: 'SIGN', label: 'Sign-ins' },
  { key: 'CREATED|ONBOARDED|ADDED|ASSIGNED|ISSUED', label: 'Created / added' },
  { key: 'UPDATED|CHANGED|TRANSFERRED|RELEASED', label: 'Edits & transfers' },
  { key: 'LWD|STATUS|RESIGN|VACANCY', label: 'Lifecycle' },
  { key: 'PERMISSION|USER_|PASSWORD|ADMIN', label: 'Users & permissions' },
  { key: 'DELETED', label: 'Deletions' },
]

/** Link from an audit row to the record it concerns (when it still exists in the UI). */
function recordLink(r) {
  if (!r.entityId) return null
  if (r.entityType === 'Employee' && !r.action.includes('DELETED')) return `/employees/${r.entityId}`
  if (r.entityType === 'PurchaseOrder' && r.entityRef) return `/purchase-orders?po=${encodeURIComponent(r.entityRef.split(' / ')[0])}`
  if (r.entityType === 'Project') return '/clients'
  if (r.entityType === 'Client' && !r.action.includes('DELETED')) return `/clients/${r.entityId}`
  return null
}

export default function AuditLog() {
  const { version } = useSystem()
  const [rows, setRows] = useState(null)
  const [q, setQ] = useState('')
  const [user, setUser] = useState('')
  const [entity, setEntity] = useState('')
  const [category, setCategory] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  useEffect(() => { api.get('/api/audit?limit=5000').then(setRows).catch(() => setRows([])) }, [version])

  const users = useMemo(() => [...new Set((rows || []).flatMap((r) => [r.username, r.onBehalfOf]).filter(Boolean))].sort(), [rows])
  const entities = useMemo(() => [...new Set((rows || []).map((r) => r.entityType).filter(Boolean))].sort(), [rows])

  const filtered = useMemo(() => (rows || []).filter((r) => {
    // a user: what they did, and what others did on their behalf under a delegation
    if (user && r.username !== user && r.onBehalfOf !== user) return false
    if (entity && r.entityType !== entity) return false
    if (category && !new RegExp(category).test(r.action)) return false
    const day = r.occurredAt.slice(0, 10)
    if (from && day < from) return false
    if (to && day > to) return false
    return !q || [r.username, r.onBehalfOf, r.action, actionLabel(r.action), r.entityType, r.entityRef, r.details]
      .some((v) => v && v.toLowerCase().includes(q.toLowerCase()))
  }), [rows, q, user, entity, category, from, to])

  const active = q || user || entity || category || from || to
  const clear = () => { setQ(''); setUser(''); setEntity(''); setCategory(''); setFrom(''); setTo('') }

  const exportCsv = () => {
    const esc = (v) => {
      let s = v == null ? '' : String(v)
      if (/^[=+\-@]/.test(s)) s = `'${s}` // spreadsheet formula guard
      return `"${s.replaceAll('"', '""')}"`
    }
    const lines = [['When', 'User', 'On behalf of', 'Action', 'Record type', 'Record', 'Details']]
      .concat(filtered.map((r) => [r.occurredAt, r.username, r.onBehalfOf, actionLabel(r.action), r.entityType, r.entityRef, r.details]))
      .map((l) => l.map(esc).join(','))
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  return (
    <div>
      <PageHeader title="Audit Log"
        subtitle="Every sign-in, edit, lifecycle transition, permission change and deletion. Entries can't be edited or removed."
        actions={<button className="btn-secondary" disabled={!filtered.length} onClick={exportCsv}><FileDown className="h-4 w-4" />Export CSV</button>} />

      {/* search on its own line; the filters below in an even grid, each with its name, so nothing wraps into odd gaps */}
      <div className="card mb-4 space-y-3 p-4">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search user, action, record, details…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the audit log" />
          </div>
          {active && <button className="btn-secondary shrink-0" onClick={clear} title="Clear the search and all filters"><FilterX className="h-4 w-4" /><span className="hidden sm:inline">Clear</span></button>}
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6 xl:grid-cols-5">
          <label className="col-span-2 min-w-0 xl:col-span-1">
            <span className="label">User</span>
            <select className="input" value={user} onChange={(e) => setUser(e.target.value)}>
              <option value="">All users</option>{users.map((u) => <option key={u}>{u}</option>)}
            </select>
          </label>
          <label className="col-span-2 min-w-0 xl:col-span-1">
            <span className="label">Record type</span>
            <select className="input" value={entity} onChange={(e) => setEntity(e.target.value)}>
              <option value="">All record types</option>{entities.map((t) => <option key={t} value={t}>{ENTITY_LABEL[t] || t}</option>)}
            </select>
          </label>
          <label className="col-span-2 min-w-0 xl:col-span-1">
            <span className="label">Action</span>
            <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </label>
          <label className="min-w-0 md:col-span-3 xl:col-span-1">
            <span className="label">From</span>
            <input type="date" className="input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="min-w-0 md:col-span-3 xl:col-span-1">
            <span className="label">To</span>
            <input type="date" className="input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2.5 text-xs text-slate-500 dark:border-slate-800">
          <Lock className="h-3.5 w-3.5" />{rows ? `${filtered.length} of ${rows.length} entries` : 'Loading…'}
        </div>
        <div className="overflow-x-auto">
          <table className="table-stack min-w-full divide-y divide-slate-200 dark:divide-slate-800">
            <thead><tr><th className="th">When</th><th className="th">User</th><th className="th">Action</th><th className="th">Record</th><th className="th">Details</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.slice(0, 1000).map((r) => {
                const link = recordLink(r)
                const label = [ENTITY_LABEL[r.entityType] || r.entityType, r.entityRef].filter(Boolean).join(' · ') || '—'
                return (
                  <tr key={r.id} className="align-top">
                    <td className="td text-xs text-slate-500">{fmtDateTime(r.occurredAt)}</td>
                    <td className="td font-mono text-xs">{r.username}{r.onBehalfOf && <OnBehalf username={r.onBehalfOf} className="mt-1 flex w-fit font-sans" />}</td>
                    <td className="td">
                      <span className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${r.action.includes('DELETED') || r.action.includes('FAILED')
                        ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
                        : r.action.includes('PERMISSION') ? 'bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>{actionLabel(r.action)}</span>
                    </td>
                    <td className="td text-sm">{link ? <Link className="text-indigo-600 hover:underline dark:text-indigo-400" to={link}>{label}</Link> : label}</td>
                    <td className="td min-w-[16rem] max-w-xl whitespace-normal text-sm text-slate-600 dark:text-slate-400">{r.details || '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!rows && <TableSkeleton rows={10} cols={5} />}
          {rows && filtered.length === 0 && <Empty icon={ScrollText} title="No matching entries">Change or clear the filters.</Empty>}
          {filtered.length > 1000 && <p className="p-3 text-center text-xs text-slate-500">Showing the newest 1,000 matches. Narrow the filters or export CSV for all.</p>}
        </div>
      </div>
    </div>
  )
}
