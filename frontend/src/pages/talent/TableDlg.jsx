// A table of candidates to send to a client: choose the rows and columns, change any word, then Outlook, copy or Excel.
import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Copy, FileSpreadsheet, Mail, X } from 'lucide-react'
import { api, errorText } from '../../api'
import { useAuth, useToast } from '../../context'
import { fmtDate } from '../../format'
import { BLANK, FAMILY, cleanHtml, copyHtml, emlDraft, esc, isBlank, para, readPrefs } from '../../components/ReplacementEmail'
import { Dlg, resultText } from './parts'
import SavedTables from './SavedTables'
import { posId, usePool } from './model'

const STATUS = { in: 'In the running', acc: 'Accepted, waiting for onboarding', join: 'Accepted, waiting to join', rej: 'Rejected', pipe: 'In the pipeline' }
/** Accepted: before and after the hiring form. */
const stateOf = (st, c) => (st === 'acc' && c.hired ? 'join' : st)
const DEFAULTS = ['name', 'role', 'project', 'team', 'position', 'status']
const KEPT = 'poms:talent-table'
const kept = () => { try { return JSON.parse(localStorage.getItem(KEPT)) || {} } catch { return {} } }
const cell = 'border:1px solid #bfbfbf;padding:4pt 7pt'
// the look of the text in each kind of cell, in the e-mail and in what is copied
const LOOK = { group: ['center', '#1f4e79', true], head: ['center', '#ffffff', true], text: ['left', '#1f2937', false] }
const words = (kind, html) => { const [align, color, bold] = LOOK[kind]; return `<p class="Cand${kind}" align="${align}" style="margin-top:0;margin-bottom:0;text-align:${align};${FAMILY};color:${color}"><span style="${FAMILY};color:${color}">${bold ? `<b>${html}</b>` : html}</span></p>` }
/** For copying: as named styles too. Without them Outlook puts its own space under every line when the table is pasted. */
const pasteable = (html) => `<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><style><!--${Object.entries(LOOK).map(([k, [align, color, bold]]) => `p.Cand${k}{mso-style-name:"Candidate table ${k}";margin:0in;text-align:${align};${FAMILY};color:${color}${bold ? ';font-weight:bold' : ''}}`).join('')}--></style></head><body>${html}</body></html>`
/** 12 days, 1 month 5 days, 1 year 2 months: from the day they were put on the position, to today or the day they were rejected. */
export function timeOn(from, to) {
  if (!from) return ''
  const [a, b] = [from, to].map((x) => x.split('-').map(Number)), day = (y, m, d) => Date.UTC(y, m, d) / 864e5
  let months = (b[0] - a[0]) * 12 + b[1] - a[1]
  const at = (n) => day(a[0], a[1] - 1 + n, Math.min(a[2], new Date(Date.UTC(a[0], a[1] + n, 0)).getUTCDate())), end = day(b[0], b[1] - 1, b[2])
  if (at(months) > end) months--
  if (months < 0) return 'Today'
  const n = (v, w) => (v ? `${v} ${w}${v > 1 ? 's' : ''}` : '')
  return (months >= 12 ? [n(Math.floor(months / 12), 'year'), n(months % 12, 'month')] : [n(months, 'month'), n(end - at(months), 'day')]).filter(Boolean).join(' ') || 'Today'
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
/** How dates are written in the table: [key, how a date (year, month, day) is written]. */
const DATES = [['app', (y, m, d) => fmtDate(`${y}-${m}-${d}`)], ['dm', (y, m, d) => `${d}-${MONTHS[m - 1]}`], ['dmy', (y, m, d) => `${d}-${MONTHS[m - 1]}-${y}`],
  ['full', (y, m, d) => `${Number(d)} ${new Date(y, m - 1, d).toLocaleDateString('en-GB', { month: 'long' })} ${y}`], ['num', (y, m, d) => `${d}/${m}/${y}`], ['iso', (y, m, d) => `${y}-${m}-${d}`]]
const dateText = (iso, how) => (iso ? (DATES.find(([k]) => k === how) || DATES[0])[1](...iso.split('-')) : '')
const todayIso = () => { const t = new Date(), two = (n) => String(n).padStart(2, '0'); return `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}` }

/** [key, title, value of a row {c, p, st}]; inside: meant for us, not for a client. */
const columnsFor = (m, salaries, dates) => [
  ['name', 'Candidate', ({ c }) => c.fullName], ['role', 'Job title', ({ c }) => c.role], ['level', 'Seniority', ({ c, p }) => m.level(c, p)],
  ['project', 'Project', ({ p }) => p?.project], ['client', 'Client', ({ p }) => p?.client], ['team', 'Team', ({ p }) => p?.team],
  ['position', 'Position', ({ p }) => p?.title], ['id', 'Position ID', ({ p }) => p && posId(p.id)],
  ['status', 'Status', ({ st, c }) => STATUS[stateOf(st, c)]], ['clientStatus', 'Client status', ({ c, p }) => p && c.apps[p.id].client],
  ['years', 'Years of experience', ({ c }) => c.experienceYears], ['skills', 'Skills', ({ c }) => c.skills.join(', ')],
  ['tech', 'Technical interview', ({ c }) => c.tech && resultText(c.tech)], ['techScore', 'Interview score (of 5)', ({ c }) => c.tech?.score],
  ['hr', 'HR assessment', ({ c }) => c.hr && resultText(c.hr)], ['from', 'Available from', ({ c }) => dateText(c.availableFrom, dates)],
  ['on', 'Sent on', ({ c, p }) => p && dateText(c.apps[p.id].on, dates)], ['time', 'Time on the position', ({ c, p }) => p && timeOn(c.apps[p.id].on, c.apps[p.id].until)],
  ['days', 'Days waiting', ({ c, p }) => p && Math.max(0, Math.round((Date.parse(c.apps[p.id].until) - Date.parse(c.apps[p.id].on)) / 864e5))], ['linkedin', 'LinkedIn', ({ c }) => c.linkedin],
  ['email', 'E-mail', ({ c }) => c.email], ['phone', 'Phone', ({ c }) => c.phone],
  ...(salaries ? [['salary', `Expected salary (${m.currency})`, ({ c }) => c.expectedSalary, true]] : []),
  ...(salaries && m.positions.some((p) => p.budget != null) ? [['over', `Above budget (${m.currency})`, ({ c, p }) => (p && m.over(c, p)) || null, true]] : []),
]

const SUBJECT = 'Candidates for your open positions', INTRO = 'Dear team,\n\nPlease find below the candidates for your open positions.'
const read = (t) => { try { return JSON.parse(t.setup) || {} } catch { return {} } }
/** What is saved, always in the same order, so two can be compared. */
const setupOf = (s) => JSON.stringify({ cols: s.cols, names: Object.fromEntries(Object.entries(s.names).sort(([a], [b]) => a.localeCompare(b))), dates: s.dates, grouped: s.grouped, show: Object.keys(STATUS).filter((k) => s.show.has(k)), client: s.client, project: s.project, subject: s.subject, intro: s.intro })

/** Opens with the user's own default, so the saved tables are read first. */
export default function TableDlg(props) {
  const [saved, setSaved] = useState(null)
  const load = () => api.get('/api/talent/tables').then((s) => { setSaved(s); return s })
  useEffect(() => { load().catch(() => setSaved({ tables: [], people: [], off: true })) }, [])
  if (!saved) return <Dlg title="Candidate table" width={1240} onClose={props.onClose}><p className="t-mut">Loading…</p></Dlg>
  return <TableWindow {...props} saved={saved} reload={load} />
}

function TableWindow({ ids, pipe, onClose, saved, reload }) {
  const { m, canEdit } = usePool()
  const { user, can } = useAuth()
  const toast = useToast()
  const [picked, setPicked] = useState(() => saved.tables.find((t) => t.first)?.id ?? null)
  // what it opens with: the default, else what was used last in this browser
  const [start] = useState(() => { const t = saved.tables.find((x) => x.first); return t ? read(t) : kept() })
  const [dates, setDates] = useState(() => start.dates || 'app')
  const all = useMemo(() => columnsFor(m, canEdit || can.see.salary, dates), [m, canEdit, can, dates])
  const byKey = useMemo(() => new Map(all.map((x) => [x[0], x])), [all])
  const [cols, setCols] = useState(() => { const k = (start.cols || []).filter((x) => byKey.has(x)); return k.length ? k : DEFAULTS })
  const [names, setNames] = useState(() => start.names || {})
  const [show, setShow] = useState(() => new Set(pipe ? ['pipe'] : start.show || ['in', 'acc']))
  const [client, setClient] = useState((!pipe && start.client) || ''), [project, setProject] = useState((!pipe && start.project) || '')
  const [grouped, setGrouped] = useState(() => start.grouped ?? false)
  const [edits, setEdits] = useState({}), [gone, setGone] = useState(() => new Set())
  const [subject, setSubject] = useState(start.subject ?? SUBJECT), [to, setTo] = useState('')
  const [intro, setIntro] = useState(() => start.intro ?? INTRO)
  const [busy, setBusy] = useState(false)

  const now = setupOf({ cols, names, dates, grouped, show, client, project, subject, intro })
  const inUse = saved.tables.find((t) => t.id === picked)
  /** A saved one as it would be here: without columns this user can't have. */
  const fit = (t) => { const s = read(t), k = (s.cols || []).filter((x) => byKey.has(x)); return { cols: k.length ? k : DEFAULTS, names: s.names || {}, dates: s.dates || 'app', grouped: !!s.grouped, show: new Set(s.show || ['in', 'acc']), client: s.client || '', project: s.project || '', subject: s.subject ?? SUBJECT, intro: s.intro ?? INTRO } }
  const use = (t) => {
    const s = fit(t)
    setCols(s.cols); setNames(s.names); setDates(s.dates); setGrouped(s.grouped); setShow(s.show); setClient(s.client); setProject(s.project); setSubject(s.subject); setIntro(s.intro)
    setPicked(t.id)
  }

  const base = m.positions.filter((p) => ids.includes(p.id))
  const clients = [...new Set([client, ...base.map((p) => p.client)].filter(Boolean))].sort(), projects = [...new Set([project, ...base.filter((p) => !client || p.client === client).map((p) => p.project)].filter(Boolean))].sort()
  const rows = [
    ...base.filter((p) => (!client || p.client === client) && (!project || p.project === project))
      .flatMap((p) => m.people.filter((c) => show.has(stateOf(m.st(c, p), c))).map((c) => ({ key: `${c.id}-${p.id}`, c, p, st: m.st(c, p) }))),
    // whoever waits in the pipeline is on no project
    ...(show.has('pipe') && !client && !project ? m.free.map((c) => ({ key: `${c.id}-`, c, p: null, st: 'pipe' })) : []),
  ].filter((r) => !gone.has(r.key)).sort((a, b) => !a.p - !b.p || (a.p?.project || '').localeCompare(b.p?.project || '') || (a.p?.id || 0) - (b.p?.id || 0) || a.c.fullName.localeCompare(b.c.fullName))
  const text = (r, k) => edits[`${r.key}/${k}`] ?? byKey.get(k)[2](r) ?? ''
  const title = (k) => names[k] ?? byKey.get(k)[1]
  const groups = grouped ? [...rows.reduce((g, r) => { const n = r.p?.project || STATUS.pipe; return g.set(n, [...(g.get(n) || []), r]) }, new Map())] : [[null, rows]]
  const inside = cols.filter((k) => byKey.get(k)[3])

  const toggle = (k) => setCols((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))
  const move = (i, d) => setCols((c) => { const n = [...c]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n })
  const flip = (k) => setShow((s) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n })
  const remember = () => { try { localStorage.setItem(KEPT, JSON.stringify({ cols, names, grouped, intro, dates })) } catch { /* not remembered */ } }

  const table = ([name, rs]) => '<table cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse">'
    + (name ? `<tr><td colspan="${cols.length}" style="${cell}">${words('group', esc(name))}</td></tr>` : '')
    + `<tr>${cols.map((k) => `<td bgcolor="#1F4E79" style="border:1px solid #1F4E79;padding:4pt 7pt;background:#1F4E79">${words('head', esc(title(k)))}</td>`).join('')}</tr>`
    + rs.map((r) => `<tr>${cols.map((k) => `<td style="${cell}">${words('text', esc(text(r, k)) || '&nbsp;')}</td>`).join('')}</tr>`).join('') + '</table>'
  const tables = () => groups.map(table).join(BLANK)
  const plain = () => groups.map(([n, rs]) => [...(n ? [n] : []), cols.map(title).join('\t'), ...rs.map((r) => cols.map((k) => text(r, k)).join('\t'))].join('\n')).join('\n\n')

  const outlook = () => {
    remember()
    const saved = readPrefs(user).signature, sig = saved && !isBlank(saved) ? cleanHtml(saved) : ''
    const html = [...intro.split('\n').map((l) => (l.trim() ? para(esc(l)) : BLANK)), BLANK, tables(), BLANK,
      ...(sig ? [`<div style="${FAMILY};color:#1f2937">${sig}</div>`] : [para('Best regards,'), para(esc(user?.fullName || ''))])].join('')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([emlDraft({ to: to.trim(), subject, html })], { type: 'message/rfc822' }))
    a.download = `${subject.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 120) || 'Candidates'}.eml`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    toast.info('Open the downloaded e-mail', 'It opens in Outlook as a new e-mail, ready to check and send. Nothing was sent yet.', 10000)
  }
  const copy = async () => {
    remember()
    if (await copyHtml(pasteable(tables()), plain())) toast.info('Table copied', 'Paste it into your e-mail with Ctrl+V. If Outlook changes its colours or font, press Ctrl and then K right after.', 12000); else toast.error('Could not copy', 'Your browser blocked copying.')
  }
  const excel = async () => {
    remember(); setBusy(true)
    try { await api.download('/api/exports/table', { name: 'Candidates', columns: cols.map(title), groups: groups.map(([n, rs]) => ({ title: n, rows: rs.map((r) => cols.map((k) => text(r, k))) })) }) }
    catch (e) { toast.error('Could not make the Excel file', errorText(e)) } finally { setBusy(false) }
  }
  const none = !rows.length || !cols.length

  return (
    <Dlg title="Candidate table" sub="Choose what goes in, change any word, then send it to the client." width={1240} onClose={onClose}
      footer={<><p className="t-mut t-sm" style={{ flex: 1 }}>{rows.length} row{rows.length === 1 ? '' : 's'}. What you type here changes this table only.</p>
        <button type="button" className="t-btn" onClick={onClose}>Close</button>
        {can.exportExcel && <button type="button" className="t-btn" disabled={none || busy} onClick={excel}><FileSpreadsheet className="t-i" />{busy ? 'Preparing…' : 'Excel file'}</button>}
        <button type="button" className="t-btn" disabled={none} onClick={copy}><Copy className="t-i" />Copy table</button>
        <button type="button" className="t-btn t-p" disabled={none} onClick={outlook}><Mail className="t-i" />Open in Outlook</button></>}>
      {!saved.off && <SavedTables saved={saved} picked={inUse} changed={!!inUse && now !== setupOf(fit(inUse))} setup={now} onPick={use} onSaved={async (id) => { await reload(); if (id) setPicked(id) }} />}
      <div className="t-g2">
        <div>
          <p className="t-sec">Who</p>
          <div className="t-pills" role="group" aria-label="Status">{Object.entries(STATUS).map(([k, l]) => <button key={k} type="button" aria-pressed={show.has(k)} onClick={() => flip(k)}>{l}</button>)}</div>
          <div className="t-g2" style={{ marginTop: 10 }}>
            <label className="t-f">Client<select className="t-in" value={client} onChange={(e) => { setClient(e.target.value); setProject('') }}><option value="">All clients</option>{clients.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="t-f">Project<select className="t-in" value={project} onChange={(e) => setProject(e.target.value)}><option value="">All projects</option>{projects.map((x) => <option key={x}>{x}</option>)}</select></label>
          </div>
          <label style={{ display: 'flex', gap: 8, marginTop: 10 }}><input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />A separate table for each project</label>
        </div>
        <div>
          <p className="t-sec">Columns <span className="t-mut t-sm">in the order you tick them</span></p>
          <div className="t-pills" role="group" aria-label="Columns">{all.map(([k, l]) => <button key={k} type="button" aria-pressed={cols.includes(k)} onClick={() => toggle(k)}>{cols.includes(k) && <small>{cols.indexOf(k) + 1}</small>}{l}</button>)}
            <button type="button" className="t-lk" onClick={() => { setCols(DEFAULTS); setNames({}) }}>Reset</button></div>
          <label className="t-f" style={{ marginTop: 10, maxWidth: 240 }}>How dates are written<select className="t-in" value={dates} onChange={(e) => setDates(e.target.value)}>{DATES.map(([k]) => <option key={k} value={k}>{dateText(todayIso(), k)}</option>)}</select></label>
        </div>
      </div>
      {inside.length > 0 && <div className="t-box" style={{ background: 'var(--warns)', color: 'var(--warn)', margin: '14px 0 0' }}><b>{inside.map(title).join(' and ')} {inside.length > 1 ? 'are' : 'is'} in the table.</b> Take {inside.length > 1 ? 'them' : 'it'} out if this goes to a client.</div>}
      <p className="t-sec" style={{ marginTop: 16 }}>The table <span className="t-mut t-sm">click a heading to rename it</span></p>
      {none ? <p className="t-mut">{cols.length ? 'Nobody matches. Choose another status, client or project.' : 'Choose at least one column.'}</p> : (
        <div className="t-tedit"><table>
          <thead><tr>{cols.map((k, i) => <th key={k}><span><button type="button" disabled={!i} onClick={() => move(i, -1)} aria-label={`Move ${title(k)} left`}><ChevronLeft className="t-i" /></button>
            <input aria-label={`Name of the column ${title(k)}`} value={title(k)} size={Math.max(6, title(k).length)} onChange={(e) => setNames({ ...names, [k]: e.target.value })} />
            <button type="button" disabled={i === cols.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${title(k)} right`}><ChevronRight className="t-i" /></button></span></th>)}<th><span className="sr-only">Take out</span></th></tr></thead>
          <tbody>{groups.map(([n, rs]) => [n && <tr key={n} className="t-gt"><td colSpan={cols.length + 1}>{n}</td></tr>, ...rs.map((r) => (
            <tr key={r.key}>{cols.map((k) => { const v = String(text(r, k)); return <td key={k}><input aria-label={`${title(k)}, ${r.c.fullName}`} value={v} size={Math.min(38, Math.max(8, v.length))} onChange={(e) => setEdits({ ...edits, [`${r.key}/${k}`]: e.target.value })} /></td> })}
              <td><button type="button" className="t-xb" style={{ width: 30, height: 30 }} onClick={() => setGone(new Set([...gone, r.key]))} aria-label={`Take ${r.c.fullName} out of the table`} title="Take out"><X className="t-i" /></button></td></tr>))])}</tbody>
        </table></div>)}
      {gone.size > 0 && <button type="button" className="t-lk t-sm" style={{ marginTop: 6 }} onClick={() => setGone(new Set())}>Put back the {gone.size} taken out</button>}
      <p className="t-sec" style={{ marginTop: 16 }}>The e-mail</p>
      <div className="t-g2">
        <label className="t-f">To (optional)<input className="t-in" value={to} onChange={(e) => setTo(e.target.value)} placeholder="You can also fill it in in Outlook" /></label>
        <label className="t-f">Subject<input className="t-in" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
        <label className="t-f t-w">Text above the table<textarea className="t-in" rows={3} value={intro} onChange={(e) => setIntro(e.target.value)} /></label>
      </div>
    </Dlg>
  )
}
