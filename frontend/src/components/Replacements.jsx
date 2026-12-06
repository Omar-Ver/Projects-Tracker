// Who replaced whom, on an employee's profile: the whole chain (who they replaced, who that person replaced, and who
// replaced them), plus recording or removing who they replace. A replacement closes the leaver's vacancy.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, Check, Search, Unlink, UserCheck, Users } from 'lucide-react'
import { api, errorText, qs } from '../api'
import { useToast } from '../context'
import { fmtDate } from '../format'
import { ConfirmDialog, Field, Modal, Spinner, StatusBadge } from './ui'

export function ReplacementSection({ emp, canEdit, onChanged }) {
  const toast = useToast()
  const [picking, setPicking] = useState(false)
  const [unlinking, setUnlinking] = useState(false)
  const [busy, setBusy] = useState(false)
  const chain = emp.replacementChain || []
  const at = chain.findIndex((s) => s.self)
  const before = at > 0 ? chain[at - 1] : null      // the person they replaced
  const after = at >= 0 && at < chain.length - 1 ? chain[at + 1] : null   // who replaced them
  const unlink = async () => {
    setBusy(true)
    try {
      await api.put(`/api/employees/${emp.id}/replaces`, { leaverId: null })
      toast.success('Replacement removed', `${emp.fullName} is no longer recorded as replacing ${before.fullName}; their vacancy is open again.`)
      setUnlinking(false); onChanged()
    } catch (e) { toast.error('Could not remove it', errorText(e)) } finally { setBusy(false) }
  }
  return (
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold"><Users className="h-4 w-4 text-indigo-500" />Replacement history</h2>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setPicking(true)}><UserCheck className="h-3.5 w-3.5" />{before ? 'Change who they replace' : 'Record who they replace'}</button>
            {before && <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setUnlinking(true)}><Unlink className="h-3.5 w-3.5" />Remove</button>}
          </div>
        )}
      </div>
      {chain.length === 0 ? (
        <p className="text-sm text-slate-500">Not recorded as replacing anyone, and not replaced by anyone.</p>
      ) : (
        <>
          <dl className="mb-4 grid gap-2 text-sm sm:grid-cols-2">
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/50">
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Replacing</dt>
              <dd>{before ? <PersonLink s={before} /> : <span className="text-slate-500">Nobody</span>}</dd>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/50">
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">Replaced by</dt>
              <dd>{after ? <PersonLink s={after} /> : <span className="text-slate-500">Nobody yet</span>}</dd>
            </div>
          </dl>
          <ol className="space-y-1">
            {chain.map((s, i) => (
              <li key={s.employeePk}>
                {i > 0 && (
                  <p className="flex items-center gap-1.5 py-1 pl-3 text-xs text-slate-500">
                    <ArrowDown className="h-3.5 w-3.5" />replaced{s.replacedOn ? ` on ${fmtDate(s.replacedOn)}` : ''}{s.vacancyId ? ` · vacancy #${s.vacancyId}` : ''}
                  </p>
                )}
                <div className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${s.self ? 'bg-indigo-50 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-500/10 dark:ring-indigo-400/30' : 'bg-slate-50 dark:bg-slate-800/40'}`}>
                  {s.self ? <b>{s.fullName}</b> : <Link to={`/employees/${s.employeePk}`} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">{s.fullName}</Link>}
                  <span className="font-mono text-xs text-slate-500">{s.employeeId}</span>
                  <StatusBadge status={s.status} />
                  {s.lastWorkingDay && <span className="text-xs text-slate-500">last day {fmtDate(s.lastWorkingDay)}</span>}
                  {s.self && <span className="ml-auto text-[11px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-300">this profile</span>}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
      {picking && <ReplacesModal emp={emp} onClose={() => setPicking(false)} onSaved={() => { setPicking(false); onChanged() }} />}
      <ConfirmDialog open={unlinking} onClose={() => setUnlinking(false)} onConfirm={unlink} busy={busy} title="Remove the replacement link?" confirmLabel="Remove">
        {before && <p>{emp.fullName} is no longer recorded as replacing <b>{before.fullName}</b>. {before.fullName}'s replacement vacancy opens again, so the position shows as still to fill.</p>}
      </ConfirmDialog>
    </section>
  )
}

function PersonLink({ s }) {
  return <><Link to={`/employees/${s.employeePk}`} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">{s.fullName}</Link> <span className="font-mono text-xs text-slate-500">{s.employeeId}</span></>
}

/** Pick who this person replaces: people on their line, or leaving / gone and not replaced yet. */
function ReplacesModal({ emp, onClose, onSaved }) {
  const toast = useToast()
  const [list, setList] = useState(null)
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState(null)
  const [lwd, setLwd] = useState('')
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.get('/api/employees/replacement-candidates' + qs({ lineItemId: emp.currentAssignment?.lineItemId, forEmployee: emp.id }))
      .then(setList).catch(() => setList([]))
  }, [emp.id, emp.currentAssignment?.lineItemId])
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (list || []).filter((c) => !n || [c.fullName, c.employeeId, c.role, c.poNumber, c.projectName].some((v) => v && v.toLowerCase().includes(n)))
  }, [list, q])
  const save = async () => {
    setBusy(true); setErrors({})
    try {
      await api.put(`/api/employees/${emp.id}/replaces`, { leaverId: picked.employeePk, leaverLastWorkingDay: picked.status === 'HIRED' ? lwd || null : null })
      toast.success('Replacement recorded', `${emp.fullName} replaces ${picked.fullName}${picked.openVacancyId ? `; vacancy #${picked.openVacancyId} is closed` : ''}.`)
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not record it', errorText(e)) } finally { setBusy(false) }
  }
  const ready = picked && (picked.status !== 'HIRED' || lwd)
  return (
    <Modal open onClose={onClose} title={`Who does ${emp.fullName} replace?`} width="max-w-2xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!ready || busy} onClick={save}>{busy ? <Spinner className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}Record replacement</button></>}>
      <div className="space-y-4 text-sm">
        <p className="text-slate-600 dark:text-slate-400">People on {emp.fullName}'s line now, and anyone leaving or gone in the last year who hasn't been replaced yet.
          The person's open replacement vacancy is closed (filled by {emp.fullName}), and both profiles show the link.</p>
        {picked ? (
          <div className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 dark:border-indigo-400/30 dark:bg-indigo-500/10">
            <Check className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-300" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{picked.fullName} <span className="font-mono text-xs font-normal">{picked.employeeId}</span></span>
              <span className="block text-xs text-slate-500">{candidateLine(picked)}</span>
            </span>
            <button className="btn-ghost shrink-0 px-2 py-1 text-xs" onClick={() => { setPicked(null); setLwd('') }}>Change</button>
          </div>
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" placeholder="Search name, HR code, role, PO or project…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
            </div>
            {!list ? <div className="flex justify-center p-4"><Spinner /></div> : (
              <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                {shown.map((c) => (
                  <li key={c.employeePk}>
                    <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-indigo-50 dark:hover:bg-white/5" onClick={() => setPicked(c)}>
                      <span className="w-20 shrink-0 font-mono text-xs font-semibold">{c.employeeId}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{c.fullName}{c.onThisLine && <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-700 dark:bg-sky-500/20 dark:text-sky-200">same line</span>}</span>
                        <span className="block truncate text-xs text-slate-500">{candidateLine(c)}</span>
                      </span>
                    </button>
                  </li>
                ))}
                {shown.length === 0 && <li className="p-4 text-center text-slate-500">Nobody to replace{q ? ' matches' : ''}.</li>}
              </ul>
            )}
          </>
        )}
        {picked?.status === 'HIRED' && (
          <Field label={`${picked.fullName}'s last working day`} required error={errors.replacedLastWorkingDay} hint="They are still working: this records their resignation, with this person as the replacement.">
            <input type="date" className="input sm:w-56" value={lwd} onChange={(e) => setLwd(e.target.value)} />
          </Field>
        )}
        {errors.leaverId && <p className="text-xs font-medium text-rose-600">{errors.leaverId}</p>}
      </div>
    </Modal>
  )
}

const candidateLine = (c) => [c.role, c.status.charAt(0) + c.status.slice(1).toLowerCase() + (c.lastWorkingDay ? `, last day ${fmtDate(c.lastWorkingDay)}` : ''),
  `${c.poNumber} line ${c.lineNumber}`, c.openVacancyId ? `open vacancy #${c.openVacancyId}` : 'no open vacancy'].filter(Boolean).join(' · ')
