// Adding candidates to one position, several at once: from their CVs, from the pipeline, or both in one go.
import { useMemo, useRef, useState } from 'react'
import { FileUp, Link2, Upload, Users } from 'lucide-react'
import { api } from '../../api'
import { useToast } from '../../context'
import { fmtDate, plainAmount } from '../../format'
import { PictureBox, useBlobUrl } from '../../components/TakePicture'
import { AssessBox, Dlg, Mini, assessmentBody, newAssessment } from './parts'
import { Details, LinkedinField, detailsBody, detailsOf, firstError, notesOf, uploadAll, years } from './dialogs'
import { phoneProblem } from '../../lib/phone'
import { colorOf, days, family, passed, posId, usePool } from './model'

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const short = (n) => plainAmount(n).replace(/\.00$/, '')
const same = (a, b) => !!a.trim() && a.trim().toLowerCase() === b.trim().toLowerCase()

/** The globe with who is on the position, and who was just picked in a dashed ring. */
function Preview({ p, here, picks }) {
  const { m } = usePool()
  const all = [...here.map((c) => ({ c })), ...picks.map((c) => ({ c, picked: true }))]
  const n = all.length, shown = all.slice(-12), k = shown.length, d = k < 2 ? 62 : k < 3 ? 52 : k < 7 ? 42 : k < 10 ? 36 : 29, per = k < 4 ? k : k < 10 ? 3 : 4, rows = Math.ceil(k / per)
  return (
    <div className="t-side">
      <div className="t-g" style={{ '--h': m.hue(p.project) }} aria-hidden="true">
        <div className="t-orb"><div className="t-back" style={{ cursor: 'default' }} /><div className="t-floor" />
          {shown.map(({ c, picked }, i) => {
            const r = Math.floor(i / per), w = Math.min(per, k - r * per)
            return <span key={c.id} className={`t-spot${picked ? ' t-picked' : ''}`} style={{ left: 92 + (i % per - (w - 1) / 2) * (d + 9) - d / 2, top: 80 + (r - (rows - 1) / 2) * (d + 9) - d / 2 }}><Mini c={c} d={d} /></span>
          })}
          {!n && <p className="t-none">The people you pick show up here</p>}
          <div className="t-glass" /></div>
        <div className="t-base" />
      </div>
      <p className="t-mut t-sm">{here.length ? `${here.length} already here` : 'Nobody is on it yet'}{n > k ? `, ${n - k} more not drawn` : ''}</p>
    </div>
  )
}

/** One CV: reading, already in the pool, or read and ready to check. */
function CvRow({ v, p, isOpen, setOpen, twin, change, remove, why, picked, pick, mandatory }) {
  const { m } = usePool()
  const url = useBlobUrl(v.picture)
  const setF = (f) => change((x) => ({ f: typeof f === 'function' ? f(x.f) : f, error: '', errors: {} }))
  if (v.st === 'read') return <li className="t-cv"><b>{v.file.name}</b> <span className="t-mut" role="status">reading…</span><div className="t-prog" /></li>
  if (v.st === 'known') {
    const c = m.byId.get(v.known.id), no = v.known.discarded ? 'They were discarded before. Restore them from the Pipeline first.' : c ? why(c) : 'They are in the pool for a position you can’t see.'
    return (
      <li className="t-cv t-ask"><div className="t-hd">{c && <Mini c={c} d={46} />}
        <div><b>{v.known.fullName} is already in the pool</b><p className="t-mut t-sm">{no || `${v.file.name}. No second profile is made.`}</p></div>
        {!no && (picked ? <><span className="t-tag t-k">Picked</span><button type="button" className="t-lk t-sm" onClick={() => pick(c.id, false)}>Undo</button></> : <button type="button" className="t-btn t-s" onClick={() => pick(c.id, true)}>Pick the one you have</button>)}
        <button type="button" className="t-lk t-sm" onClick={remove} aria-label={`Leave out ${v.file.name}`}>Leave out</button></div></li>
    )
  }
  const name = v.f.fullName.trim(), over = v.f.expectedSalary === '' ? 0 : m.over({ expectedSalary: v.f.expectedSalary }, p), off = m.offLevel({ seniority: v.f.seniority }, p)
  return (
    <li className={`t-cv${!name || twin || v.error ? ' t-ask' : v.use ? ' t-yes' : ''}`}>
      <div className="t-hd">
        <input type="checkbox" className="t-tick" checked={v.use && !twin} disabled={!!twin} onChange={(e) => change({ use: e.target.checked })} aria-label={`Add ${name || v.file.name}`} />
        <Mini c={{ id: v.color, fullName: name || 'C V', color: colorOf(v.color), pic: url, tech: v.tech.result ? v.tech : null, hr: v.hr.result ? v.hr : null }} d={46} />
        <div><b>{name || 'Name not found'}</b>
          <p className="t-mut t-sm">{name ? [v.f.role || 'No job title', years(v.f.experienceYears === '' ? null : Number(v.f.experienceYears)), v.f.skills].filter(Boolean).join(', ') : 'Type their name to add them.'}</p>
          <p className="t-mut t-sm">{v.file.name}</p>
          {(over > 0 || off) && <div className="t-tags">{off && <span className="t-tag t-w">{off}</span>}{over > 0 && <span className="t-tag t-x">{short(over)} {m.currency} above the budget</span>}</div>}
        </div>
        <button type="button" className="t-lk t-sm" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>{isOpen ? 'Close details' : 'Edit details'}</button>
        <button type="button" className="t-lk t-sm" onClick={remove} aria-label={`Leave out ${v.file.name}`}>Leave out</button>
      </div>
      {twin && <p className="t-err" style={{ marginTop: 8 }}>Same e-mail, phone or LinkedIn profile as {twin} above, so only one is added.</p>}
      {v.error && <p className="t-err" role="alert" style={{ marginTop: 8 }}>{v.error}</p>}
      {v.notes.map((n) => <p key={n} className="t-sm" style={{ color: 'var(--warn)', marginTop: 8 }}>{n}</p>)}
      {isOpen && <div className="t-ed">
        <Details f={v.f} setF={setF} errors={v.errors} missing level={p.seniority} cvRole={v.cvRole} />
        <div style={{ height: 12 }} />
        <LinkedinField f={v.f} setF={setF} errors={v.errors} note="Check that it is theirs" name={name} onBlob={(b) => change({ picture: b })} />
        <PictureBox src={url} onPick={(b) => change({ picture: b })} onClear={() => change({ picture: null })} hint="Shown on their bubble and profile."><Mini c={{ id: v.color, fullName: name || 'C V', color: colorOf(v.color), pic: url }} d={72} /></PictureBox>
        <AssessBox title="Technical interview" value={v.tech} onChange={(tech) => change({ tech, error: '' })} files={v.techFiles} onFiles={(techFiles) => change({ techFiles })} />
        <AssessBox title="HR assessment" value={v.hr} onChange={(hr) => change({ hr, error: '' })} files={v.hrFiles} onFiles={(hrFiles) => change({ hrFiles })} />
      </div>}
      {mandatory && !isOpen && !v.error && !(v.tech.result && v.hr.result) && <p className="t-sm" style={{ color: 'var(--warn)', marginTop: 8 }}>The technical interview and HR results are mandatory. Add both in Edit details.</p>}
    </li>
  )
}

/** Someone waiting in the pipeline, to tick. */
function PipeRow({ c, p, on, no, pick }) {
  const { m, open } = usePool()
  const over = m.over(c, p), off = m.offLevel(c, p)
  const result = (title, a) => <span className={`t-tag${passed(a) ? ' t-k' : a ? ' t-x' : ''}`}>{title} {a ? (passed(a) ? 'passed' : 'failed') : 'not added'}</span>
  return (
    <li className={`t-pr${on ? ' t-yes' : ''}${no ? ' t-off' : ''}`}>
      <label><input type="checkbox" className="t-tick" checked={on} disabled={!!no} onChange={(e) => pick(c.id, e.target.checked)} />
        <Mini c={c} d={46} />
        <span className="t-nm"><b>{c.fullName}</b> <span className="t-mut t-sm">{[c.role, years(c.experienceYears), c.skills?.slice(0, 4).join(', ')].filter(Boolean).join(', ')}</span>
          <span className="t-tags">{result('Interview', c.tech)}{result('HR', c.hr)}
            {off ? <span className="t-tag t-w">{off}</span> : c.seniority && <span className="t-tag">{c.seniority}</span>}
            {over > 0 ? <span className="t-tag t-x">{short(over)} {m.currency} above the budget</span> : c.expectedSalary != null && <span className="t-tag">Expects {short(c.expectedSalary)} {m.currency}</span>}
            {c.availableFrom && <span className="t-tag">From {fmtDate(c.availableFrom)}</span>}
            {m.st(c, p) === 'rej' && <span className="t-tag t-x">{no || 'Rejected before'}</span>}</span></span></label>
      <button type="button" className="t-btn t-s" onClick={() => open('profile', { id: c.id })} aria-label={`Profile of ${c.fullName}`}>CV</button>
    </li>
  )
}

export default function AddToPositionDlg({ p, files, onClose }) {
  const { m, canDecide, act, open, refresh, celebrate, toastPool } = usePool()
  const toast = useToast()
  const seq = useRef(0), input = useRef(null)
  const [way, setWay] = useState('cv'), [rows, setRows] = useState([]), [picked, setPicked] = useState([])
  const [opened, setOpened] = useState(null)   // one CV's details at a time: a pasted picture must belong to one person
  const [q, setQ] = useState(''), [others, setOthers] = useState(false), [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [leaving, setLeaving] = useState(false)

  const change = (key, x) => setRows((rs) => rs.map((v) => (v.key === key ? { ...v, ...(typeof x === 'function' ? x(v) : x) } : v)))
  const read = async (v) => {
    try {
      const { cv, known } = await api.upload('/api/talent/read-cv', v.file)
      const f = { ...detailsOf(cv), role: p.title }
      change(v.key, { st: known ? 'known' : 'ok', known, f, cvRole: cv.role || '', notes: notesOf(cv, p.title) })
      if (!known && !f.fullName) setOpened((k) => k ?? v.key)
    } catch (e) {
      // it can still be added by hand
      change(v.key, { st: 'ok', notes: [`${/could not read/i.test(firstError(e)) ? 'The app could not read this file.' : firstError(e)} Fill in the details yourself.`] })
      setOpened((k) => k ?? v.key)
    }
  }
  const take = async (fs) => {
    const ok = [...fs].filter((x) => /\.(pdf|docx)$/i.test(x.name) && x.size <= 10 * 1024 * 1024)
    if (ok.length < fs.length) toast.error('Not read', 'A CV must be a PDF or Word (.docx) file up to 10 MB.')
    const fresh = ok.filter((x) => !rows.some((v) => v.file.name === x.name && v.file.size === x.size)).map((file) => {
      const key = ++seq.current
      return { key, file, color: 1000 + key, st: 'read', f: { ...detailsOf(), role: p.title }, notes: [], use: true, tech: newAssessment(), hr: newAssessment(), techFiles: [], hrFiles: [], picture: null, error: '', errors: {} }
    })
    if (!fresh.length) return
    setWay('cv'); setLeaving(false); setRows((rs) => [...rs, ...fresh])
    const queue = [...fresh], work = async () => { while (queue.length) await read(queue.shift()) }   // eslint-disable-line no-await-in-loop
    await Promise.all([work(), work(), work()])
  }
  // CVs dropped on the globe itself: read as soon as the window is there
  const first = useRef(files)
  const start = (el) => { if (el && first.current?.length) { const fs = first.current; first.current = null; take(fs) } }

  /** Why someone can't go on this position, if they can't. */
  const why = (c) => (c.disc ? 'They were discarded.' : m.hiredFor(c) ? 'They are accepted for a position.' : m.st(c, p) === 'in' ? 'They are already on this position.' : m.st(c, p) === 'rej' && !canDecide ? 'Rejected before' : '')
  const pick = (id, on) => { setLeaving(false); setError(''); setPicked((x) => (on ? [...new Set([...x, id])] : x.filter((y) => y !== id))) }

  const twinOf = (v, i) => rows.slice(0, i).find((x) => x.st === 'ok' && x.use && x.f.fullName.trim() && (same(x.f.email, v.f.email) || same(x.f.phone, v.f.phone) || same(x.f.linkedin, v.f.linkedin)))
  const ready = rows.filter((v, i) => v.st === 'ok' && v.use && v.f.fullName.trim() && !twinOf(v, i))
  const chosen = picked.map((id) => m.byId.get(id)).filter((c) => c && !why(c)), waiting = chosen.filter((c) => m.free.includes(c)).length
  const nameless = rows.filter((v, i) => v.st === 'ok' && v.use && !v.f.fullName.trim() && !twinOf(v, i))
  const reading = rows.some((v) => v.st === 'read'), total = ready.length + chosen.length
  const sum = [ready.length && plural(ready.length, 'new CV'), waiting && `${waiting} from the pipeline`, chosen.length - waiting && `${chosen.length - waiting} already in the pool`].filter(Boolean).join(' and ')

  const { match, other } = useMemo(() => {
    const s = q.trim().toLowerCase()
    const fit = (c) => (passed(c.tech) ? 2 : 0) + (passed(c.hr) ? 2 : 0) + (m.offLevel(c, p) ? 0 : 1) + (m.over(c, p) ? 0 : 1)
    const l = m.free.filter((c) => !s || [c.fullName, c.role || '', c.pipe, ...(c.skills || [])].some((x) => x.toLowerCase().includes(s))).sort((a, b) => fit(b) - fit(a) || a.fullName.localeCompare(b.fullName))
    const yes = (c) => c.pipe === family(p.title) && m.st(c, p) !== 'rej'
    return { match: l.filter(yes), other: l.filter((c) => !yes(c)) }
  }, [m, p, q])
  const every = match.length > 0 && match.every((c) => picked.includes(c.id))

  const save = async () => {
    if (m.rules.mandatory) {
      const miss = ready.filter((v) => !v.tech.result || !v.hr.result)
      if (miss.length) { setWay('cv'); setOpened(miss[0].key); miss.forEach((v) => change(v.key, { error: 'Add both results: the technical interview and HR assessment are mandatory.' })); setError(`${plural(miss.length, 'CV')} still ${miss.length === 1 ? 'needs' : 'need'} both results.`); return }
    }
    const odd = ready.filter((v) => phoneProblem(v.f.phone))
    if (odd.length) { setWay('cv'); setOpened(odd[0].key); odd.forEach((v) => change(v.key, { error: `Phone number. ${phoneProblem(v.f.phone)}` })); setError(`${plural(odd.length, 'phone number')} to check.`); return }
    setBusy(true); setError('')
    try {
      const { done, failed, undo } = await act.putMany(chosen, p.id)
      const made = [], kept = []
      for (const v of ready) {
        try {
          const { id } = await api.post('/api/talent/candidates', { ...detailsBody(v.f), tech: assessmentBody(v.tech), hr: assessmentBody(v.hr), vacancyIds: [p.id] })
          made.push({ id, key: v.key })
          const bad = await uploadAll(id, { cv: v.file, tech: v.techFiles, hr: v.hrFiles, picture: v.picture })
          if (bad.length) kept.push(`${v.f.fullName.trim()}: ${bad.join(' · ')}`)
        } catch (e) { change(v.key, { error: firstError(e), errors: e.fieldErrors || {} }); if (Object.keys(e.fieldErrors || {}).some((k) => k in v.f)) setOpened(v.key); failed.push(v.f.fullName.trim()) }
      }
      const ids = [...done.map((c) => c.id), ...made.map((x) => x.id)]
      setRows((rs) => rs.filter((v) => !made.some((x) => x.key === v.key))); setPicked((x) => x.filter((id) => !ids.includes(id)))
      await refresh(ids)
      if (kept.length) toast.error('Added, but not every file was kept', kept.join(' · '))
      const names = [...done.map((c) => c.fullName), ...ready.filter((v) => made.some((x) => x.key === v.key)).map((v) => v.f.fullName.trim())]
      if (ids.length) toastPool(`${ids.length === 1 ? names[0] : `${ids.length} candidates`} added to ${posId(p.id)}`, made.length ? undefined : undo)
      if (failed.length) { setError(`Not added: ${failed.join('. ')}`); return }
      if (nameless.length) { setWay('cv'); setOpened(nameless[0].key); setError(`${plural(nameless.length, 'CV')} still ${nameless.length === 1 ? 'needs' : 'need'} a name. Type it, or leave it out.`); return }
      celebrate(ids[0], p.id)
      onClose()
    } catch (e) { setError(firstError(e)) } finally { setBusy(false) }
  }
  // picked people are not lost by a click beside the window
  const close = () => { if (busy) return; if ((total || reading) && !leaving) { setLeaving(true); return } onClose() }

  const zone = { onDragOver: (e) => { e.preventDefault(); e.stopPropagation(); setOver(true) }, onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false) }, onDrop: (e) => { e.preventDefault(); e.stopPropagation(); setOver(false); if (!busy && e.dataTransfer.files.length) take(e.dataTransfer.files) } }
  const tab = (k, Icon, title, text, n) => (
    <button type="button" aria-pressed={way === k} onClick={() => setWay(k)}><span className="t-ico"><Icon className="t-i" /></span><span><b>{title}</b><span className="t-mut t-sm">{text}</span></span>{n > 0 && <span className="t-n">{n}</span>}</button>
  )
  const row = (c) => <PipeRow key={c.id} c={c} p={p} on={picked.includes(c.id) && !why(c)} no={why(c)} pick={pick} />
  return (
    <Dlg title={`Add candidates to ${posId(p.id)}`} sub={[`${p.title}${p.seniority ? `, ${p.seniority}` : ''}`, p.project, p.team && `${p.team} team`, `open ${days(p.daysOpen)}`].filter(Boolean).join(', ')} width={1040} onClose={close}
      footer={<><p className={error || leaving ? 't-err' : 't-mut'} role={error || leaving ? 'alert' : 'status'}>{error || (leaving ? 'Nobody was added yet. Close again to leave without adding them.' : sum || 'Nobody picked yet')}</p>
        <button type="button" className="t-btn" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="t-btn t-p" disabled={busy || reading || !total} onClick={save}>{busy ? 'Adding…' : reading ? 'Reading the CVs…' : total ? `Add ${plural(total, 'candidate')}` : 'Add candidates'}</button></>}>
      <div className="t-ad" ref={start} {...zone}>
        <Preview p={p} here={m.on(p, 'acc', 'in')} picks={[...chosen, ...ready.map((v) => ({ id: v.color, fullName: v.f.fullName.trim(), color: colorOf(v.color), tech: v.tech.result ? v.tech : null, hr: v.hr.result ? v.hr : null }))]} />
        <fieldset disabled={busy} className="t-plain">
          <div className="t-ways" role="group" aria-label="Where they come from">{tab('cv', FileUp, 'Add CVs', 'Drop one or many', ready.length)}{tab('pipe', Users, 'Choose from the pipeline', m.free.length ? `${plural(m.free.length, 'person', 'people')} waiting` : 'Nobody is waiting now', chosen.length)}</div>
          {way === 'cv' ? <>
            <div className={`t-dz${rows.length ? ' t-small' : ''}${over ? ' t-on' : ''}`}><div><b className="t-r">{rows.length ? 'Drop more CVs' : 'Drop the CVs here'}</b><p className="t-mut t-sm">PDF or Word, as many as you like</p></div>
              <button type="button" className="t-btn t-p" onClick={() => input.current.click()}><Upload className="t-i" />{rows.length ? 'Choose more' : 'Choose files'}</button>
              <button type="button" className="t-btn" onClick={() => open('add', { pre: [p.id], linkedin: true })}><Link2 className="t-i" />Start from LinkedIn</button>
              <input ref={input} type="file" hidden multiple accept=".pdf,.docx" onChange={(e) => { if (e.target.files.length) take([...e.target.files]); e.target.value = '' }} /></div>
            <ul>{rows.map((v, i) => <CvRow key={v.key} v={v} p={p} isOpen={opened === v.key} setOpen={(on) => setOpened(on ? v.key : null)} twin={v.st === 'ok' && twinOf(v, i)?.f.fullName.trim()} change={(x) => { setError(''); setLeaving(false); change(v.key, x) }} remove={() => { setError(''); setLeaving(false); setRows((rs) => rs.filter((x) => x.key !== v.key)) }} why={why} picked={!!v.known && picked.includes(v.known.id)} pick={pick} mandatory={m.rules.mandatory} />)}</ul>
            {rows.some((v) => v.st === 'ok') && <p className="t-mut t-sm" style={{ marginTop: 10 }}>The interview and HR results start as passed, 4 of 5. Change them in Edit details if they are not.</p>}
          </> : <>
            <input className="t-in" type="search" style={{ width: '100%' }} placeholder="Search a name, title or skill" aria-label="Search the pipeline" value={q} onChange={(e) => setQ(e.target.value)} />
            {match.length > 0 && <><p className="t-sec">Matches {family(p.title)} ({match.length})<button type="button" className="t-lk t-sm" onClick={() => { setLeaving(false); setPicked((x) => (every ? x.filter((id) => !match.some((c) => c.id === id)) : [...new Set([...x, ...match.map((c) => c.id)])])) }}>{every ? 'Clear these' : `Select all ${match.length}`}</button></p><ul>{match.map(row)}</ul></>}
            {!match.length && !q && m.free.length > 0 && <p className="t-mut" style={{ marginTop: 14 }}>Nobody waiting has a title like {family(p.title)}.</p>}
            {other.length > 0 && <><p className="t-sec">Other titles ({other.length}){!q && match.length > 0 && <button type="button" className="t-lk t-sm" aria-expanded={others} onClick={() => setOthers(!others)}>{others ? 'Hide' : 'Show'}</button>}</p>{(others || q || !match.length) && <ul>{other.map(row)}</ul>}</>}
            {!match.length && !other.length && <p className="t-mut" style={{ marginTop: 14 }}>{q ? 'Nobody in the pipeline matches.' : 'Nobody is waiting in the pipeline. Add their CVs instead.'}</p>}
          </>}
        </fieldset>
      </div>
    </Dlg>
  )
}
