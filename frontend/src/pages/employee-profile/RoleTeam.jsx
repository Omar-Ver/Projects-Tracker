// The profile's Role & team card: the role as a headline, level and team under it, then experience and skills.
// Every "Updated" note belongs to one field and stays inside that field's own block.
import { IdCard, Users } from 'lucide-react'
import { SeniorityBadge } from '../../components/Seniority'
import { UpdatedTag } from '../../components/FieldUpdates'
import { QuickAdd, SeniorityPicker } from './fields'

/** A value with its own "Updated" note under it; never wider than the card, and the whole line while something is typed in it. */
function Block({ updated, children, className = '' }) {
  return (
    <div className={`flex min-w-0 max-w-full flex-col items-start justify-center gap-1.5 [&:has(input)]:w-full ${className}`}>
      {children}
      {updated && <UpdatedTag u={updated} className="max-w-full overflow-hidden whitespace-nowrap leading-4" />}
    </div>
  )
}

function Row({ label, updated, children }) {
  return (
    <div className="grid gap-x-3 gap-y-1 sm:grid-cols-[5.5rem_minmax(0,1fr)]">
      <dt className="text-[13px] leading-6 text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="min-w-0 text-sm leading-6 [overflow-wrap:anywhere]"><Block updated={updated}>{children}</Block></dd>
    </div>
  )
}

/** mayLevel / mayTeam / maySkills: what the user may fill in right here. */
export function RoleTeam({ emp, upd, mayLevel, mayTeam, maySkills, onSaved }) {
  const skills = (emp.skills || '').split(',').map((s) => s.trim()).filter(Boolean)
  const hasYears = emp.experienceYears != null
  const add = (field, label, button, extra) => <QuickAdd key={field} emp={emp} field={field} label={label} button={button} onSaved={onSaved} {...extra} />
  const addYears = (b) => add('experienceYears', 'years of experience', b, { type: 'number', placeholder: 'Years' })
  const addSkills = (b) => add('skills', 'skills', b, { placeholder: 'Comma-separated, e.g. Java, SQL' })
  // an emptied field keeps its line, so its "Updated" note stays with it; never-filled ones shrink to a button
  const yearsRow = hasYears || upd.experienceYears, skillsRow = skills.length > 0 || upd.skills
  const adds = [!yearsRow && maySkills && addYears('Experience'), !skillsRow && maySkills && addSkills('Skills')].filter(Boolean)
  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-500 dark:text-slate-400"><IdCard className="h-4 w-4 text-indigo-500" />Role & team</h2>
      <Block updated={upd.role} className="mt-2.5"><p className="max-w-full text-xl font-bold leading-snug [overflow-wrap:anywhere]">{emp.role || '—'}</p></Block>
      <div className="mt-3 flex flex-wrap items-start gap-x-2.5 gap-y-3">
        {mayLevel ? <Block updated={upd.seniority}><SeniorityPicker emp={emp} onSaved={onSaved} pill /></Block>
          : (emp.seniority || upd.seniority) && <Block updated={upd.seniority}><span className="inline-flex min-h-[2rem] items-center">{emp.seniority ? <SeniorityBadge value={emp.seniority} size="md" /> : 'No seniority'}</span></Block>}
        {(emp.team || upd.team || mayTeam) && (
          <Block updated={upd.team}>
            {emp.team || !mayTeam
              ? <span className="inline-flex min-h-[2rem] max-w-full items-center gap-1.5 rounded-2xl bg-slate-100 px-3 py-1 text-[13px] font-semibold dark:bg-white/[0.08]" title="Team"><Users className="h-3.5 w-3.5 shrink-0 text-slate-400" /><span className="min-w-0 [overflow-wrap:anywhere]">{emp.team || 'No team'}</span></span>
              : <div className="flex min-h-[2rem] w-full items-center">{add('team', 'team', 'Team')}</div>}
          </Block>
        )}
      </div>
      {(yearsRow || skillsRow || adds.length > 0) && (
        <div className="mt-4 space-y-3 border-t border-slate-200 pt-4 dark:border-white/10">
          {(yearsRow || skillsRow) && (
            <dl className="space-y-3">
              {yearsRow && <Row label="Experience" updated={upd.experienceYears}>{hasYears ? `${emp.experienceYears} year${Number(emp.experienceYears) === 1 ? '' : 's'}` : maySkills ? addYears() : '—'}</Row>}
              {skillsRow && <Row label="Skills" updated={upd.skills}>{skills.length
                ? <span className="flex max-w-full flex-wrap gap-1.5">{skills.map((s, i) => <span key={i} className="max-w-full rounded-md bg-slate-100 px-2 text-[13px] [overflow-wrap:anywhere] dark:bg-white/[0.08]">{s}</span>)}</span> : maySkills ? addSkills() : '—'}</Row>}
            </dl>
          )}
          {adds.length > 0 && <div className="flex flex-wrap items-start gap-2">{adds}</div>}
        </div>
      )}
    </section>
  )
}
