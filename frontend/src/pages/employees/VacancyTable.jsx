import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { SeniorityBadge } from '../../components/Seniority'
import { Search, Users, UserPlus, Briefcase, Ban, Link2, Plus, Pause, Play, Trash2 } from 'lucide-react'
import { api, errorText } from '../../api'
import { useAuth, useSystem, useToast } from '../../context'
import { fmtDate, money, matchesPosId, posId } from '../../format'
import { ActionMenu, Empty, Pager, StatusBadge, useDebounced, useKept, usePaged, TableSkeleton } from '../../components/ui'
import { AssignPoModal, PoMissingBadge, PositionModal } from '../../components/Positions'
import { PositionBudget } from '../../components/PositionBudget'
import { ExcelExportButton } from '../../components/ExcelExport'
import { CancelVacancyModal, DeleteVacancyDialog, HoldVacancyModal, VacancyLinksModal } from '../../components/VacancyEdit'
import { NO_TEAM, TeamFilter, TeamInput, teamMatches } from '../../components/Teams'
import { sortRows, SortPicker, SortHeader, PositionFilter, facetRows, facetOptions, positionMatches, PersonLink } from './listTools'
import { ClearText, FilterBar, FilterField, FilterGroup, someOf } from './FilterBar'
import { ClientFilter, clientMatches, useClients } from '../../components/Clients'

export const days = (n) => `${n ?? 0} day${n === 1 ? '' : 's'}`

// An open position is either a new slot (vacant) or a replacement for someone leaving or gone.
// Filled positions aren't listed (the person is under Employees: waiting to join, then hired), except ones still waiting for their PO.
export const VACANCY_STATUSES = [['VACANT', 'Vacant', 'bg-sky-500'], ['REPLACEMENT', 'Replacement', 'bg-amber-500'], ['ON_HOLD', 'On hold', 'bg-violet-500'], ['CANCELLED', 'Cancelled', 'bg-slate-400']]

export const VACANCY_STATUS_ORDER = { VACANT: 0, REPLACEMENT: 1, ON_HOLD: 2, CANCELLED: 3, FILLED: 4 }

export const positionKind = (v) => (v.status === 'OPEN' ? (v.vacatedById || v.vacatedByEmployeeId ? 'REPLACEMENT' : 'VACANT') : v.status)

// The search box can look in one detail only
const SEARCH_FIELDS = [
  { key: '', label: 'All fields' },
  { key: 'id', label: 'Position ID' },
  { key: 'role', label: 'Role', get: (v) => [v.role] },
  { key: 'po', label: 'PO number', get: (v) => [v.poNumber] },
  { key: 'project', label: 'Project', get: (v) => [v.projectName] },
  { key: 'team', label: 'Team', get: (v) => [v.team] },
  { key: 'person', label: 'Person', get: (v) => [v.vacatedByEmployeeId, v.vacatedByName, v.filledByEmployeeId, v.filledByName] },
]

export const VACANCY_SORTS = [
  { key: 'id', label: 'Position ID', get: (v) => v.id, type: 'number' },
  { key: 'role', label: 'Position', get: (v) => v.role?.trim(), type: 'text' },
  { key: 'project', label: 'Project', get: (v) => v.projectName, type: 'text' },
  { key: 'team', label: 'Team', get: (v) => v.team?.trim(), type: 'text' },
  { key: 'rate', label: 'Rate', get: (v) => (v.monthlyRate == null ? null : Number(v.monthlyRate)), type: 'number' },
  { key: 'opened', label: 'Opened', get: (v) => v.openedOn, type: 'date' },
  { key: 'status', label: 'Status', get: (v) => VACANCY_STATUS_ORDER[positionKind(v)], type: 'order' },
]

export function VacancyTable() {
  const { version, refresh } = useSystem()
  const { can } = useAuth()
  const toast = useToast()
  // one status or several; nothing ticked = all of them
  const [statuses, setStatuses] = useKept('vac.statuses', [])
  const [positions, setPositions] = useKept('vac.positions', [])
  const [sort, setSort] = useKept('vac.sort', '')
  const [q, setQ] = useKept('vac.q', '')
  const [field, setField] = useKept('vac.field', '')
  // opened from the quick search (Ctrl+K) on one position
  const [params, setParams] = useSearchParams()
  const wanted = params.get('position')
  useEffect(() => {
    if (!wanted) return
    setField('id'); setQ(wanted); setStatuses([]); setPositions([]); setClient(''); setProject(''); setTeam('')
    setParams({}, { replace: true })
  }, [wanted]) // eslint-disable-line react-hooks/exhaustive-deps
  const [project, setProject] = useKept('vac.project', '')
  const clientsInfo = useClients()
  const [client, setClient] = useKept('vac.client', '')   // '' all, 'none', or a client id
  const [team, setTeam] = useKept('vac.team', '')
  const dq = useDebounced(q, 200)
  const [all, setAll] = useState(null)
  // an ID finds its position whatever became of it, so filled ones are looked at too
  const byId = field === 'id' && !!dq.trim()
  const rows = useMemo(() => all && (byId ? all : all.filter((v) => v.status !== 'FILLED')), [all, byId])
  const [assigning, setAssigning] = useState(null)
  const [opening, setOpening] = useState(false)
  // rows ticked for an Excel export (only for users given "Excel exports")
  const [picked, setPicked] = useState(() => new Map())
  const pick = (v) => setPicked((m) => { const n = new Map(m); n.has(v.id) ? n.delete(v.id) : n.set(v.id, v); return n })

  useEffect(() => {
    // every status at once: the status chips filter here, so ticking more never waits for the server
    api.get('/api/vacancies').then(setAll).catch(() => setAll([]))
  }, [version])

  // the filters narrow each other: each one (status chips included) lists only what all the others leave, so ticking
  // "Vacant" offers only projects, teams and positions that have a vacant one, and combining them narrows further.
  // Same search as for employees: role, recruiting notes, PO, line, project, who it replaces or who filled it, position ID
  const tests = useMemo(() => {
    const needle = dq.trim().toLowerCase()
    const one = SEARCH_FIELDS.find((f) => f.key === field)?.get
    return {
      search: (v) => !needle || (field === 'id' ? matchesPosId(v.id, needle) : (one ? one(v) : [
        v.role, v.team, v.notes, v.poNumber, `l${v.lineNumber}`, v.lineDescription, v.projectName,
        v.vacatedByEmployeeId, v.vacatedByName, v.filledByEmployeeId, v.filledByName, posId(v.id), `#${v.id}`,
      ]).some((x) => x && String(x).toLowerCase().includes(needle))),
      status: (v) => !statuses.length || statuses.includes(positionKind(v)),
      client: (v) => clientMatches(client, clientsInfo.clientOf(v.projectId)),
      project: (v) => !project || v.projectName === project,
      team: (v) => teamMatches(v.team, team),
      position: (v) => positionMatches(v.role, positions),
    }
  }, [dq, field, statuses, client, clientsInfo, project, team, positions])
  // the chips count what the other filters leave, so the numbers always add up to what you'd see
  const matching = useMemo(() => facetRows(rows, tests, 'status'), [rows, tests])
  const counts = useMemo(() => Object.fromEntries(VACANCY_STATUSES.map(([k]) => [k, matching.filter((v) => positionKind(v) === k).length])), [matching])
  const shown = useMemo(() => sortRows(facetRows(rows, tests), VACANCY_SORTS, sort), [rows, tests, sort])
  const paged = usePaged(shown, 'vacancies', JSON.stringify([dq, field, statuses, positions, client, project, team, sort]))
  const projects = useMemo(() => facetOptions(facetRows(rows, tests, 'project').map((v) => v.projectName), project), [rows, tests, project])
  const teamRows = useMemo(() => facetRows(rows, tests, 'team'), [rows, tests])
  const teamChoices = useMemo(() => facetOptions(teamRows.map((v) => v.team), team, NO_TEAM), [teamRows, team])
  const positionRows = useMemo(() => facetRows(rows, tests, 'position'), [rows, tests])
  const active = [
    client && { key: 'client', label: 'Client', value: clientsInfo.byId.get(String(client))?.name || '…', clear: () => { setClient(''); setProject('') } },
    project && { key: 'project', label: 'Project', value: project, clear: () => setProject('') },
    team && { key: 'team', label: 'Team', value: team === NO_TEAM ? 'No team' : team, clear: () => setTeam('') },
    positions.length > 0 && { key: 'positions', label: 'Position', value: someOf(positions), clear: () => setPositions([]) },
  ].filter(Boolean)
  const clearFilters = () => { setClient(''); setProject(''); setTeam(''); setPositions([]) }
  const clearAll = () => { setQ(''); setField(''); setStatuses([]); clearFilters() }

  // the team of a position: set or changed in place
  const [teamEdit, setTeamEdit] = useState(null) // { id, value }
  const saveTeam = async () => {
    try {
      await api.put(`/api/vacancies/${teamEdit.id}/team`, { team: teamEdit.value.trim() || null })
      toast.success('Team saved', `${posId(teamEdit.id)}: ${teamEdit.value.trim() || 'no team'}`)
      setTeamEdit(null); refresh()
    } catch (e) { toast.error('Could not save the team', errorText(e)) }
  }

  // cancelling asks for the reason; "Replacing / filled by" links the vacancy to the people involved
  const [cancelling, setCancelling] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [linking, setLinking] = useState(null)
  const canLink = can.vacancyLinks
  const navigate = useNavigate()
  const VacancyActions = ({ v }) => {
    const open = v.status === 'OPEN', held = v.status === 'ON_HOLD'
    const fillPath = `/add?vacancy=${v.id}`
    let main = null
    if (held && can.po.positions) main = <button onClick={() => resume(v)} disabled={resuming === v.id} className="btn-primary px-2 py-1 text-xs" title="Open it again"><Play className="h-3.5 w-3.5" />Resume</button>
    else if (v.status === 'FILLED' && v.poMissing && can.po.assign) main = <button onClick={() => setAssigning(v)} className="btn-primary px-2 py-1 text-xs" title="Hired before the PO arrived: put the position and the person on its PO line"><Link2 className="h-3.5 w-3.5" />Assign PO</button>
    else if (open && canLink && v.poMissing && can.po.assign) main = <button onClick={() => setAssigning(v)} className="btn-primary px-2 py-1 text-xs" title="Put this position on its PO line"><Link2 className="h-3.5 w-3.5" />Assign PO</button>
    else if (open && canLink && !v.poMissing && can.emp.fill) main = <Link to={fillPath} className="btn-primary px-2 py-1 text-xs" title="Onboard someone into this vacancy"><UserPlus className="h-3.5 w-3.5" />Fill</Link>
    const more = [
      open && can.po.positions && { label: 'Hold', icon: Pause, title: "Pause recruiting: the slot is kept but it can't be filled", onClick: () => setHolding(v) },
      open && canLink && v.poMissing && can.hireWithoutPo && can.emp.fill && { label: 'Fill without PO', icon: UserPlus, title: 'Onboard someone now; put them on a PO line once the PO arrives', to: fillPath, onClick: () => navigate(fillPath) },
      v.status !== 'CANCELLED' && canLink && { label: 'Replacing / filled by', icon: Users, title: 'Set who this vacancy replaces and who filled it', onClick: () => setLinking(v) },
      (open || held) && can.po.positions && { label: 'Cancel vacancy', icon: Ban, title: 'Cancel this vacancy', danger: true, onClick: () => setCancelling(v) },
      (open || held) && can.deletePositions && { label: 'Delete position', icon: Trash2, title: 'Remove this position for good', danger: true, onClick: () => setDeleting(v) },
    ].filter(Boolean)
    if (!main && !more.length) return null
    return <div className="mt-2 flex flex-wrap items-center gap-1.5">{main}<ActionMenu items={more} label="More actions for this position" /></div>
  }
  // on hold: the slot is kept but it can't be filled; resuming opens it again (the held days are added up)
  const [holding, setHolding] = useState(null)
  const [resuming, setResuming] = useState(null)
  const resume = async (v) => {
    setResuming(v.id)
    try {
      const r = await api.post(`/api/vacancies/${v.id}/resume`)
      toast.success('Vacancy open again', `${posId(v.id)}: ${r.daysOnHold} day${r.daysOnHold === 1 ? '' : 's'} on hold in all`)
      refresh()
    } catch (e) { toast.error('Could not resume', errorText(e)) } finally { setResuming(null) }
  }

  return (
    <div className="card">
      <FilterBar tabs={VACANCY_STATUSES.map(([key, label, dot]) => ({ key, label, dot, count: rows ? counts[key] : undefined }))} total={rows ? matching.length : undefined}
        statuses={statuses} onStatuses={setStatuses} active={active} onClear={clearFilters} searching={!!q} onReset={clearAll}
        sort={<SortPicker value={sort} onChange={setSort} sorts={VACANCY_SORTS} />}
        action={can.po.positions && <button className="btn-primary w-full shrink-0 justify-center whitespace-nowrap md:w-auto" onClick={() => setOpening(true)}><Plus className="h-4 w-4" />Open position</button>}
        search={(
          <div className="flex overflow-hidden rounded-lg border border-slate-300 bg-white transition focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20 dark:rounded-xl dark:border-transparent dark:bg-[#1e1f22]">
            <select className="input !w-32 shrink-0 !rounded-none !border-0 !bg-transparent !ring-0 text-slate-500 dark:text-slate-400" value={field} onChange={(e) => setField(e.target.value)} aria-label="Search in">
              {SEARCH_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
            <div className="relative min-w-0 flex-1 border-l border-slate-200 dark:border-white/10">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input !rounded-none !border-0 !bg-transparent !ring-0 pl-9 pr-9" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search positions"
                placeholder={field === 'id' ? 'POS-0063, or several with commas…' : field ? `Search by ${SEARCH_FIELDS.find((f) => f.key === field)?.label}…` : 'Search ID, role, PO, person…'} />
              <ClearText value={q} onClear={() => setQ('')} />
            </div>
          </div>
        )}>
        <FilterGroup title="Where it is">
          {(clientsInfo.list.length > 1 || client) && <FilterField label="Client"><ClientFilter value={client} onChange={(v) => { setClient(v); setProject('') }} clients={clientsInfo.list} className="w-full" /></FilterField>}
          <FilterField label="Project">
            <select className="input" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
              <option value="">All projects</option>{projects.map((p) => <option key={p}>{p}</option>)}
            </select>
          </FilterField>
          <FilterField label="Team"><TeamFilter value={team} onChange={setTeam} teams={teamChoices} noTeam={team === NO_TEAM || teamRows.some((v) => !v.team?.trim())} className="w-full" /></FilterField>
        </FilterGroup>
        <FilterGroup title="The position">
          <FilterField label="Position"><PositionFilter rows={positionRows} value={positions} onChange={setPositions} /></FilterField>
        </FilterGroup>
      </FilterBar>
      <div className="overflow-hidden rounded-b-2xl">
      {rows && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
          <span>{shown.length} of {rows.length} positions</span>
          {can.exportExcel && shown.length > 0 && (
            <button type="button" className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              onClick={() => setPicked(shown.every((v) => picked.has(v.id)) ? new Map() : new Map(shown.map((v) => [v.id, v])))}>
              {shown.every((v) => picked.has(v.id)) ? 'Unselect all' : 'Select all shown'}
            </button>
          )}
          {picked.size > 0 && <>
            <span className="font-semibold text-indigo-700 dark:text-indigo-300">{picked.size} selected</span>
            <button type="button" className="underline underline-offset-2" onClick={() => setPicked(new Map())}>clear</button>
            <ExcelExportButton key={picked.size} className="btn-secondary px-2 py-1 text-xs" label={`Export ${picked.size} to Excel`} source="VACANCIES"
              selected={[...picked.values()].map((v) => ({ id: v.id, label: `${posId(v.id)} · ${v.role}` }))} />
          </>}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="table-stack w-full min-w-[44rem] table-fixed divide-y divide-slate-200 lg:min-w-0 dark:divide-slate-800">
          <colgroup>
            <col className="w-[30%] md:w-[26%]" /><col className="w-[28%] md:w-[24%]" /><col className="w-[20%] md:w-[16%]" /><col className="hidden md:table-column md:w-[18%]" /><col className="w-[22%] md:w-[16%]" />
          </colgroup>
          <thead><tr>
            <SortHeader k="role" sort={sort} onSort={setSort} sorts={VACANCY_SORTS} className="whitespace-normal">Role</SortHeader>
            <SortHeader k="project" sort={sort} onSort={setSort} sorts={VACANCY_SORTS} className="whitespace-normal">PO / project</SortHeader>
            <SortHeader k="rate" sort={sort} onSort={setSort} sorts={VACANCY_SORTS} className="whitespace-normal text-right">{can.see.unitPrice ? 'Rate / budget' : 'Budget'}</SortHeader>
            <th className="th hidden whitespace-normal md:table-cell">Replacing / filled by</th>
            <SortHeader k="opened" sort={sort} onSort={setSort} sorts={VACANCY_SORTS} className="whitespace-normal">Status / opened</SortHeader>
          </tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(paged.pageRows || []).map((v) => (
              <tr key={v.id} className="align-top hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="px-4 py-3 text-sm">
                  <p className="break-words font-semibold">
                    {can.exportExcel && <input type="checkbox" className="mr-2 h-4 w-4 cursor-pointer align-[-2px] accent-indigo-600" checked={picked.has(v.id)}
                      onChange={() => pick(v)} aria-label={`Select vacancy ${posId(v.id)}`} />}
                    {v.role} <SeniorityBadge value={v.seniority} className="ml-1 align-middle" /></p>
                  <p className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400">{posId(v.id)}</p>
                  {teamEdit?.id === v.id ? (
                    <div className="mt-1 flex items-center gap-1">
                      <TeamInput className="input h-7 px-2 py-0.5 text-xs" value={teamEdit.value} autoFocus id={`team-names-${v.id}`}
                        onChange={(val) => setTeamEdit({ id: v.id, value: val })}
                        onKeyDown={(e) => { if (e.key === 'Enter') saveTeam(); if (e.key === 'Escape') setTeamEdit(null) }} />
                      <button className="btn-primary px-2 py-0.5 text-xs" onClick={saveTeam}>Save</button>
                      <button className="btn-secondary px-2 py-0.5 text-xs" onClick={() => setTeamEdit(null)}>Cancel</button>
                    </div>
                  ) : (
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                      {v.team ? <span className="chip">{v.team}</span> : <span className="text-slate-400">No team</span>}
                      {can.teams && <button className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400" onClick={() => setTeamEdit({ id: v.id, value: v.team || '' })}>
                        {v.team ? 'Change' : 'Set team'}</button>}
                    </p>
                  )}
                  {v.notes && <p className="break-words text-xs text-slate-500">{v.notes}</p>}
                </td>
                <td className="px-4 py-3 text-sm">
                  {v.poMissing
                    ? <><PoMissingBadge /><p className="mt-1 text-xs text-slate-500 [overflow-wrap:anywhere]">{v.projectName}</p></>
                    : <><p className="font-medium">{v.poNumber} · L{v.lineNumber}</p><p className="text-xs text-slate-500 [overflow-wrap:anywhere]">{v.projectName} · {v.lineDescription}</p></>}
                </td>
                <td className="px-4 py-3 text-right text-sm tabular-nums">{can.see.unitPrice && (v.monthlyRate != null ? money(v.monthlyRate, v.currency) : <span className="text-xs text-slate-500">No rate yet</span>)}<div><PositionBudget v={v} className="text-left md:text-right" /></div></td>
                <td className="hidden px-4 py-3 text-sm md:table-cell">
                  {v.vacatedByEmployeeId && <p className="break-words text-xs"><span className="text-slate-400">Replacing</span> <PersonLink id={v.vacatedById} name={v.vacatedByName} /> <span className="font-mono text-slate-400">{v.vacatedByEmployeeId}</span></p>}
                  {v.availableFrom && <p className="text-xs text-slate-500">from {fmtDate(v.availableFrom)}</p>}
                  {v.filledByEmployeeId && <p className="break-words text-xs"><span className="text-slate-400">Filled by</span> <PersonLink id={v.filledById} name={v.filledByName} /> <span className="font-mono text-slate-400">{v.filledByEmployeeId}</span> · {fmtDate(v.filledAt)}</p>}
                  {!v.vacatedByEmployeeId && !v.availableFrom && !v.filledByEmployeeId && <span className="text-slate-400">—</span>}
                </td>
                <td className="px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <StatusBadge status={v.status} title={v.status === 'ON_HOLD' && v.heldBy ? `Put on hold by ${v.heldBy}` : undefined} />
                  {/* how long it was open (holds left out) and how long it was on hold */}
                  <p className="text-xs tabular-nums text-slate-500" title={v.openedOn ? `Opened on ${fmtDate(v.openedOn)}` : undefined}>
                    Open {days(v.daysOpen)}{(v.daysOnHold > 0 || v.status === 'ON_HOLD') && <> · <span className="text-violet-700 dark:text-violet-300">on hold {days(v.daysOnHold)}</span></>}
                  </p>
                  </div>
                  {v.status === 'ON_HOLD' && (
                    <p className="mt-0.5 break-words text-xs text-slate-600 dark:text-slate-400">
                      <span className="text-slate-400">Since</span> {fmtDate(v.holdSince)}{v.holdReason && <> · {v.holdReason}</>}</p>
                  )}
                  {/* phones hide the "Replacing / filled by" column: show it here */}
                  <div className="mt-1 space-y-0.5 text-xs md:hidden">
                    {v.vacatedByName && <p className="break-words"><span className="text-slate-400">Replacing</span> <PersonLink id={v.vacatedById} name={v.vacatedByName} /></p>}
                    {v.filledByName && <p className="break-words"><span className="text-slate-400">Filled by</span> <PersonLink id={v.filledById} name={v.filledByName} /></p>}
                  </div>
                  {v.status === 'CANCELLED' && v.cancelReason && (
                    <p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-400" title={v.cancelledBy ? `Cancelled by ${v.cancelledBy}` : undefined}>
                      <span className="text-slate-400">Reason:</span> {v.cancelReason}</p>
                  )}
                  {VacancyActions({ v })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows && <TableSkeleton rows={8} cols={5} />}
        {rows && shown.length > 0 && <Pager paged={paged} noun="positions" className="border-t border-slate-200 px-4 py-3 dark:border-slate-800" />}
        {rows && shown.length === 0 && <Empty icon={Briefcase} title={rows.length ? "No matching vacancies" : "No vacancies"}>{rows.length ? "Change the search, project or status filter." : "Vacancies are created when a departing employee needs a replacement, or with Open position."}</Empty>}
      </div>
      </div>
      <PositionModal open={opening} onClose={() => setOpening(false)} />
      <AssignPoModal vacancy={assigning} onClose={() => setAssigning(null)} />
      <DeleteVacancyDialog vacancy={deleting} onClose={() => setDeleting(null)} />
      {cancelling && <CancelVacancyModal vacancy={cancelling} onClose={() => setCancelling(null)} onDone={() => { setCancelling(null); refresh() }} />}
      {holding && <HoldVacancyModal vacancy={holding} onClose={() => setHolding(null)} onDone={() => { setHolding(null); refresh() }} />}
      {linking && <VacancyLinksModal vacancy={linking} onClose={() => setLinking(null)} onDone={() => { setLinking(null); refresh() }} />}
    </div>
  )
}
