// The pieces the Talent Pool is drawn with: bubbles, globes, its pop-up frame, and the fields its forms share.
import { memo, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Lock, Mail, Plus, X } from 'lucide-react'
import { useSystem } from '../../context'
import { useScrollLock } from '../../components/ui'
import { useToast } from '../../context'
import { fmtDate, plainAmount } from '../../format'
import { days, initials, isEmailFile, passed, posId, usePool } from './model'

const cx = (...a) => a.filter(Boolean).join(' ')
const arc = (a) => (passed(a) ? 't-y' : a ? 't-f' : 't-n')

const Crown = () => <svg className="t-crown" viewBox="0 0 40 26" aria-hidden="true"><path d="M3 24 1 6l10 8 9-13 9 13 10-8-2 18z" fill="#ffd23e" stroke="#a96300" strokeWidth="2" strokeLinejoin="round" /></svg>

/** A little gold coin that got too big for its budget: worried eyes, a drop of sweat and an arrow up. */
export const OverCoin = ({ text }) => (
  <span className="t-coin" role="img" title={text} aria-label={text}>
    <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="17" r="13" fill="#ffd24a" stroke="#b06a00" strokeWidth="2" /><circle cx="16" cy="17" r="9.5" fill="none" stroke="#e39a12" strokeWidth="1.3" />
      <circle cx="12.3" cy="16" r="1.7" fill="#4a2500" /><circle cx="19.7" cy="16" r="1.7" fill="#4a2500" /><path d="M10 12.6l3.2-1.2M22 12.6l-3.2-1.2" stroke="#4a2500" strokeWidth="1.4" strokeLinecap="round" />
      <ellipse cx="16" cy="21.6" rx="2" ry="2.3" fill="#4a2500" /><circle cx="9.4" cy="19.6" r="1.6" fill="#ff8f6b" opacity=".7" /><circle cx="22.6" cy="19.6" r="1.6" fill="#ff8f6b" opacity=".7" />
      <path className="t-sweat" d="M25.5 5.5c2 2.8 2.6 3.9 2.6 5a2.6 2.6 0 0 1-5.2 0c0-1.1.6-2.2 2.6-5z" fill="#5cb8ff" stroke="#fff" strokeWidth=".8" /></svg>
  </span>
)
const short = (n) => plainAmount(n).replace(/\.00$/, '')
export const overText = (c, p, m) => `Above the budget by ${short(m.over(c, p))} ${m.currency}: expects ${short(c.expectedSalary)}, the budget is ${short(p.budget)}`

/** c needs only id, fullName, color, tech, hr and pic. bodyKey: "position-candidate", for the bubbles that move. */
export const Bubble = memo(function Bubble({ c, st = 'in', d = 50, bodyKey, as: Tag = 'button', born, fade, count = 0, late, over, ...rest }) {
  const button = Tag === 'button'
  return (
    <Tag className={cx('t-b', `t-${st}`, born && 't-new', fade && 't-fade')} style={{ '--d': `${d}px`, '--c': c.color, '--bl': `${(c.id * 1.37) % 5}s` }}
      data-c={c.id} data-k={bodyKey} {...(button ? { type: 'button', 'aria-label': `${c.fullName}, ${st === 'rej' ? 'rejected' : st === 'acc' ? 'accepted' : 'in the running'}${over ? `. ${over}` : ''}. Open profile` } : { 'aria-hidden': true })} {...rest}>
      <span className="t-s" />
      {st === 'in' && <svg className="t-ring" viewBox="0 0 60 60" aria-hidden="true"><path className={arc(c.tech)} d="M26 57A27.5 27.5 0 0 1 26 3" /><path className={arc(c.hr)} d="M34 3A27.5 27.5 0 0 1 34 57" /></svg>}
      {c.pic ? <><span className="t-ph" style={{ backgroundImage: `url("${c.pic}")` }} />{st === 'rej' && <span className="t-no">×</span>}<span className="t-pn">{initials(c.fullName)}</span></>
        : <><span className="t-eyes"><i /><i /></span><span className="t-ini">{initials(c.fullName)}</span></>}
      {over && st !== 'rej' && <OverCoin text={over} />}
      {st === 'acc' && <Crown />}
      {st === 'in' && count > 1 && d > 30 && <span className="t-cnt" title={`On ${count} positions`}>{count}</span>}
      {st === 'in' && late > 0 && <span className="t-wt" title={`Waiting ${late} days`}>{late}d</span>}
    </Tag>
  )
})
export const Mini = ({ c, st, d, as = 'span', ...rest }) => <span className="t-mini" style={{ '--d': `${d}px` }}><Bubble c={c} st={st} d={d} as={as} {...rest} /></span>

const radius = (R, n) => Math.max(R * 0.17, Math.min(R * 0.31, (R * 0.6) / Math.sqrt(Math.max(1, n))))

/** Sun 3 Jan, in 11 days. The year only when it isn't this one's or the next few months'. */
export function joinDay(p, today) {
  const { date } = p.joining, d = new Date(`${date}T12:00:00`), n = Math.round((d - (today ? new Date(`${today}T12:00:00`) : new Date().setHours(12, 0, 0, 0))) / 864e5)
  return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(Math.abs(n) > 300 ? { year: 'numeric' } : {}) }).replace(',', '')}${n === 0 ? ', today' : n === 1 ? ', tomorrow' : n > 1 && n < 100 ? `, in ${n} days` : ''}`
}
function JoinTags({ p, style }) {
  const { m } = usePool()
  const { date } = useSystem()
  const j = p.joining || {}
  if (j.gone) return <div className="t-tags" style={style}><span className="t-tag t-gold">Joined</span></div>
  return (
    <div className="t-tags" style={style}>
      <span className={cx('t-tag', m.more(p) ? 't-vio' : 't-gold')}>{m.more(p) ? 'Accepted, open to more' : 'Accepted'}</span>
      {m.joinLate(p) ? <span className="t-tag t-x">Joining day passed, not onboarded yet</span> : <>
        <span className="t-tag">{j.onboarded ? 'Waiting to join' : 'Waiting for onboarding'}</span>
        {j.date ? <span className="t-tag">Joins {joinDay(p, date?.systemDate)}</span> : <span className="t-tag t-w">No joining date yet</span>}</>}
      {p.onHold && <span className="t-tag">On hold</span>}
    </div>
  )
}

export function Tags({ p, short, style }) {
  const { m } = usePool()
  if (m.accepted(p)) return <JoinTags p={p} style={style} />
  const need = m.needs(p), late = m.lateP(p), pipe = need ? m.inPipe(p).length : 0
  return (
    <div className="t-tags" style={style}>
      {p.onHold ? <span className="t-tag">On hold</span> : need ? <span className="t-tag t-w">Needs candidates</span> : <span className="t-tag t-k">{m.on(p, 'in').length} in the running</span>}
      {p.seniority && <span className="t-tag" title="Seniority">{p.seniority}</span>}
      {(!short || late) && <span className={cx('t-tag', late && 't-w')}>Open {days(p.daysOpen)}</span>}
      {!short && <span className="t-tag">{p.replacement ? 'Replacement' : 'New vacancy'}</span>}
      {!short && pipe > 0 && <span className="t-tag t-k">{pipe} in the pipeline</span>}
      {!short && p.poMissing && <span className="t-tag">No PO yet</span>}
      {!short && p.availableFrom && <span className="t-tag">From {fmtDate(p.availableFrom)}</span>}
    </div>
  )
}

/** A position. big: inside its own pop-up, with the rejected always shown. */
export function Globe({ p, i = 0, R = 92, big }) {
  const { m, canEdit, showRej, att, born, openPosition, add, openCard } = usePool()
  const acc = m.accepted(p), need = m.needs(p), more = m.more(p), gone = p.joining?.gone
  const people = m.people.filter((c) => ['acc', 'in'].includes(m.st(c, p)) || (m.st(c, p) === 'rej' && (showRej || big)))
  const r = radius(R, people.length)
  const Back = big ? 'div' : 'button'
  return (
    <div className={cx('t-g', need && 't-need', p.onHold && 't-ice', acc && (more ? 't-more' : 't-done'), m.joinLate(p) && 't-jlate')} style={{ ...(acc ? {} : { '--h': m.hue(p.project) }), '--n': i }} data-p={big ? undefined : p.id}>
      <div className="t-orb">
        <Back className="t-back" {...(big ? {} : { type: 'button', onClick: () => !gone && openPosition(p.id), 'aria-label': `Open ${posId(p.id)}, ${p.title}${acc ? (more ? ', accepted, open to more' : ', accepted') : ''}` })} />
        {more && <div className="t-hoop" />}
        <div className="t-floor" />
        {people.map((c) => {
          const st = m.st(c, p)
          return <Bubble key={c.id} c={c} st={st} d={Math.round(2 * r * (st === 'rej' ? 0.8 : 1))} bodyKey={`${p.id}-${c.id}${big ? 'z' : ''}`} born={!!born?.includes(c.id)}
            count={m.running(c).length} late={m.lateC(c, p) ? c.apps[p.id].days : 0} over={m.over(c, p) ? overText(c, p, m) : undefined} fade={!big && !!att && att !== 'need' && !m.hit(c, p, att) && !(att === 'late' && m.lateP(p))}
            onClick={(e) => !gone && openCard(c.id, p.id, e.currentTarget, big)} />
        })}
        {need && canEdit && <button type="button" className="t-addb" onClick={() => add([p.id])}><Plus className="t-i" />Needs<br />candidates</button>}
        <div className="t-glass" />{p.onHold && <div className="t-frost" />}
        {!big && acc && !more && !gone && <span className="t-lock" title="Accepted: closed to other candidates"><Lock className="t-i" /></span>}
        {!big && canEdit && !p.onHold && !m.closed(p) && !need && <button type="button" className="t-plus" onClick={() => add([p.id])} aria-label={`Add a candidate to ${posId(p.id)}`} title="Add a candidate here"><Plus className="t-i" /></button>}
      </div>
      <div className="t-base" />
      {!big && <div className="t-plq"><b>{posId(p.id)}{p.team && <span className="t-team" title={`Team: ${p.team}`}>{p.team}</span>}</b><p className="t-t">{p.title}</p><Tags p={p} short={R < 80} /></div>}
    </div>
  )
}

export const Stars = ({ n }) => (n ? <span className="t-stars" role="img" aria-label={`${n} of 5`}>{'★'.repeat(n)}{'☆'.repeat(5 - n)}</span> : null)
export const resultText = (a) => (passed(a) ? 'Passed' : 'Failed')

/** A pop-up in the Talent Pool's own look. Drawn at the end of the page, so the app's own pop-ups open on top of it. */
export function Dlg({ title, sub, children, footer, width = 560, onClose, party }) {
  const ref = useRef(null), close = useRef(onClose)
  close.current = onClose
  useScrollLock(true)
  useEffect(() => {
    const back = document.activeElement
    const key = (e) => {
      const all = document.querySelectorAll('[role=dialog][aria-modal=true]')
      if (e.key === 'Escape' && all[all.length - 1] === ref.current) close.current?.()
      if (e.key === 'Tab' && all[all.length - 1] === ref.current) {
        // the keyboard stays inside the pop-up
        const f = [...ref.current.querySelectorAll('button,input,select,textarea,a[href],[tabindex="0"]')].filter((x) => !x.disabled && x.offsetParent)
        if (!f.length) return
        const first = f[0], end = f[f.length - 1]
        if (e.shiftKey && (document.activeElement === first || !ref.current.contains(document.activeElement))) { e.preventDefault(); end.focus() } else if (!e.shiftKey && (document.activeElement === end || !ref.current.contains(document.activeElement))) { e.preventDefault(); first.focus() }
      }
    }
    window.addEventListener('keydown', key)
    ref.current?.focus({ preventScroll: true })
    return () => { window.removeEventListener('keydown', key); if (back?.isConnected) back.focus?.({ preventScroll: true }) }
  }, [])
  if (party) return createPortal(<div className="tp"><div ref={ref} className="t-party" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>{children}</div></div>, document.body)
  return createPortal(
    <div className="tp t-ov" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={ref} className="t-dlg" style={{ '--w': `${width}px` }} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <div className="t-dh"><div style={{ flex: 1, minWidth: 0 }}><h2>{title}</h2>{sub && <p className="t-mut">{sub}</p>}</div><button type="button" className="t-xb" onClick={onClose} aria-label="Close"><X className="t-i" /></button></div>
        <div className="t-db">{children}</div>
        {footer && <div className="t-df">{footer}</div>}
      </div>
    </div>, document.body)
}

/** Positions to tick, by project. c: for whom (what they are on already can't be ticked). */
export function Picker({ c, value, onChange, suggested = [], salary }) {
  const { m, canDecide } = usePool()
  const [q, setQ] = useState('')
  const s = q.trim().toLowerCase()
  const groups = m.projects.map((pr) => [pr, m.positions.filter((p) => p.project === pr && (!s || `${posId(p.id)} ${p.title} ${pr} ${p.team || ''}`.toLowerCase().includes(s)))]).filter((g) => g[1].length)
  return (
    <>
      <input className="t-in" type="search" style={{ width: '100%' }} placeholder="Search a position ID, title or project" aria-label="Search positions" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="t-pick">
        {!groups.length && <p className="t-mut" style={{ padding: 10 }}>No position matches.</p>}
        {groups.map(([pr, ps]) => (
          <div key={pr}>
            <h4 style={{ '--h': m.hue(pr) }}>{pr}</h4>
            {ps.map((p) => {
              const st = c && m.st(c, p)
              const no = p.onHold ? 'On hold' : m.closed(p) ? 'Accepted' : st === 'in' ? 'Already on it' : st === 'rej' && !canDecide ? 'Rejected before' : ''
              return (
                <label key={p.id} style={no ? { opacity: 0.6 } : undefined}>
                  <input type="checkbox" disabled={!!no} checked={value.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))} />
                  <span><b>{posId(p.id)}</b> {p.title}{p.team && <span className="t-mut"> · {p.team}</span>}{p.seniority && <span className="t-mut"> · {p.seniority}</span>}</span>
                  {salary !== '' && m.over({ expectedSalary: salary }, p) > 0 && <OverCoin text={overText({ expectedSalary: salary }, p, m)} />}
                  {no ? <span className="t-tag">{no}</span> : suggested.includes(p.id) ? <span className="t-tag t-k">Matches their title</span> : st === 'rej' ? <span className="t-tag t-x">Rejected before</span> : m.needs(p) ? <span className="t-tag t-w">Needs candidates</span> : null}
                </label>
              )
            })}
          </div>
        ))}
      </div>
    </>
  )
}

export const ATTACH = '.pdf,.doc,.docx,.png,.jpg,.jpeg,.msg,.eml'
export const emptyAssessment = (a) => ({ result: a?.result || '', score: a?.score || 4, notes: a?.notes || '' })
/** Someone being added: both results start as passed. */
export const newAssessment = () => ({ ...emptyAssessment(), result: 'PASSED' })
export const assessmentBody = (a) => (a.result ? { result: a.result, score: Number(a.score), notes: a.notes.trim() || null } : null)

/** One assessment with its files. files: {id?, fileName, file?}: stored ones have an id, new ones the file itself. */
export function AssessBox({ title, value, onChange, files, onFiles, onView }) {
  const { m } = usePool()
  const toast = useToast()
  const input = useRef(null)
  const [over, setOver] = useState(false)
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value })
  const put = (fs) => {
    const ok = [...fs].filter((f) => ATTACH.split(',').some((x) => f.name.toLowerCase().endsWith(x)) && f.size <= 25 * 1024 * 1024)
    if (ok.length < fs.length) toast.error('Not attached', 'Only PDF, Word, pictures and Outlook e-mails up to 25 MB.')
    if (ok.length) onFiles([...files, ...ok.map((f) => ({ fileName: f.name, file: f }))])
  }
  return (
    <fieldset className="t-box">
      <legend className="t-r" style={{ fontSize: 15, padding: '0 6px' }}>{title} <span className={cx('t-tag', m.rules.mandatory && 't-x')}>{m.rules.mandatory ? 'Mandatory' : 'Preferred'}</span></legend>
      <div className="t-g2">
        <label className="t-f">Result<select className="t-in" value={value.result} onChange={set('result')}><option value="">Not added yet</option><option value="PASSED">Passed</option><option value="FAILED">Failed</option></select></label>
        <label className="t-f">Score<select className="t-in" value={value.score} onChange={set('score')} disabled={!value.result}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} of 5</option>)}</select></label>
        <label className="t-f t-w">Notes<textarea className="t-in" rows={2} maxLength={2000} value={value.notes} onChange={set('notes')} disabled={!value.result} /></label>
      </div>
      <div className={cx('t-att', over && 't-on')} onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); put(e.dataTransfer.files) }}>
        <ul>{files.map((f, i) => (
          <li key={f.id || `n${i}`}>{isEmailFile(f.fileName) ? <Mail className="t-i" /> : <FileText className="t-i" />}<b>{f.fileName}</b>
            {f.id ? <button type="button" onClick={() => onView(f)}>View</button> : <span className="t-mut">New</span>}
            <button type="button" className="t-rm" onClick={() => onFiles(files.filter((x) => x !== f))} aria-label={`Remove ${f.fileName}`}>Remove</button></li>
        ))}</ul>
        <p><button type="button" onClick={() => input.current?.click()}>Attach a file or e-mail</button><span className="t-mut t-sm">or drop it here: PDF, Word, picture, Outlook e-mail</span></p>
        <input ref={input} type="file" hidden multiple accept={ATTACH} onChange={(e) => { put(e.target.files); e.target.value = '' }} />
      </div>
    </fieldset>
  )
}
