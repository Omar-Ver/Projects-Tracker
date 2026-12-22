// When each profile field was last changed. Fields still as they were first entered have no date, so nothing shows.
import { History, IdCard } from 'lucide-react'
import { fmtDate, fmtDateTime } from '../format'

/** Readable names of the stored fields. */
export const FIELD_LABELS = {
  employeeId: 'HR code', fullName: 'Full name', shortName: 'Short name', email: 'Email', workEmail: 'Work e-mail', phone: 'Phone',
  role: 'Title / role', team: 'Team', recruiter: 'Recruiter', seniority: 'Seniority', noticePeriod: 'Notice period', hireDate: 'Hire date',
  contractEndDate: 'Contract end', lastWorkingDay: 'Last working day', status: 'Status', monthlySalary: 'Current salary',
  positionBudget: 'Position budget', resignedOn: 'Resignation date', resignationReason: 'Resignation reason',
  skills: 'Skills', experienceYears: 'Experience', notes: 'Notes', linkedin: 'LinkedIn profile', pictureAt: 'Picture',
}
const label = (f) => FIELD_LABELS[f] || f.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())

/** List from the server → { field: { at, by } }. */
export const byField = (list) => Object.fromEntries((list || []).map((u) => [u.field, u]))

/** Small teal tag next to a field: "Updated 8 Dec 2026", with who and when in full on hover. */
export function UpdatedTag({ u, className = '' }) {
  if (!u) return null
  return (
    <span title={`Last updated ${fmtDateTime(u.at)} by ${u.by}${u.onBehalfOf ? ` on behalf of ${u.onBehalfOf}` : ''}`}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-teal-700 ring-1 ring-inset ring-teal-600/20 dark:bg-teal-400/10 dark:text-teal-300 dark:ring-teal-400/25 ${className}`}>
      <History className="h-3 w-3" />Updated {fmtDate(u.at.slice(0, 10))}
    </span>
  )
}

/** The profile's change log at a glance: each changed field once, newest first. Hidden while nothing was changed. */
export function ProfileUpdates({ list }) {
  if (!list?.length) return null
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center gap-2 border-b border-teal-100 bg-gradient-to-r from-teal-50 to-transparent px-5 py-3 dark:border-teal-400/15 dark:from-teal-400/10">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-teal-600 text-white shadow-sm"><History className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Profile updates</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">Fields changed since they were first entered</p>
        </div>
        <span className="rounded-full bg-teal-600/10 px-2 py-0.5 text-xs font-semibold text-teal-700 dark:text-teal-300">{list.length}</span>
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {list.map((u) => (
          <li key={u.field} className="flex items-center gap-3 border-l-2 border-teal-500 px-5 py-2.5">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{label(u.field)}</span>
            <span className="text-right text-xs text-slate-500 dark:text-slate-400" title={fmtDateTime(u.at)}>
              <span className="font-semibold text-teal-700 dark:text-teal-300">{fmtDate(u.at.slice(0, 10))}</span>
              <span className="block">by {u.by}</span>
              {u.onBehalfOf && <span className="block text-violet-700 dark:text-violet-300">on behalf of {u.onBehalfOf}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The HR code as an ID tag; amber while it's a temporary ID made by the system. */
export function HrCode({ code, temporary = false, className = '' }) {
  const tone = temporary
    ? 'bg-amber-50 text-amber-800 ring-amber-600/25 dark:bg-amber-400/10 dark:text-amber-300 dark:ring-amber-400/30'
    : 'bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-[#5865f2]/30 dark:text-[#c9cdfb] dark:ring-0 dark:hover:bg-[#5865f2] dark:hover:text-white'
  return (
    <span title={temporary ? 'Temporary Employee ID made by the system' : 'HR code'}
      className={`inline-flex items-center overflow-hidden rounded-md text-xs font-semibold ring-1 ring-inset transition-colors ${tone} ${className}`}>
      <span className={`flex items-center gap-1 px-1.5 py-0.5 text-[10px] uppercase tracking-wider ${temporary ? 'bg-amber-500/15' : 'bg-indigo-600 text-white dark:bg-[#5865f2]/50'}`}>
        <IdCard className="h-3 w-3" />{temporary ? 'Temp ID' : 'HR'}
      </span>
      <span className="px-2 py-0.5 font-mono tracking-wide">{code}</span>
    </span>
  )
}
