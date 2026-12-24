// Delegation: someone an administrator allowed to ("Delegate my permissions") lends some of their own permissions to
// another user for a period, e.g. while on leave. That user switches to "acting for" them from the strip under the top
// bar (or their profile); only then do they have those permissions, and everything they do is recorded as on the
// delegator's behalf. Outside the dates, once ended early, or if the delegator loses the permission, it stops by itself.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRightLeft, CalendarRange, Handshake, LogOut, Plus, UserCheck } from 'lucide-react'
import { api, errorText } from '../api'
import { every } from '../lib/every'
import { useAuth, useSystem, useToast } from '../context'
import { addDays, fmtDate, fmtDateTime } from '../format'
import { ConfirmDialog, Field, Modal, TableSkeleton, SectionSkeleton } from './ui'

const STATUS = {
  ACTIVE: { label: 'Active', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  UPCOMING: { label: 'Upcoming', cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  SUSPENDED: { label: 'On hold', cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-300', title: 'The person who gave it can no longer delegate (account disabled or permission taken away)' },
  ENDED: { label: 'Ended', cls: 'bg-slate-500/10 text-slate-600 dark:text-slate-300' },
  REVOKED: { label: 'Ended early', cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' },
}
const KIND_TITLES = { SECTION: 'Sections', FIELD: 'Sensitive fields', CHANGE: 'Changes', NOTIFY: 'Notifications' }

export function DelegationStatus({ d }) {
  const s = STATUS[d.status] || STATUS.ENDED
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.cls}`} title={s.title}>{s.label}</span>
}

/** "Recorded on behalf of …" next to an audit entry made while acting for someone. */
export function OnBehalf({ username, className = '' }) {
  if (!username) return null
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-violet-500/10 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:text-violet-300 ${className}`}
      title={`Done under a delegation from ${username}`}>
      <ArrowRightLeft className="h-3 w-3" />on behalf of {username}
    </span>
  )
}

/** The signed-in user's delegations (given and received), reloaded after any change, on focus and every minute. */
function useMine() {
  const { user } = useAuth()
  const { version } = useSystem()
  const [mine, setMine] = useState(null)
  const load = useCallback(() => (user ? api.get('/api/me/delegations').then(setMine).catch(() => {}) : Promise.resolve()), [user])
  useEffect(() => { load() }, [load, version])
  useEffect(() => {
    const stop = every(60000, load)
    window.addEventListener('focus', load)
    return () => { stop(); window.removeEventListener('focus', load) }
  }, [load])
  return [mine, setMine, load]
}

// set when the user switches (here or on the profile), so the strip does not report it as the delegation ending
let switchedByUser = false

/** Switching to / from acting for someone: the server keeps it on this sign-in; permissions and pages refresh. */
function useActing(setMine) {
  const { refresh: refreshAuth } = useAuth()
  const { refresh } = useSystem()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = async (fn, done) => {
    setBusy(true)
    try { const next = await fn(); switchedByUser = true; setMine(next); await refreshAuth(); refresh(); done?.() } catch (e) { toast.error('Could not switch', errorText(e)) } finally { setBusy(false) }
  }
  return {
    busy,
    start: (d) => run(() => api.post(`/api/me/acting-for/${d.id}`), () => toast.success(`Acting for ${d.delegator.fullName}`, 'What you do now is recorded on their behalf.')),
    stop: () => run(() => api.del('/api/me/acting-for'), () => toast.info('Back to your own permissions')),
  }
}

/** The strip under the top bar: "Act for …" when someone's delegation is running, or "Acting for … · Stop". */
export function ActingBar() {
  const [mine, setMine] = useMine()
  const { start, stop, busy } = useActing(setMine)
  const { refresh: refreshAuth } = useAuth()
  const { refresh } = useSystem()
  const toast = useToast()
  const was = useRef(null)
  // ended while acting (last day passed, ended early, permission taken away): say so and drop the lent permissions here too
  useEffect(() => {
    if (!mine) return
    if (was.current && !mine.actingFor && !switchedByUser) {
      toast.warning('The delegation ended', 'You are back to your own permissions.')
      refreshAuth(); refresh()
    }
    if (was.current !== mine.actingFor) switchedByUser = false
    was.current = mine.actingFor
  }, [mine]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!mine) return null
  const acting = mine.received.find((d) => d.id === mine.actingFor)
  if (acting) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-amber-300/60 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-100 sm:px-6" role="status">
        <UserCheck className="h-4 w-4 shrink-0" />
        <span>Acting for <b>{acting.delegator.fullName}</b> until {fmtDate(acting.endDate)}</span>
        <span className="text-xs opacity-80">Everything you do is recorded on their behalf.</span>
        <button className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-amber-400/60 px-2.5 py-1 text-xs font-semibold hover:bg-amber-100 disabled:opacity-50 dark:hover:bg-amber-500/20" disabled={busy} onClick={stop}>
          <LogOut className="h-3.5 w-3.5" />Stop acting
        </button>
      </div>
    )
  }
  const running = mine.received.filter((d) => d.status === 'ACTIVE' && d.effective.length)
  if (!running.length) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-cyan-300/50 bg-cyan-50 px-4 py-2 text-sm text-cyan-900 dark:border-cyan-400/15 dark:bg-cyan-500/[.07] dark:text-cyan-100 sm:px-6">
      <Handshake className="h-4 w-4 shrink-0" />
      <span>{running.length === 1 ? <><b>{running[0].delegator.fullName}</b> delegated some of their permissions to you until {fmtDate(running[0].endDate)}.</> : 'Some people delegated their permissions to you.'}</span>
      <span className="ml-auto flex flex-wrap gap-2">
        {running.map((d) => (
          <button key={d.id} className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-cyan-700 disabled:opacity-50" disabled={busy} onClick={() => start(d)}>
            <ArrowRightLeft className="h-3.5 w-3.5" />Act for {d.delegator.fullName.split(' ')[0]}
          </button>
        ))}
      </span>
    </div>
  )
}

function Permissions({ keys, labels, max = 4 }) {
  const [all, setAll] = useState(false)
  const shown = all ? keys : keys.slice(0, max)
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((k) => <span key={k} className="rounded bg-slate-500/10 px-1.5 py-0.5 text-[11px]">{labels?.[k] || k}</span>)}
      {keys.length > max && <button type="button" className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-cyan-300" onClick={() => setAll(!all)}>{all ? 'less' : `+${keys.length - max} more`}</button>}
    </span>
  )
}

/** One delegation as a row: who, when, what, status, and the action that fits. */
function Row({ d, other, labels, action, festive }) {
  const lost = d.status === 'ACTIVE' && d.effective.length < d.permissions.length
  return (
    <li className={`flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-start ${festive ? 'border-white/15' : 'border-slate-200 dark:border-slate-700'}`}>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{other.fullName}</span>
          <span className="text-xs opacity-70">@{other.username}</span>
          <DelegationStatus d={d} />
        </div>
        <p className="flex items-center gap-1.5 text-xs opacity-80"><CalendarRange className="h-3.5 w-3.5" />{fmtDate(d.startDate)} → {fmtDate(d.endDate)}{d.reason ? ` · ${d.reason}` : ''}</p>
        <Permissions keys={d.permissions} labels={labels} />
        {lost && <p className="text-xs text-amber-700 dark:text-amber-300">Some of these were taken from {d.delegator.fullName} since, so they no longer pass on.</p>}
        {d.revokedAt && <p className="text-xs opacity-70">Ended early {fmtDateTime(d.revokedAt)}{d.revokedBy ? ` by ${d.revokedBy}` : ''}</p>}
      </div>
      {action}
    </li>
  )
}

/** The Delegation section on the user's own profile. */
export function DelegationPanel({ surface = 'card', festive = false, muted = 'text-slate-500 dark:text-slate-400' }) {
  const [mine, setMine, load] = useMine()
  const { start, stop, busy } = useActing(setMine)
  const toast = useToast()
  const [form, setForm] = useState(false)
  const [ending, setEnding] = useState(null)
  const [endBusy, setEndBusy] = useState(false)

  const end = async () => {
    setEndBusy(true)
    try { await api.post(`/api/me/delegations/${ending.id}/revoke`); toast.success('Delegation ended', `${ending.delegate.fullName} no longer has these permissions.`); setEnding(null); load() }
    catch (e) { toast.error('Could not end it', errorText(e)) } finally { setEndBusy(false) }
  }

  const heading = `font-semibold ${festive ? 'font-serif text-lg text-white' : ''}`
  if (!mine) return <section className={`${surface} p-6`}><SectionSkeleton lines={3} /></section>
  const live = (d) => ['ACTIVE', 'UPCOMING', 'SUSPENDED'].includes(d.status)
  return (
    <section className={`${surface} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className={heading}>Delegation</h2>
          <p className={`text-xs ${muted}`}>
            {mine.canDelegate ? 'Away for a while? Let someone handle things for you with some of your permissions, for the days you choose. What they do is recorded as on your behalf.'
              : 'People who delegated their permissions to you. Delegating your own needs an administrator\'s go-ahead.'}
          </p>
        </div>
        {mine.canDelegate && <button className="btn-primary" onClick={() => setForm(true)}><Plus className="h-4 w-4" />Delegate</button>}
      </div>

      {mine.canDelegate && (
        <div className="mt-4">
          <p className={`mb-2 text-xs font-semibold uppercase tracking-wide ${muted}`}>Given by me</p>
          {mine.given.length ? (
            <ul className="space-y-2">{mine.given.map((d) => (
              <Row key={d.id} d={d} other={d.delegate} labels={mine.labels} festive={festive}
                action={live(d) && <button className="btn-secondary shrink-0 text-rose-600" onClick={() => setEnding(d)}>End now</button>} />
            ))}</ul>
          ) : <p className={`text-sm ${muted}`}>You haven't delegated anything yet.</p>}
        </div>
      )}

      <div className="mt-4">
        <p className={`mb-2 text-xs font-semibold uppercase tracking-wide ${muted}`}>Delegated to me</p>
        {mine.received.length ? (
          <ul className="space-y-2">{mine.received.map((d) => (
            <Row key={d.id} d={d} other={d.delegator} labels={mine.labels} festive={festive}
              action={mine.actingFor === d.id
                ? <button className="btn-secondary shrink-0" disabled={busy} onClick={stop}><LogOut className="h-4 w-4" />Stop acting</button>
                : d.status === 'ACTIVE' && d.effective.length > 0 && <button className="btn-primary shrink-0" disabled={busy} onClick={() => start(d)}><ArrowRightLeft className="h-4 w-4" />Act for {d.delegator.fullName.split(' ')[0]}</button>} />
          ))}</ul>
        ) : <p className={`text-sm ${muted}`}>Nobody has delegated permissions to you.</p>}
      </div>

      {form && <DelegateForm mine={mine} onClose={() => setForm(false)} onSaved={() => { setForm(false); load() }} />}
      <ConfirmDialog open={!!ending} onClose={() => setEnding(null)} onConfirm={end} busy={endBusy} title="End this delegation now?" confirmLabel="End now">
        {ending?.delegate.fullName} loses these permissions on their next click. What they already did stays recorded on your behalf.
      </ConfirmDialog>
    </section>
  )
}

function DelegateForm({ mine, onClose, onSaved }) {
  const toast = useToast()
  const [people, setPeople] = useState(null)
  const [v, setV] = useState({ delegateId: '', permissions: [], startDate: mine.today, endDate: addDays(mine.today, 6), reason: '', password: '' })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)   // the last step: a summary and your password
  useEffect(() => { api.get('/api/me/delegation-candidates').then(setPeople).catch((e) => toast.error('Could not load users', errorText(e))) }, []) // eslint-disable-line
  const set = new Set(v.permissions)
  const flip = (k) => setV((x) => ({ ...x, permissions: set.has(k) ? x.permissions.filter((p) => p !== k) : [...x.permissions, k] }))
  const some = (items, on) => setV((x) => ({ ...x, permissions: on ? [...new Set([...x.permissions, ...items.map((p) => p.key)])] : x.permissions.filter((k) => !items.some((p) => p.key === k)) }))
  // grouped as in Administration: sections, fields, then changes by area, then notifications
  const groups = useMemo(() => {
    const out = []
    for (const kind of ['SECTION', 'FIELD', 'CHANGE', 'NOTIFY']) {
      const items = mine.delegable.filter((p) => p.kind === kind)
      if (kind === 'CHANGE') [...new Set(items.map((p) => p.area))].forEach((a) => out.push({ title: a || 'Other changes', items: items.filter((p) => p.area === a) }))
      else if (items.length) out.push({ title: KIND_TITLES[kind], items })
    }
    return out
  }, [mine.delegable])

  // first everything is chosen and checked here; the password is asked only on the confirmation step
  const review = () => {
    const errs = {}
    if (!v.delegateId) errs.delegateId = 'Choose who will act for you.'
    if (!v.startDate) errs.startDate = 'Pick the first day.'
    if (!v.endDate) errs.endDate = 'Pick the last day.'
    else if (v.startDate && v.endDate < v.startDate) errs.endDate = 'The last day is before the first day.'
    if (!v.permissions.length) errs.permissions = 'Tick at least one thing they can do for you.'
    setErrors(errs)
    if (Object.keys(errs).length) return
    setV((x) => ({ ...x, password: '' }))
    setConfirming(true)
  }
  const save = async () => {
    if (!v.password) { setErrors({ password: 'Enter your password to confirm.' }); return }
    setBusy(true); setErrors({})
    try {
      await api.post('/api/me/delegations', { ...v, delegateId: v.delegateId ? Number(v.delegateId) : null })
      toast.success('Delegated', 'They can now switch to acting for you during those days.')
      onSaved()
    } catch (e) {
      const fe = e.fieldErrors || {}
      setErrors(fe)
      setV((x) => ({ ...x, password: '' }))
      // anything other than the password is fixed on the first step
      if (Object.keys(fe).some((k) => k !== 'password')) setConfirming(false)
      toast.error('Could not delegate', errorText(e))
    } finally { setBusy(false) }
  }
  const who = (people || []).find((u) => String(u.id) === String(v.delegateId))

  if (confirming) return (
    <Modal open onClose={onClose} title="Confirm the delegation" width="max-w-lg"
      footer={<><button className="btn-secondary" onClick={() => { setConfirming(false); setErrors({}) }}>Back</button>
        <button className="btn-primary" disabled={busy || !v.password} onClick={save}>{busy ? 'Saving…' : 'Confirm and delegate'}</button></>}>
      <form className="space-y-4" autoComplete="off" onSubmit={(e) => { e.preventDefault(); save() }}>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-800/40">
          <dt className="text-slate-500">Acting for you</dt><dd className="font-semibold">{who ? `${who.fullName} (@${who.username})` : '—'}</dd>
          <dt className="text-slate-500">From</dt><dd>{fmtDate(v.startDate)} to {fmtDate(v.endDate)} (included)</dd>
          <dt className="text-slate-500">They can</dt><dd>{v.permissions.length} permission{v.permissions.length === 1 ? '' : 's'}: {mine.delegable.filter((p) => set.has(p.key)).map((p) => p.label).slice(0, 6).join(', ')}{v.permissions.length > 6 ? `, and ${v.permissions.length - 6} more` : ''}</dd>
          {v.reason && <><dt className="text-slate-500">Reason</dt><dd className="break-words">{v.reason}</dd></>}
        </dl>
        <Field label="Your password" required error={errors.password} hint="Type it again to confirm it's you lending your permissions.">
          {/* a plain text box shown as dots: browsers don't offer saved or suggested passwords for it */}
          <input type="text" name="delegation-confirm" autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            data-lpignore="true" data-1p-ignore="true" data-form-type="other" style={{ WebkitTextSecurity: 'disc' }}
            className={`input ${errors.password ? 'input-error' : ''}`} value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} />
        </Field>
      </form>
    </Modal>
  )

  return (
    <Modal open onClose={onClose} title="Delegate my permissions" width="max-w-3xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={review}>Continue</button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Who will act for you" required error={errors.delegateId} className="sm:col-span-2">
            <select className="input" value={v.delegateId} onChange={(e) => setV({ ...v, delegateId: e.target.value })}>
              <option value="">{people ? 'Choose a user…' : 'Loading…'}</option>
              {(people || []).map((u) => <option key={u.id} value={u.id}>{u.fullName} (@{u.username})</option>)}
            </select>
          </Field>
          <Field label="First day" required error={errors.startDate}>
            <input type="date" className="input" min={mine.today} value={v.startDate} onChange={(e) => setV({ ...v, startDate: e.target.value })} />
          </Field>
          <Field label="Last day" required error={errors.endDate} hint="Included. It stops by itself after this day.">
            <input type="date" className="input" min={v.startDate || mine.today} value={v.endDate} onChange={(e) => setV({ ...v, endDate: e.target.value })} />
          </Field>
          <Field label="Reason" className="sm:col-span-2" hint="Optional, e.g. Annual leave.">
            <input className="input" maxLength={500} value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} />
          </Field>
        </div>
        <div>
          <div className="mb-2 flex items-center gap-2">
            <p className="text-sm font-semibold">What they can do for you</p>
            <span className="text-xs text-slate-500">{v.permissions.length} of {mine.delegable.length} · only permissions you have</span>
            <button type="button" className="ml-auto text-xs font-semibold text-indigo-600 hover:underline dark:text-cyan-300" onClick={() => some(mine.delegable, set.size < mine.delegable.length)}>
              {set.size < mine.delegable.length ? 'Select all' : 'Clear all'}
            </button>
          </div>
          {errors.permissions && <p className="mb-2 text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">{errors.permissions}</p>}
          <div className="max-h-[45vh] space-y-3 overflow-y-auto pr-1">
            {groups.map((g) => {
              const all = g.items.every((p) => set.has(p.key))
              return (
                <div key={g.title}>
                  <div className="mb-1.5 flex items-center gap-2 border-b border-slate-100 pb-1 dark:border-slate-800">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{g.title}</p>
                    <span className="text-xs text-slate-400">{g.items.filter((p) => set.has(p.key)).length}/{g.items.length}</span>
                    <button type="button" className="ml-auto text-xs font-semibold text-indigo-600 hover:underline dark:text-cyan-300" onClick={() => some(g.items, !all)}>{all ? 'Clear' : 'Select all'}</button>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {g.items.map((p) => (
                      <label key={p.key} className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-2 text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50" title={p.description}>
                        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-indigo-600" checked={set.has(p.key)} onChange={() => flip(p.key)} />
                        <span className="font-medium">{p.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        <p className="text-xs text-slate-500">They get these only while they switch to acting for you, and only from the first to the last day. If you lose one of them, they lose it too.</p>
      </div>
    </Modal>
  )
}

/** Administration: every delegation, with "End now". */
export function AdminDelegations({ catalog }) {
  const toast = useToast()
  const [list, setList] = useState(null)
  const [q, setQ] = useState('')
  const [ending, setEnding] = useState(null)
  const [busy, setBusy] = useState(false)
  const labels = useMemo(() => Object.fromEntries(catalog.permissions.map((p) => [p.key, p.label])), [catalog])
  const load = useCallback(() => api.get('/api/users/delegations').then(setList).catch((e) => toast.error('Could not load delegations', errorText(e))), [toast])
  useEffect(() => { load() }, [load])
  const end = async () => {
    setBusy(true)
    try { await api.post(`/api/users/delegations/${ending.id}/revoke`); toast.success('Delegation ended'); setEnding(null); load() }
    catch (e) { toast.error('Could not end it', errorText(e)) } finally { setBusy(false) }
  }
  if (!list) return <div className="card overflow-hidden"><TableSkeleton rows={5} cols={4} /></div>
  const needle = q.trim().toLowerCase()
  const shown = needle ? list.filter((d) => [d.delegator.fullName, d.delegator.username, d.delegate.fullName, d.delegate.username, d.reason].some((s) => s?.toLowerCase().includes(needle))) : list
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">Allow someone to delegate by giving them the <b>Delegate my permissions</b> permission (Records &amp; administration). They do it from their own profile.</p>
        <input className="input ml-auto max-w-xs" placeholder="Search people or reason…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {shown.length ? (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2.5">From</th><th className="px-4 py-2.5">To</th><th className="px-4 py-2.5">Dates</th><th className="px-4 py-2.5">Permissions</th><th className="px-4 py-2.5">Status</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {shown.map((d) => (
                <tr key={d.id} className="align-top">
                  <td className="px-4 py-2.5"><span className="font-medium">{d.delegator.fullName}</span><span className="block text-xs text-slate-500">@{d.delegator.username}</span></td>
                  <td className="px-4 py-2.5"><span className="font-medium">{d.delegate.fullName}</span><span className="block text-xs text-slate-500">@{d.delegate.username}</span></td>
                  <td className="whitespace-nowrap px-4 py-2.5">{fmtDate(d.startDate)} → {fmtDate(d.endDate)}{d.reason && <span className="block max-w-[14rem] truncate text-xs text-slate-500" title={d.reason}>{d.reason}</span>}</td>
                  <td className="px-4 py-2.5"><Permissions keys={d.permissions} labels={labels} max={3} /></td>
                  <td className="px-4 py-2.5"><DelegationStatus d={d} />{d.revokedBy && <span className="mt-1 block text-xs text-slate-500">by {d.revokedBy}</span>}</td>
                  <td className="px-4 py-2.5 text-right">{['ACTIVE', 'UPCOMING', 'SUSPENDED'].includes(d.status) && <button className="btn-secondary text-rose-600" onClick={() => setEnding(d)}>End now</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="card p-6 text-center text-sm text-slate-500">{list.length ? 'Nothing matches.' : 'No delegations yet.'}</p>}
      <ConfirmDialog open={!!ending} onClose={() => setEnding(null)} onConfirm={end} busy={busy} title="End this delegation now?" confirmLabel="End now">
        {ending && <>{ending.delegate.fullName} stops having {ending.delegator.fullName}'s permissions on their next click.</>}
      </ConfirmDialog>
    </div>
  )
}
