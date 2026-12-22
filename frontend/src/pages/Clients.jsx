import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus, Search } from 'lucide-react'
import { useAuth, useSystem } from '../context'
import { Empty, PageHeader, CardSkeleton } from '../components/ui'
import { ClientIcon, ClientLogo, RestrictedTag, ClientModal, useClients } from '../components/Clients'
import { fmtDate } from '../format'

/** Every client, with its projects, POs and SPOCs at a glance; a card opens the client's page. */
export default function Clients() {
  const { can } = useAuth()
  const { refresh } = useSystem()
  const navigate = useNavigate()
  const { clients } = useClients()
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (clients || []).filter((c) => !n || [c.name, c.code, ...(c.projectNames || []), ...(c.spocNames || [])]
      .some((v) => v && v.toLowerCase().includes(n)))
  }, [clients, q])

  return (
    <div>
      <PageHeader title="Clients" subtitle="Every client you work with, with their projects, SPOCs, POs and staff"
        actions={can.projects && <button className="btn-primary" onClick={() => setCreating(true)}><Plus className="h-4 w-4" />New client</button>} />

      <div className="card mb-5 p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search client, project or SPOC…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {!clients && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"><CardSkeleton /><CardSkeleton /><CardSkeleton /></div>}
      {clients && shown.length === 0 && (
        <div className="card"><Empty icon={ClientIcon} title={q ? 'No matching clients' : 'No clients yet'}>{can.projects && !q ? 'Create your first client, then add its projects.' : ''}</Empty></div>
      )}
      {clients && shown.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((c) => (
            <Link key={c.id} to={`/clients/${c.id}`} className="card group block p-4 transition hover:-translate-y-0.5 hover:shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
              <div className="flex items-center gap-3">
                <ClientLogo client={c} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold group-hover:text-indigo-600 dark:group-hover:text-indigo-300">{c.name}</p>
                  <p className="text-xs text-slate-500">{[c.defaultCurrency, c.createdAt && `since ${fmtDate(c.createdAt.slice(0, 10))}`].filter(Boolean).join(' · ')}</p>
                </div>
                {c.restricted && <RestrictedTag />}
                {c.activePoCount > 0
                  ? <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300">Active</span>
                  : <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-800">{c.poCount ? 'No active PO' : 'No POs yet'}</span>}
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                {[['Projects', c.projectCount], ['POs', c.poCount], ['SPOCs', c.spocNames.length]].map(([l, v]) => (
                  <div key={l}><p className="text-lg font-semibold tabular-nums">{v}</p><p className="text-[11px] uppercase tracking-wide text-slate-500">{l}</p></div>
                ))}
              </div>
              <p className="mt-3 truncate text-xs text-slate-500">
                {c.projectNames.length ? c.projectNames.slice(0, 5).join(' · ') + (c.projectNames.length > 5 ? ` · +${c.projectNames.length - 5} more` : '') : 'No projects yet: open it and add one'}
              </p>
            </Link>
          ))}
          {can.projects && !q && (
            <button type="button" onClick={() => setCreating(true)}
              className="grid min-h-[170px] place-items-center rounded-2xl border-2 border-dashed border-slate-300 text-slate-500 transition hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:hover:text-indigo-300">
              <span className="text-center"><Plus className="mx-auto h-6 w-6" /><b className="mt-1 block">New client</b><span className="text-xs">Name, colour, currency</span></span>
            </button>
          )}
        </div>
      )}

      <ClientModal open={creating} onClose={() => setCreating(false)} onSaved={(c) => { refresh(); navigate(`/clients/${c.id}`) }} />
    </div>
  )
}
