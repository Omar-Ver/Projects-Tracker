import { Link } from 'react-router-dom'
import { Briefcase, UserPlus } from 'lucide-react'
import { useAuth } from '../context'
import { fmtDate, posId } from '../format'
import { PoMissingBadge } from './Positions'

const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()

/**
 * The positions a SPOC looks after, with or without a PO: open and on-hold positions, plus people hired before
 * the PO arrived. A position on a PO belongs to that PO's SPOC; one without a PO yet belongs to its project's SPOC
 * (set on the project, or the SPOC of the project's POs).
 */
export function spocPositions(name, { vacancies, pos, projects }) {
  if (!name || !vacancies) return []
  const mine = (pos || []).filter((p) => same(p.spocName, name))
  const poNumbers = new Set(mine.map((p) => p.poNumber))
  const projectNames = new Set([...mine.map((p) => p.projectName), ...(projects || []).filter((p) => same(p.spocName, name)).map((p) => p.name)])
  return vacancies
    .filter((v) => v.status === 'OPEN' || v.status === 'ON_HOLD' || (v.status === 'FILLED' && v.poMissing))
    .filter((v) => (v.poNumber ? poNumbers.has(v.poNumber) : projectNames.has(v.projectName)))
    .sort((a, b) => (a.projectName || '').localeCompare(b.projectName || '') || (a.role || '').localeCompare(b.role || '') || a.id - b.id)
}

/** The list on a SPOC's profile. */
export function SpocPositionsList({ positions }) {
  const { can } = useAuth()
  const noPo = positions.filter((v) => v.poMissing).length
  return (
    <section className="card overflow-hidden lg:col-span-3">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-4 dark:border-slate-800">
        <h2 className="flex flex-1 items-center gap-2 font-semibold"><Briefcase className="h-4 w-4 text-indigo-500" />Positions
          <span className="font-normal text-slate-400">({positions.length}{noPo ? ` · ${noPo} without a PO yet` : ''})</span></h2>
      </div>
      {positions.length === 0 ? (
        <p className="p-4 text-sm text-slate-500">No open positions on this SPOC's projects.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {positions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{v.role}</span>
                  {v.team && <span className="chip">{v.team}</span>}
                  {v.poMissing && <PoMissingBadge />}
                  {v.status === 'ON_HOLD' && <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">On hold</span>}
                  {v.status === 'FILLED' && <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-xs font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">Hired: {v.filledByName}</span>}
                </span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  {v.projectName} · {posId(v.id)}{v.poNumber ? ` · ${v.poNumber} L${v.lineNumber}` : ''}{v.availableFrom ? ` · needed from ${fmtDate(v.availableFrom)}` : ''}
                </span>
              </span>
              {v.status === 'OPEN' && can.emp.fill && (!v.poMissing || can.hireWithoutPo) && (
                <Link to={`/add?vacancy=${v.id}`} className="btn-secondary px-2.5 py-1.5 text-xs"><UserPlus className="h-3.5 w-3.5" />{v.poMissing ? 'Fill without PO' : 'Fill'}</Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
