// Teams: a free-text label on people and vacant positions. These helpers suggest the names already in use
// (so the same team isn't typed three ways) and give every list the same team filter.
import { useEffect, useState } from 'react'
import { ChevronDown, UsersRound } from 'lucide-react'
import { api } from '../api'
import { useSystem } from '../context'

/** Team names in use (people and positions), sorted. */
export function useTeams() {
  const { version } = useSystem()
  const [teams, setTeams] = useState([])
  useEffect(() => { api.get('/api/teams').then(setTeams).catch(() => setTeams([])) }, [version])
  return teams
}

/** A text box that suggests the existing teams; a new name can still be typed. */
export function TeamInput({ value, onChange, className = 'input', id = 'team-names', ...rest }) {
  const teams = useTeams()
  return (
    <>
      <input className={className} list={id} maxLength={100} value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="e.g. Frontend" {...rest} />
      <datalist id={id}>{teams.map((t) => <option key={t} value={t} />)}</datalist>
    </>
  )
}

export const NO_TEAM = '__none__'

/** "All teams" / each team / "No team" drop-down. */
// className sizes the box (e.g. "w-full md:w-56"); the arrow is drawn here so it sits inside the field
// in both themes, and color-scheme gives the opened list the dark theme too.
export function TeamFilter({ value, onChange, teams, noTeam = true, className = 'w-full md:w-48' }) {
  return (
    <div className={`relative shrink-0 ${className}`}>
      <UsersRound className={`pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${value ? 'text-indigo-500 dark:text-cyan-400' : 'text-slate-400'}`} />
      <select className={`input cursor-pointer appearance-none truncate pl-9 pr-9 dark:[color-scheme:dark] ${value ? 'border-indigo-400 font-medium dark:border-cyan-400/50' : ''}`}
        value={value} onChange={(e) => onChange(e.target.value)} aria-label="Team" title={value ? `Team: ${value === NO_TEAM ? 'No team' : value}` : 'Filter by team'}>
        <option value="">All teams</option>
        {teams.map((t) => <option key={t} value={t}>{t}</option>)}
        {noTeam && <option value={NO_TEAM}>No team</option>}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    </div>
  )
}

/** Whether a record's team matches the filter value (case-insensitive). */
export const teamMatches = (team, filter) => !filter
  || (filter === NO_TEAM ? !team?.trim() : (team || '').trim().toLowerCase() === filter.toLowerCase())
