// The Talent Pool's pop-ups: adding from a CV or LinkedIn, the profile with both assessments, a position from inside,
// comparing, and every decision.
import { Suspense, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Columns2, ExternalLink, Link2, Linkedin, Plus, Upload } from 'lucide-react'
import { lazy } from '../../lib/lazy'
import { api, errorText } from '../../api'
import { useToast } from '../../context'
import { fmtDate, plainAmount } from '../../format'
import { Modal } from '../../components/ui'
import { SeniorityInput } from '../../components/Seniority'
import PhoneInput, { usePhoneProblem } from '../../components/PhoneInput'
import { phoneProblem } from '../../lib/phone'
import TakePicture, { PictureBox, linkedinUrl, openLinkedin, useBlobUrl } from '../../components/TakePicture'
import { AssessBox, Dlg, Globe, Mini, OverCoin, Picker, Stars, assessmentBody, emptyAssessment, newAssessment, overText, resultText } from './parts'
import { calm } from './scene'
import { CLIENT_STATUSES, colorOf, confetti, days, family, list, passed, posId, usePool } from './model'

const EmailViewer = lazy(() => import('../../components/Attachments'), 'EmailViewer')
const WordViewer = lazy(() => import('../../components/Attachments'), 'WordViewer')
export const years = (n) => (n == null ? 'experience not given' : `${n} year${n === 1 ? '' : 's'}`)
export const firstError = (e) => Object.values(e.fieldErrors || {})[0] || e.message

// ---------------------------------------------------------------- shared parts

export const detailsOf = (c) => ({ fullName: c?.fullName || '', role: c?.role || '', email: c?.email || '', phone: c?.phone || '', experienceYears: c?.experienceYears ?? '', skills: (c?.skills || []).join(', '), linkedin: c?.linkedin || '', seniority: c?.seniority || '', expectedSalary: c?.expectedSalary ?? '' })
export const detailsBody = (f) => ({ ...f, fullName: f.fullName.trim(), email: f.email.trim() || null, phone: f.phone.trim(), experienceYears: f.experienceYears === '' ? null : Number(f.experienceYears), expectedSalary: f.expectedSalary === '' ? null : Number(f.expectedSalary) })

/** Notes of the CV reader that no longer matter once the position's title is filled in. */
export const notesOf = (cv, title) => [...Object.values(cv.conflicts || {}), ...(cv.warnings || [])].filter((n) => !title || !/role \/ job title/.test(n))

/** cvRole: the title in their CV, offered when another one (the position's) is filled in. saved: the phone number as stored. */
export function Details({ f, setF, errors, missing, level, cvRole, saved }) {
  const { m } = usePool()
  const [phoneBad, phoneBox] = usePhoneProblem(f.phone, saved), phoneError = errors.phone || phoneBad
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const input = (k, label, props = {}, below = null) => (
    <label className="t-f">{label}<input className="t-in" value={f[k]} onChange={set(k)} aria-invalid={!!errors[k]} placeholder={missing && !f[k] ? 'Not found, add it here' : undefined} {...props} />
      {errors[k] && <span className="t-err">{errors[k]}</span>}{below}</label>
  )
  return (
    <div className="t-g2">
      {input('fullName', 'Full name', { maxLength: 150 })}{input('role', 'Job title', { maxLength: 150 }, cvRole && cvRole.trim().toLowerCase() !== f.role.trim().toLowerCase() && <span className="t-mut t-sm" style={{ display: 'block', marginTop: 4, fontWeight: 400, overflowWrap: 'anywhere' }}>In the CV: {cvRole}. <button type="button" className="t-lk t-sm" onClick={() => setF((x) => ({ ...x, role: cvRole }))}>Use it</button></span>)}
      {input('email', 'E-mail', { type: 'email' })}
      <div className="t-f">Phone<PhoneInput className="t-in" label="Phone" value={f.phone} onChange={(phone) => setF((x) => ({ ...x, phone }))} invalid={phoneError} placeholder={missing && !f.phone ? 'Not found, add it here' : undefined} {...phoneBox} />
        {phoneError && <span className="t-err">{phoneError}</span>}</div>
      <label className="t-f">Seniority<SeniorityInput className="t-in" value={f.seniority} onChange={(v) => setF((x) => ({ ...x, seniority: v }))} empty={level ? `Same as the position (${level})` : 'Same as the position'} /></label>
      {input('experienceYears', 'Years of experience', { type: 'number', min: 0, max: 60 })}{input('skills', 'Skills')}
      {input('expectedSalary', `Expected salary a month (${m.currency})`, { type: 'number', min: 0, step: '0.01', placeholder: 'Optional' })}
      <p className="t-mut t-sm" style={{ alignSelf: 'end', paddingBottom: 9 }}>The expected salary becomes their current salary when they are hired.</p>
    </div>
  )
}

/** The LinkedIn address and the button that opens it to take the picture. */
export function LinkedinField({ f, setF, errors, note, name, onBlob }) {
  const [taking, setTaking] = useState(null)
  const url = linkedinUrl(f.linkedin)
  return (
    <div style={{ marginBottom: 14 }}>
      <label className="t-f">LinkedIn profile {note && f.linkedin && <span className="t-tag t-k">{note}</span>}
        <input className="t-in" value={f.linkedin} onChange={(e) => setF((x) => ({ ...x, linkedin: e.target.value }))} placeholder="Not in the CV. Paste the address here" aria-invalid={!!errors.linkedin} /></label>
      {errors.linkedin && <span className="t-err">{errors.linkedin}</span>}
      <button type="button" className="t-btn t-s" style={{ marginTop: 8 }} disabled={!url} onClick={() => setTaking({ url, opened: openLinkedin(url) })}><Link2 className="t-i" />Open LinkedIn and take the picture</button>
      {taking && <TakePicture name={name || 'the candidate'} linkedin={taking.url} opened={taking.opened} onClose={() => setTaking(null)} onSave={async (b) => { onBlob(b); setTaking(null) }} />}
    </div>
  )
}

/** Opens a stored file: PDF and pictures in a new tab, e-mails and Word here. */
function FileViewer({ cid, file, onClose }) {
  const toast = useToast()
  const base = `/api/talent/candidates/${cid}/files`
  const download = () => api.download(`${base}/${file.id}/file?download=true`).catch((e) => toast.error('Could not download', errorText(e)))
  if (file.kind === 'IMAGE') return <Modal open onClose={onClose} title={file.fileName} width="max-w-4xl"><img src={`${base}/${file.id}/file`} alt={file.fileName} className="mx-auto max-h-[70vh] max-w-full" /></Modal>
  return <Suspense fallback={null}>{file.kind === 'EMAIL' ? <EmailViewer base={base} file={file} onClose={onClose} onOutlook={download} />
    : <WordViewer url={`${base}/${file.id}/word`} file={file} onClose={onClose} onDownload={download} />}</Suspense>
}
const viewFile = (cid, f, show) => (f.kind === 'PDF' ? window.open(`/api/talent/candidates/${cid}/files/${f.id}/file`, '_blank', 'noopener') : show(f))

/** The CV itself, as it looks. */
function CvPane({ c }) {
  const cv = c.files.find((f) => f.purpose === 'CV')
  const [src, setSrc] = useState(null), [page, setPage] = useState(null), [html, setHtml] = useState(null), [bad, setBad] = useState(false)
  const id = cv?.id
  useEffect(() => {
    setSrc(null); setPage(null); setHtml(null); setBad(false)
    if (!id) return undefined
    let gone = false, url = null
    const base = `/api/talent/candidates/${c.id}/files/${id}`
    const pdf = cv.kind === 'PDF' ? `${base}/file` : `${base}/pdf`
    fetch(pdf, { credentials: 'same-origin' }).then((r) => (r.ok ? r.blob() : null)).catch(() => null).then((b) => {
      if (gone) return
      if (b) { url = URL.createObjectURL(b); setSrc(url); setPage(pdf) } else if (cv.kind === 'WORD') api.get(`${base}/word`).then((r) => !gone && setHtml(r.html)).catch(() => !gone && setBad(true))
      else setBad(true)
    })
    return () => { gone = true; if (url) URL.revokeObjectURL(url) }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="t-cvp">
      <p className="t-sec">CV{cv && <span className="t-tag">{cv.fileName}</span>}
        {page && <a className="t-btn t-s" style={{ marginLeft: 'auto' }} href={page} target="_blank" rel="noopener noreferrer"><ExternalLink className="t-i" />Open as PDF in a new tab</a>}</p>
      {!cv ? <p className="t-mut">No CV file was kept for them.</p> : bad ? <p className="t-err">The CV could not be opened.</p>
        : src ? <iframe title={`CV of ${c.fullName}`} src={`${src}#view=FitH&navpanes=0`} /> : html != null ? <iframe title={`CV of ${c.fullName}`} sandbox="" srcDoc={html} /> : <p className="t-mut">Opening the CV…</p>}
    </div>
  )
}

/** Uploads what was attached; what fails is named, the rest is kept. */
export async function uploadAll(id, { cv, tech = [], hr = [], picture }) {
  const failed = []
  const send = async (file, purpose) => { const fd = new FormData(); fd.append('file', file); fd.append('purpose', purpose); try { await api.form(`/api/talent/candidates/${id}/files`, fd) } catch (e) { failed.push(`${file.name}: ${firstError(e)}`) } }
  if (cv) await send(cv, 'CV')
  for (const f of tech) if (f.file) await send(f.file, 'TECH')
  for (const f of hr) if (f.file) await send(f.file, 'HR')
  if (picture) { const fd = new FormData(); fd.append('file', picture, 'picture.jpg'); try { await api.form(`/api/talent/candidates/${id}/picture`, fd) } catch (e) { failed.push(`Picture: ${firstError(e)}`) } }
  return failed
}

// ---------------------------------------------------------------- adding

export function AddDlg({ pre = [], files, later: startLater, linkedin, onClose }) {
  const { m, refresh, open, toastPool, celebrate } = usePool()
  const toast = useToast()
  const [stage, setStage] = useState(files?.length ? 'reading' : 'drop')
  const [queue, setQueue] = useState(files || [])
  const [address, setAddress] = useState(''), [addressError, setAddressError] = useState(''), [blocked, setBlocked] = useState(false)
  const [f, setF] = useState(detailsOf()), [notes, setNotes] = useState([]), [known, setKnown] = useState(null)
  const [tech, setTech] = useState(newAssessment()), [hr, setHr] = useState(newAssessment())
  const [techFiles, setTechFiles] = useState([]), [hrFiles, setHrFiles] = useState([])
  const [picture, setPicture] = useState(null), [ids, setIds] = useState(pre)
  // for the pipeline: no position now, under the job title they are for
  const [later, setLater] = useState(!pre.length && (startLater || !m.positions.some((p) => !p.onHold && !m.closed(p)))), [title, setTitle] = useState(''), [from, setFrom] = useState('')
  const [error, setError] = useState(''), [errors, setErrors] = useState({}), [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const input = useRef(null), url = useBlobUrl(picture)
  const fromLinkedin = !!address
  // the job title is the position's, until someone types another one
  const [cvRole, setCvRole] = useState(''), posTitle = later ? '' : m.byPos.get(Number(ids[0]))?.title || '', filled = useRef('')
  const auto = posTitle || cvRole
  useEffect(() => { const was = filled.current; filled.current = auto; setF((x) => (!x.role.trim() || x.role === was ? { ...x, role: auto } : x)) }, [auto])

  const read = async (fs) => {
    const ok = [...fs].filter((x) => /\.(pdf|docx)$/i.test(x.name) && x.size <= 10 * 1024 * 1024)
    if (ok.length < fs.length) toast.error('Not read', 'A CV must be a PDF or Word (.docx) file up to 10 MB.')
    if (!ok.length) { if (stage === 'reading') setStage('drop'); return }
    setQueue(ok); setStage('reading')
    try {
      const { cv, known: k } = await api.upload('/api/talent/read-cv', ok[0])
      setCvRole(cv.role || ''); filled.current = posTitle || cv.role || ''
      setF({ ...detailsOf(cv), role: filled.current, linkedin: cv.linkedin || linkedinUrl(address) || '' })
      setNotes(notesOf(cv, posTitle)); setKnown(k)
    } catch (e) {
      // it can still be added by hand, with the file kept
      setCvRole(''); filled.current = posTitle
      setF({ ...detailsOf(), role: posTitle, linkedin: linkedinUrl(address) || '' }); setNotes([`${firstError(e)} Fill in the details yourself.`]); setKnown(null)
    }
    setStage('form')
  }
  useEffect(() => { if (files?.length) read(files) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const goLinkedin = () => {
    const u = linkedinUrl(address)
    if (!u) { setAddressError('Enter a profile address, like linkedin.com/in/their-name.'); return }
    setAddress(u); setAddressError(''); setBlocked(!openLinkedin(u)); setStage('linkedin')
  }
  const save = async () => {
    setErrors({})
    if (!f.fullName.trim()) { setErrors({ fullName: 'Enter their name.' }); setError('Enter their name.'); return }
    if (phoneProblem(f.phone)) { setErrors({ phone: phoneProblem(f.phone) }); setError('Check the phone number.'); return }
    if (!later && !ids.length) { setError('Pick at least one position, or keep them in the pipeline.'); return }
    if (!later && m.rules.mandatory && (!tech.result || !hr.result)) { setError('The technical interview and HR assessment are mandatory. Add both results.'); return }
    setBusy(true); setError('')
    try {
      const { id } = await api.post('/api/talent/candidates', { ...detailsBody(f), tech: assessmentBody(tech), hr: assessmentBody(hr), vacancyIds: later ? [] : ids, ...(later ? { pipelineTitle: title.trim() || null, availableFrom: from || null } : {}) })
      const failed = await uploadAll(id, { cv: queue[0], tech: techFiles, hr: hrFiles, picture })
      await refresh(id)
      if (!later) celebrate(id, ids[0])
      if (failed.length) toast.error(`${f.fullName} was added, but not everything was kept`, failed.join(' · '))
      onClose()
      toastPool(later ? `${f.fullName.trim()} is in the pipeline` : `${f.fullName.trim()} is in the pool, on ${list(ids)}`)
      if (queue.length > 1) open('add', { pre, files: queue.slice(1), later })
    } catch (e) { setErrors(e.fieldErrors || {}); setError(firstError(e)) } finally { setBusy(false) }
  }
  const zone = { onDragOver: (e) => { e.preventDefault(); e.stopPropagation(); setOver(true) }, onDragLeave: () => setOver(false), onDrop: (e) => { e.preventDefault(); e.stopPropagation(); setOver(false); if (e.dataTransfer.files.length) read(e.dataTransfer.files) } }
  const file = <input ref={input} type="file" hidden multiple accept=".pdf,.docx" onChange={(e) => { if (e.target.files.length) read(e.target.files); e.target.value = '' }} />

  if (stage === 'drop' || stage === 'reading') return (
    <Dlg title={linkedin ? 'Add from LinkedIn' : 'Add a candidate'} width={linkedin ? 640 : 860} onClose={onClose}>
      {(!linkedin || stage === 'reading') && <div className="t-drop" {...zone} style={over ? { background: 'var(--oks)' } : undefined}>
        <Mini c={{ id: 99, fullName: 'C V', color: '#5cb8ff' }} d={84} />
        {stage === 'reading' ? <p className="t-r" style={{ fontSize: 21 }} role="status">Reading {queue[0]?.name}</p> : <>
          <p className="t-r" style={{ fontSize: 21 }}>Drop the CV here</p>
          <p className="t-mut">PDF or Word. You can drop several and go through them one by one.</p>
          <div className="t-act"><button type="button" className="t-btn t-p" onClick={() => input.current.click()}><Upload className="t-i" />Choose a file</button></div>{file}</>}
      </div>}
      {stage === 'drop' && (
        <div className="t-box" style={{ margin: '16px 0 0' }}>
          <b className="t-r" style={{ fontSize: 16 }}>{linkedin ? 'Their LinkedIn profile' : 'Or start from LinkedIn'}</b>
          <p className="t-mut">Paste the address of their profile. It opens in your browser, where you are already signed in.</p>
          <div className="t-lirow">
            <input className="t-in" aria-label="LinkedIn profile address" placeholder="linkedin.com/in/their-name" value={address} onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && goLinkedin()} />
            <button type="button" className="t-btn t-p" onClick={goLinkedin}><Link2 className="t-i" />Open profile</button>
          </div>
          {addressError && <p className="t-err" role="alert" style={{ marginTop: 6 }}>{addressError}</p>}
        </div>
      )}
    </Dlg>
  )
  if (stage === 'linkedin') return (
    <Dlg title="Add from LinkedIn" sub="You do the clicks on LinkedIn. The app only reads the PDF you give it." width={640} onClose={onClose}
      footer={<><button type="button" className="t-btn" onClick={() => setBlocked(!openLinkedin(address))}><Link2 className="t-i" />{blocked ? 'Open the profile' : 'Open it again'}</button><button type="button" className="t-btn" onClick={onClose}>Cancel</button></>}>
      {blocked && <p className="t-err" role="alert" style={{ marginBottom: 10 }}>Your browser blocked the window. Allow pop-ups for this address, then open the profile.</p>}
      <ol className="t-stp">
        <li className="t-cur"><div><b>Save the profile as a PDF</b><p className="t-mut">On their page, click <b>More</b>, then <b>Save to PDF</b>.</p></div></li>
        <li><div><b>Copy their picture</b> <span className="t-tag">Optional</span><p className="t-mut">Right-click the picture and choose Copy image. You paste it in the next step. Ask them first.</p></div></li>
        <li><div><b>Drop the PDF here</b><p className="t-mut">The app fills in the name, title, experience and skills.</p>
          <div className={`t-lidrop${over ? ' t-on' : ''}`} {...zone}><button type="button" className="t-btn t-p" onClick={() => input.current.click()}><Upload className="t-i" />Choose the PDF</button>{file}</div></div></li>
      </ol>
    </Dlg>
  )
  return (
    <Dlg title="Check the details" sub={`${queue[0]?.name}${queue.length > 1 ? `, 1 of ${queue.length}` : ''}`} width={980} onClose={onClose}
      footer={<><p className="t-err" role="alert">{error}</p><button type="button" className="t-btn" onClick={onClose}>Cancel</button><button type="button" className="t-btn t-p" disabled={busy} onClick={save}>{busy ? 'Adding…' : 'Add candidate'}</button></>}>
      {known && <div className="t-box" style={{ borderColor: 'var(--warn)' }}><b>{known.fullName} is {known.discarded ? 'in the Discarded list' : 'already in the pool'}.</b>
        <p className="t-mut">{known.discarded ? 'Restore them from the Pipeline instead of adding them again.' : 'Add them to more positions instead of adding them again.'}</p>
        {!known.discarded && <button type="button" className="t-btn t-s" style={{ marginTop: 8 }} onClick={() => { onClose(); open('assign', { id: known.id }) }}>Pick positions for them</button>}</div>}
      {notes.length > 0 && <div className="t-box" style={{ background: 'var(--warns)', color: 'var(--warn)' }}>{notes.map((n) => <p key={n}>{n}</p>)}</div>}
      <div className="t-two">
        <div>
          <p className="t-sec">{fromLinkedin ? 'From their LinkedIn PDF' : 'From the CV'}</p>
          <Details f={f} setF={setF} errors={errors} missing level={m.levelOf(later ? [] : ids)} cvRole={posTitle ? cvRole : ''} />
          <div style={{ height: 12 }} />
          <LinkedinField f={f} setF={setF} errors={errors} note={fromLinkedin ? 'The page you opened' : 'Check that it is theirs'} name={f.fullName} onBlob={setPicture} />
          <PictureBox src={url} onPick={setPicture} onClear={() => setPicture(null)} hint="Shown on their bubble and profile.">
            <Mini c={{ id: 1, fullName: f.fullName || 'C V', color: colorOf(1), pic: url }} d={72} />
          </PictureBox>
          <AssessBox title="Technical interview" value={tech} onChange={setTech} files={techFiles} onFiles={setTechFiles} />
          <AssessBox title="HR assessment" value={hr} onChange={setHr} files={hrFiles} onFiles={setHrFiles} />
        </div>
        <div><p className="t-sec">Where do they go?</p>
          <span className="t-seg" style={{ marginBottom: 12 }}><button type="button" aria-pressed={!later} onClick={() => setLater(false)}>On open positions</button><button type="button" aria-pressed={later} onClick={() => setLater(true)}>In the pipeline, for later</button></span>
          {later ? <div className="t-box">
            <p className="t-mut" style={{ marginBottom: 10 }}>No open position needed. They wait under this job title, and are suggested when a position like it opens.</p>
            <label className="t-f">Pipeline<input className="t-in" list="t-families" maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={f.role.trim() ? family(f.role) : 'e.g. Backend Developer'} /></label>
            <datalist id="t-families">{m.families.map((x) => <option key={x} value={x} />)}</datalist>
            <label className="t-f" style={{ marginTop: 10 }}>Available from (optional)<input className="t-in" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          </div> : <Picker value={ids} onChange={setIds} salary={f.expectedSalary} />}</div>
      </div>
    </Dlg>
  )
}

// ---------------------------------------------------------------- profile

export function ProfileDlg({ c, onClose }) {
  const { m, canEdit: edits, refresh, toastPool } = usePool()
  const canEdit = edits && !c.hired   // hired: their employee profile is where they are changed
  const toast = useToast()
  const [f, setF] = useState(() => detailsOf(c)), [errors, setErrors] = useState({}), [error, setError] = useState('')
  const [tech, setTech] = useState(emptyAssessment(c.tech)), [hr, setHr] = useState(emptyAssessment(c.hr))
  const of = (p) => c.files.filter((x) => x.purpose === p)
  const [techFiles, setTechFiles] = useState(of('TECH')), [hrFiles, setHrFiles] = useState(of('HR'))
  const [picture, setPicture] = useState(undefined)   // undefined: as it is; null: the default; a blob: a new one
  const [busy, setBusy] = useState(false), [viewing, setViewing] = useState(null), [log, setLog] = useState(null)
  const blobUrl = useBlobUrl(picture || null)
  const pic = picture === undefined ? c.pic : blobUrl
  const cvInput = useRef(null)
  useEffect(() => { api.get(`/api/talent/candidates/${c.id}/history`).then(setLog).catch(() => setLog([])) }, [c.id])

  const save = async () => {
    if (!f.fullName.trim()) { setErrors({ fullName: 'Enter their name.' }); return }
    setBusy(true); setError(''); setErrors({})
    const base = `/api/talent/candidates/${c.id}`
    try {
      await api.put(base, { ...detailsBody(f), tech: assessmentBody(tech), hr: assessmentBody(hr) })
      const kept = new Set([...techFiles, ...hrFiles].map((x) => x.id)), failed = []
      for (const x of [...of('TECH'), ...of('HR')]) if (!kept.has(x.id)) await api.del(`${base}/files/${x.id}`).catch((e) => failed.push(`${x.fileName}: ${firstError(e)}`))
      if (picture === null && c.pic) await api.del(`${base}/picture`).catch((e) => failed.push(`Picture: ${firstError(e)}`))
      failed.push(...await uploadAll(c.id, { tech: techFiles, hr: hrFiles, picture }))
      await refresh()
      if (failed.length) toast.error('Saved, but not everything was kept', failed.join(' · ')); else toastPool(`Saved for ${f.fullName.trim()}`)
      onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); setError(firstError(e)) } finally { setBusy(false) }
  }
  const newCv = async (file) => {
    const failed = await uploadAll(c.id, { cv: file })
    if (failed.length) toast.error('Could not keep the CV', failed[0]); else { await refresh(); toastPool('CV replaced') }
  }
  const readOnly = (t, a, fs) => (
    <div className="t-box"><b>{t}</b><p>{a ? <><Stars n={a.score} /> {resultText(a)}{a.notes && <><br />{a.notes}</>}</> : 'Not added yet'}</p>
      {fs.length > 0 && <div className="t-att"><ul>{fs.map((x) => <li key={x.id}><b>{x.fileName}</b><button type="button" onClick={() => viewFile(c.id, x, setViewing)}>View</button></li>)}</ul></div>}</div>
  )
  return (
    <Dlg title={c.fullName} sub={`${c.role || 'No job title'}, ${years(c.experienceYears)}`} width={1080} onClose={onClose}
      footer={<><p className="t-err" role="alert">{error}</p><button type="button" className="t-btn" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</button>{canEdit && <button type="button" className="t-btn t-p" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>}</>}>
      <div className="t-two">
        <div>
          <CvPane c={c} />
          {canEdit && <><button type="button" className="t-btn t-s" style={{ marginTop: 10 }} onClick={() => cvInput.current.click()}><Upload className="t-i" />{of('CV').length ? 'Replace the CV' : 'Add the CV'}</button>
            <input ref={cvInput} type="file" hidden accept=".pdf,.doc,.docx" onChange={(e) => { if (e.target.files[0]) newCv(e.target.files[0]); e.target.value = '' }} /></>}
        </div>
        <div>
          {canEdit ? <>
            <Details f={f} setF={setF} errors={errors} saved={c.phone} level={m.levelOf(m.hiredFor(c) ? [m.hiredFor(c)] : m.running(c))} /><div style={{ height: 12 }} />
            <LinkedinField f={f} setF={setF} errors={errors} name={c.fullName} onBlob={setPicture} />
            <PictureBox src={pic} onPick={setPicture} onClear={() => setPicture(null)} hint="Shown on their bubble and profile."><Mini c={{ ...c, pic }} d={72} /></PictureBox>
            <AssessBox title="Technical interview" value={tech} onChange={setTech} files={techFiles} onFiles={setTechFiles} onView={(x) => viewFile(c.id, x, setViewing)} />
            <AssessBox title="HR assessment" value={hr} onChange={setHr} files={hrFiles} onFiles={setHrFiles} onView={(x) => viewFile(c.id, x, setViewing)} />
          </> : <>
            <dl className="t-facts">{[['E-mail', c.email], ['Phone', c.phone], ['Seniority', c.seniority || m.levelOf(m.hiredFor(c) ? [m.hiredFor(c)] : m.running(c))], ['Expected salary', c.expectedSalary != null && `${plainAmount(c.expectedSalary)} ${m.currency} a month`], ['Skills', c.skills.join(', ')]].filter((x) => x[1]).map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={`${k}v`}>{v}</dd>])}
              {c.linkedin && <><dt>LinkedIn</dt><dd><a className="t-lk" title="Open their LinkedIn profile" href={c.linkedin} target="_blank" rel="noopener noreferrer"><Linkedin className="t-i" aria-label="Open their LinkedIn profile" /></a></dd></>}</dl>
            {readOnly('Technical interview', c.tech, of('TECH'))}{readOnly('HR assessment', c.hr, of('HR'))}
          </>}
          <p className="t-sec">History</p>
          {log == null ? <p className="t-mut">Loading…</p> : !log.length ? <p className="t-mut">Nothing yet.</p>
            : <ul className="t-tl">{log.map((l, i) => <li key={i}>{l.details}<br /><span className="t-mut">{l.username}, {new Date(l.occurredAt).toLocaleString()}</span></li>)}</ul>}
        </div>
      </div>
      {viewing && <FileViewer cid={c.id} file={viewing} onClose={() => setViewing(null)} />}
    </Dlg>
  )
}

// ---------------------------------------------------------------- positions

export function AssignDlg({ c, onClose }) {
  const { m, act } = usePool()
  const sug = m.matches(c)
  const [ids, setIds] = useState([]), [error, setError] = useState('')
  return (
    <Dlg title={`Pick positions for ${c.fullName}`} sub={sug.length ? `${sug.length} open position${sug.length > 1 ? 's match' : ' matches'} their title: ${list(sug)}.` : 'They can be on several at once.'} onClose={onClose}
      footer={<><p className="t-err" role="alert">{error}</p><button type="button" className="t-btn" onClick={onClose}>Cancel</button><button type="button" className="t-btn t-p" onClick={async () => { if (!ids.length) { setError('Pick at least one position.'); return } if (await act.put(c, ids)) onClose() }}>Add to positions</button></>}>
      <Picker c={c} value={ids} onChange={setIds} suggested={sug} salary={c.expectedSalary ?? ''} />
    </Dlg>
  )
}

export function PositionDlg({ p, onClose }) {
  const { m, canEdit, canDecide, open, add, act, hireLink } = usePool()
  const [hot, setHot] = useState(null)
  const big = useBigR()
  const acc = m.accepted(p), closed = m.closed(p), order = ['acc', 'in', 'rej']
  const people = m.people.filter((c) => m.st(c, p)).sort((a, b) => order.indexOf(m.st(a, p)) - order.indexOf(m.st(b, p)) || (b.tech?.score || 0) - (a.tech?.score || 0))
  const pipe = !p.onHold && !closed && canEdit ? m.inPipe(p) : []
  return (
    <Dlg title={`${posId(p.id)} ${p.title}`} sub={`${p.project}${p.seniority ? `, ${p.seniority}` : ''}${p.team ? `, ${p.team} team` : ''}, ${p.replacement ? 'replacement' : 'new vacancy'}${p.poMissing ? ', no PO yet' : ''}${acc ? '' : `, open ${days(p.daysOpen)}`}`} width={980} onClose={onClose}>
      <div className="t-zoom" onPointerOver={(e) => setHot(Number(e.target.closest('[data-c]')?.dataset.c) || null)}>
        <Globe p={p} R={big} big />
        <div>
          {acc && <Joining key={`${acc.id}-${p.joining?.date}`} c={acc} p={p} />}
          {m.on(p, 'in').length > 1 && <button type="button" className="t-btn" style={{ marginBottom: 10 }} onClick={() => open('compare', { pid: p.id })}><Columns2 className="t-i" />Compare candidates</button>}
          {people.length ? <ul className="t-pp">{people.map((c) => {
            const s = m.st(c, p), w = c.apps[p.id].days
            return (
              <li key={c.id} data-c={c.id} className={hot === c.id ? 't-hot' : ''}>
                <div className="t-n"><b>{c.fullName}</b> {s === 'rej' ? <span className="t-tag t-x">Rejected</span> : s === 'acc' ? <span className="t-tag t-gold">{c.hired ? 'Accepted, waiting to join' : 'Accepted, waiting for onboarding'}</span> : acc ? <span className="t-tag">Backup</span> : null}<br />
                  <span className="t-mut t-sm">{years(c.experienceYears)}. Interview {c.tech ? `${c.tech.score || '-'}/5` : 'not added'}, HR {c.hr ? `${c.hr.score || '-'}/5` : 'not added'}{s === 'in' ? (w ? `. Waiting ${days(w)}` : '. Added today') : ''}</span>
                  {m.over(c, p) > 0 && <p className="t-overline"><OverCoin text={overText(c, p, m)} />{overText(c, p, m)}</p>}
                  {s !== 'rej' && m.offLevel(c, p) && <p className="t-sm" style={{ color: 'var(--warn)' }}>{m.offLevel(c, p)}</p>}
                  {s !== 'rej' && !c.hired && <ClientStatus c={c} p={p} />}
                  {s === 'in' && canEdit && <p style={{ marginTop: 4 }}><button type="button" className="t-lk t-sm" onClick={() => open('remove', { id: c.id, pid: p.id })}>Added by mistake? Remove</button></p>}</div>
                <button type="button" className="t-btn t-s" onClick={() => open('profile', { id: c.id })}>CV</button>
                {s === 'acc' && !c.hired && hireLink(c, p)}
                {c.hired && c.employeeId && <Link className="t-btn t-s" to={`/employees/${c.employeeId}`}>Employee profile</Link>}
                {s === 'acc' && !c.hired && canDecide && <button type="button" className="t-btn t-s t-no" onClick={() => act.unaccept(c, p)}>Undo accept</button>}
                {s === 'in' && !acc && canDecide && <><button type="button" className="t-btn t-s t-ok" disabled={p.onHold} onClick={() => open('accept', { id: c.id, pid: p.id })}>Accept</button><button type="button" className="t-btn t-s t-no" onClick={() => open('reject', { id: c.id, pid: p.id })}>Reject</button></>}
                {s !== 'acc' && !(s === 'in' && !acc && canDecide) && canEdit && !m.hiredFor(c) && !c.disc && <button type="button" className="t-btn t-s" onClick={() => open('assign', { id: c.id })}>Try another position</button>}
              </li>
            )
          })}</ul> : <p className="t-mut" style={{ padding: '20px 0' }}>Nobody is on this position yet.</p>}
          {pipe.length > 0 && <><p className="t-sec">Waiting in the pipeline for this title</p>
            <ul className="t-pp">{pipe.map((c) => <li key={c.id}><Mini c={c} d={44} /><div className="t-n"><b>{c.fullName}</b><br /><span className="t-mut t-sm">{c.role}, {years(c.experienceYears)}{c.availableFrom ? `, from ${fmtDate(c.availableFrom)}` : ''}</span></div>
              <button type="button" className="t-btn t-s" onClick={() => open('profile', { id: c.id })}>CV</button><button type="button" className="t-btn t-s t-p" onClick={() => act.put(c, [p.id])}>Add here</button></li>)}</ul></>}
          {p.onHold ? <p className="t-mut" style={{ marginTop: 12 }}>On hold: no one can be added or accepted until it is resumed.</p>
            : canEdit && !closed && <button type="button" className="t-btn t-p" style={{ marginTop: 14 }} onClick={() => { onClose(); add([p.id]) }}><Plus className="t-i" />Add a candidate here</button>}
        </div>
      </div>
    </Dlg>
  )
}

/** Half the size of the globe in a position's window, as in talent.css, so the bubbles fit it (also when a phone is turned). */
const bigR = () => (window.innerWidth <= 760 ? 115 : window.innerWidth <= 1000 ? 120 : 190)
function useBigR() {
  const [r, set] = useState(bigR)
  useEffect(() => { const on = () => set(bigR()); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on) }, [])
  return r
}

/** The accepted candidate until they join: how far they are, the joining date, and the exception to add more candidates. */
function Joining({ c, p }) {
  const { m, canDecide, act } = usePool()
  const j = p.joining || {}, more = m.more(p), T = m.rules.vanishTime
  const [date, setDate] = useState(j.date || ''), [why, setWhy] = useState(j.reason || ''), [busy, setBusy] = useState(false)
  const go = async (work) => { setBusy(true); await work(); setBusy(false) }
  const steps = [['Accepted', c.fullName, true], ['Waiting to join', j.onboarded ? 'Onboarded' : 'After onboarding', j.onboarded], ['Joined', j.date ? fmtDate(j.date) : 'No date yet', false]]
  return (
    <>
      <ol className="t-steps">{steps.map(([n, sub, on]) => <li key={n} className={on ? 't-on' : ''}><b>{n}</b><span>{sub}</span></li>)}</ol>
      <div className="t-box">
        {canDecide ? <div className="t-jd"><label>Joining date<input className="t-in" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          {date !== (j.date || '') && <button type="button" className="t-btn t-s t-p" disabled={busy} onClick={() => go(() => act.joinDate(c, p, date || null))}>{date ? 'Save the date' : 'Save as not known yet'}</button>}
          {date && date === j.date && <button type="button" className="t-lk t-sm" disabled={busy} onClick={() => setDate('')}>Not known yet</button>}</div>
          : <p><b>Joining date:</b> {j.date ? fmtDate(j.date) : 'not known yet'}</p>}
        <p className="t-sm" style={{ marginTop: 7 }}>{m.joinLate(p) ? <b style={{ color: 'var(--bad)' }}>The joining day has passed, but they aren't onboarded yet. This position stays here until they are.</b>
          : !j.date ? 'This position stays here until a date is set and has come.' : <>This position leaves the Talent Pool on <b>{fmtDate(j.date)} at {T}</b>{j.onboarded ? '.' : ', once they are onboarded.'}</>}</p>
        {c.hired && c.employeeId && canDecide && <p className="t-mut t-sm" style={{ marginTop: 5 }}>If they turn the offer down, record it on their employee profile: the position opens again here, with everyone else still on it.</p>}
      </div>
      <div className={`t-box${more ? ' t-vbox' : ''}`}>
        <label className="t-sw"><input type="checkbox" role="switch" checked={more} disabled={!canDecide || busy} onChange={(e) => { const on = e.target.checked; go(() => act.more(c, p, on, why)) }} />
          <span><b>Allow more candidates anyway</b><br /><span className="t-mut t-sm">{more ? 'Candidates can be added. Nobody else can be accepted.' : 'Closed to others while someone is accepted.'}</span></span></label>
        {more && (canDecide ? <div className="t-jd" style={{ marginTop: 9 }}><input className="t-in" style={{ flex: '1 1 180px' }} maxLength={200} placeholder="Reason (optional)" aria-label="Reason" value={why} onChange={(e) => setWhy(e.target.value)} />
          {why.trim() !== (j.reason || '') && <button type="button" className="t-btn t-s t-p" disabled={busy} onClick={() => go(() => act.more(c, p, true, why))}>Save the reason</button>}</div>
          : j.reason && <p className="t-sm" style={{ marginTop: 7 }}>Reason: {j.reason}</p>)}
      </div>
    </>
  )
}

/** Where the client stands on someone for a position: the usual steps, or words of your own. */
export function ClientStatus({ c, p }) {
  const { canEdit, act } = usePool()
  const now = c.apps[p.id]?.client || ''
  const [own, setOwn] = useState(null)
  if (!canEdit) return now ? <p className="t-sm" style={{ marginTop: 4 }}><span className="t-tag">{now}</span></p> : null
  if (own != null) return (
    <form style={{ display: 'flex', gap: 6, marginTop: 6 }} onSubmit={async (e) => { e.preventDefault(); if (await act.client(c, p, own)) setOwn(null) }}>
      <input className="t-in" autoFocus maxLength={60} aria-label="Client status in your own words" value={own} onChange={(e) => setOwn(e.target.value)} style={{ height: 32 }} /><button className="t-btn t-s">Save</button><button type="button" className="t-btn t-s" onClick={() => setOwn(null)}>Cancel</button></form>)
  return (
    <select className="t-in t-cst" aria-label={`Client status of ${c.fullName}`} value={now} onChange={(e) => (e.target.value === '~' ? setOwn(now) : act.client(c, p, e.target.value))}>
      <option value="">Client status: not set</option>{[...new Set([...CLIENT_STATUSES, now])].filter(Boolean).map((x) => <option key={x}>{x}</option>)}<option value="~">Your own words…</option></select>)
}

export function CompareDlg({ p, onClose }) {
  const { m, canDecide, open } = usePool()
  const toast = useToast()
  const all = m.on(p, 'in').sort((a, b) => (b.tech?.score || 0) + (b.hr?.score || 0) - (a.tech?.score || 0) - (a.hr?.score || 0))
  const [sel, setSel] = useState(() => all.slice(0, 3).map((c) => c.id))
  const l = all.filter((c) => sel.includes(c.id))
  const toggle = (id) => {
    if (sel.includes(id)) { if (sel.length < 3) { toast.info('Keep at least two to compare'); return } setSel(sel.filter((x) => x !== id)) } else if (sel.length > 2) toast.info('Take one out first', 'Three fit at once.'); else setSel([...sel, id])
  }
  const best = (f) => { const v = l.map(f), top = Math.max(...v); return l.map((_, i) => l.length > 1 && top > 0 && v[i] === top && v.some((x) => x < top)) }
  const common = l.length > 1 ? l[0].skills.filter((s) => l.every((c) => c.skills.some((x) => x.toLowerCase() === s.toLowerCase()))).map((s) => s.toLowerCase()) : []
  const score = (a) => (a ? <><Stars n={a.score} /> {resultText(a)}{a.notes && <><br /><span className="t-mut t-sm">{a.notes}</span></>}</> : <span className="t-mut">Not added yet</span>)
  const row = (name, f, b) => [<div key={name} className="t-h">{name}</div>, ...l.map((c, i) => <div key={`${name}${c.id}`} className={b?.[i] ? 't-best' : ''}>{f(c)}{b?.[i] && <><br /><span className="t-tag t-k">Highest</span></>}</div>)]
  return (
    <Dlg title={`Compare for ${posId(p.id)}`} sub={`${p.title}, ${p.project}`} width={940} onClose={onClose}>
      {all.length > 2 && <div className="t-who2"><span className="t-mut">Up to three at once:</span>{all.map((c) => <button key={c.id} type="button" className="t-chip t-in2" style={{ '--c': c.color, ...(sel.includes(c.id) ? { boxShadow: '0 0 0 2px var(--pri)' } : { opacity: 0.7 }) }} aria-pressed={sel.includes(c.id)} onClick={() => toggle(c.id)}><i />{c.fullName}</button>)}</div>}
      <div className="t-cmp" style={{ '--k': l.length }}>
        <div className="t-h t-t0" />{l.map((c) => <div key={c.id} className="t-t0"><Mini c={c} d={74} /><b>{c.fullName}</b><br /><span className="t-mut">{c.role}</span></div>)}
        {row('Interview', (c) => score(c.tech), best((c) => c.tech?.score || 0))}
        {row('HR', (c) => score(c.hr), best((c) => c.hr?.score || 0))}
        {l.some((c) => m.level(c, p)) && row('Seniority', (c) => <>{m.level(c, p)}{m.offLevel(c, p) && <><br /><span className="t-sm" style={{ color: 'var(--warn)' }}>The position is {p.seniority}</span></>}</>)}
        {row('Experience', (c) => years(c.experienceYears), best((c) => c.experienceYears || 0))}
        {l.some((c) => c.expectedSalary != null) && row('Expected salary', (c) => (c.expectedSalary == null ? <span className="t-mut">Not given</span> : <>{plainAmount(c.expectedSalary)} {m.currency}{m.over(c, p) > 0 && <p className="t-overline"><OverCoin text={overText(c, p, m)} />{plainAmount(m.over(c, p))} above</p>}</>))}
        {row('Skills', (c) => <span className="t-sk" style={{ margin: 0 }}>{c.skills.map((s) => <span key={s} className={`t-tag${common.includes(s.toLowerCase()) ? '' : ' t-k'}`}>{s}</span>)}</span>)}
        {row('Waiting', (c) => { const w = c.apps[p.id].days; return w ? <>{days(w)}{m.lateC(c, p) && <> <span className="t-tag t-w">Too long</span></>}</> : 'Added today' })}
        {row('Also on', (c) => list(m.running(c).filter((k) => k !== p.id)) || <span className="t-mut">No other position</span>)}
        {row('', (c) => <div className="t-act"><button type="button" className="t-btn t-s" onClick={() => open('profile', { id: c.id })}>CV and profile</button>
          {canDecide && !m.accepted(p) && <><button type="button" className="t-btn t-s t-ok" disabled={p.onHold} onClick={() => { onClose(); open('accept', { id: c.id, pid: p.id }) }}>Accept</button><button type="button" className="t-btn t-s t-no" onClick={() => { onClose(); open('reject', { id: c.id, pid: p.id }) }}>Reject</button></>}</div>)}
      </div>
      {common.length > 0 && <p className="t-mut t-sm" style={{ marginTop: 10 }}>Green skills are the ones not everyone here has.</p>}
    </Dlg>
  )
}

// ---------------------------------------------------------------- decisions

const REASONS = ["Skills don't match", 'Salary expectations', 'Not available in time', 'Client declined', 'Other']

export function RejectDlg({ c, p, onClose }) {
  const { m, act } = usePool()
  const others = m.running(c).filter((k) => k !== p.id), own = family(p.title)
  const [why, setWhy] = useState(''), [all, setAll] = useState(false), [then, setThen] = useState('PIPELINE'), [title, setTitle] = useState(own), [from, setFrom] = useState(''), [busy, setBusy] = useState(false)
  const last = !others.length || all
  const go = async () => { setBusy(true); const ok = await act.reject(c, all ? [p.id, ...others] : [p.id], { reason: why || null, then: last ? then : null, title: last ? title : null, availableFrom: last && then === 'PIPELINE' ? from || null : null }); setBusy(false); if (ok) onClose() }
  return (
    <Dlg title={`Reject ${c.fullName} for ${posId(p.id)}?`} sub={others.length ? `They stay in the running for ${list(others)}.` : 'They have no other position, so choose what happens to them.'} onClose={onClose}
      footer={<><button type="button" className="t-btn" onClick={onClose}>Cancel</button><button type="button" className="t-btn t-no" disabled={busy} onClick={go}>Reject</button></>}>
      <label className="t-f">Reason (optional)<select className="t-in" value={why} onChange={(e) => setWhy(e.target.value)}><option value="">No reason given</option>{REASONS.map((r) => <option key={r}>{r}</option>)}</select></label>
      {others.length > 0 && <label style={{ display: 'flex', gap: 8, marginTop: 12 }}><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Reject for all their positions</label>}
      {last && <div className="t-opt">
        <label><input type="radio" name="t-then" checked={then === 'PIPELINE'} onChange={() => setThen('PIPELINE')} /><span style={{ flex: 1 }}><b>Keep in the pipeline</b><br /><span className="t-mut t-sm">They wait under their job title and are suggested when a position like it opens.</span>
          <span className="t-g2" style={{ marginTop: 9 }}><span className="t-f2"><span className="t-sm">Pipeline</span><select className="t-in" style={{ width: '100%' }} aria-label="Pipeline" value={title} onChange={(e) => setTitle(e.target.value)}>{[...new Set([own, ...m.families])].map((x) => <option key={x}>{x}</option>)}</select></span>
            <span className="t-f2"><span className="t-sm">Available from (optional)</span><input className="t-in" style={{ width: '100%' }} type="date" aria-label="Available from" value={from} onChange={(e) => setFrom(e.target.value)} /></span></span></span></label>
        <label><input type="radio" name="t-then" checked={then === 'DISCARD'} onChange={() => setThen('DISCARD')} /><span><b>Discard</b><br /><span className="t-mut t-sm">Leaves the pool completely. You can still restore them for {m.rules.discardedKeptDays} days.</span></span></label>
      </div>}
    </Dlg>
  )
}

export function AcceptDlg({ c, p, onClose }) {
  const { m, act, open } = usePool()
  const [busy, setBusy] = useState(false)
  const miss = [!passed(c.tech) && 'technical interview', !passed(c.hr) && 'HR assessment'].filter(Boolean)
  if (m.rules.mandatory && miss.length) return (
    <Dlg title="Not ready to accept yet" width={480} onClose={onClose} footer={<><button type="button" className="t-btn" onClick={onClose}>Close</button><button type="button" className="t-btn t-p" onClick={() => { onClose(); open('profile', { id: c.id }) }}>Open their profile</button></>}>
      <p>{c.fullName} needs a passed {miss.join(' and ')} first. These are mandatory right now.</p>
    </Dlg>
  )
  const others = m.running(c).filter((k) => k !== p.id), emptied = others.map((k) => m.byPos.get(k)).filter((o) => o && !o.onHold && m.on(o, 'in').length === 1).map((o) => o.id)
  const backup = m.on(p, 'in').length - 1
  return (
    <Dlg title={`Accept ${c.fullName} for ${posId(p.id)}?`} sub={`${p.title}, ${p.project}`} onClose={onClose}
      footer={<><button type="button" className="t-btn" onClick={onClose}>Cancel</button><button type="button" className="t-btn t-ok" disabled={busy} onClick={async () => { setBusy(true); const ok = await act.accept(c, p, others, emptied); setBusy(false); if (ok) onClose() }}>Accept</button></>}>
      <ul className="t-apps">
        <li>{others.length ? `They leave ${list(others)}.` : 'They are not on any other position.'}</li>
        {emptied.length > 0 && <li style={{ color: 'var(--warn)' }}><b>{list(emptied)} will need candidates again.</b></li>}
        {m.over(c, p) > 0 && <li className="t-overline"><OverCoin text={overText(c, p, m)} />{overText(c, p, m)}</li>}
        {m.offLevel(c, p) && <li style={{ color: 'var(--warn)' }}>{m.offLevel(c, p)}</li>}
        <li className="t-mut">They then wait for onboarding, and this position stays here, closed to others, until they join.</li>
        {backup > 0 && <li>{backup} other candidate{backup > 1 ? 's' : ''} on {posId(p.id)} stay{backup > 1 ? '' : 's'} as backup.</li>}
        {miss.length > 0 && <li className="t-mut">Not passed or not added yet: {miss.join(', ')}. It's preferred, not required.</li>}
      </ul>
    </Dlg>
  )
}

/** The celebration after an acceptance, and the way on to the hiring form. */
export function PartyDlg({ c, p, left, emptied, onClose }) {
  const { act, hireLink } = usePool()
  const canvas = useRef(null)
  useEffect(() => {
    if (calm()) return undefined
    const v = canvas.current, x = v.getContext('2d')
    v.width = window.innerWidth; v.height = window.innerHeight
    const ps = Array.from({ length: 150 }, (_, i) => { const a = Math.random() * 6.28, s = 3 + Math.random() * 11; return { x: v.width / 2, y: v.height * 0.42, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 4, r: 4 + Math.random() * 9, c: confetti[i % 8] } })
    let n = 0, raf = 0
    const draw = () => {
      if (n++ > 420) return
      x.clearRect(0, 0, v.width, v.height); x.globalAlpha = Math.max(0, 1 - n / 420)
      for (const o of ps) {
        o.vx *= 0.985; o.vy = o.vy * 0.985 + 0.1; o.x += o.vx; o.y += o.vy
        const g = x.createRadialGradient(o.x - o.r * 0.3, o.y - o.r * 0.3, 0, o.x, o.y, o.r)
        g.addColorStop(0, '#fff'); g.addColorStop(0.5, o.c); x.fillStyle = g
        x.beginPath(); x.arc(o.x, o.y, o.r, 0, 7); x.fill()
      }
      raf = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <Dlg party title={`${c.fullName} got it`} onClose={onClose}>
      <div className="t-rays" /><canvas ref={canvas} />
      <div className="t-pc">
        <Mini c={c} st="acc" d={170} />
        <h2>{c.fullName} got it!</h2><p>{posId(p.id)}, {p.title}, {p.project}</p>
        {left.length > 0 && <p>Left {list(left)}.{emptied.length > 0 && <> <b>{list(emptied)} need{emptied.length > 1 ? '' : 's'} candidates again.</b></>}</p>}
        <div className="t-act">{hireLink(c, p, true)}<button type="button" className="t-btn" onClick={async () => { if (await act.unaccept(c, p)) onClose() }}>Undo</button><button type="button" className="t-btn" onClick={onClose}>Later</button></div>
      </div>
    </Dlg>
  )
}

/** Put on a position, or in the pool, by mistake: no decision about them, just taken back. */
export function RemoveDlg({ c, p, onClose }) {
  const { m, canDecide, act } = usePool()
  const others = m.running(c).filter((k) => k !== p?.id), out = m.mayRemove(c, canDecide)
  const [all, setAll] = useState(!p), [busy, setBusy] = useState(false)
  const go = async () => { setBusy(true); const ok = await (all ? act.mistake(c) : act.toPipeline(c, p)); setBusy(false); if (ok) onClose() }
  return (
    <Dlg title={`Remove ${c.fullName}${p ? ` from ${posId(p.id)}` : ''}?`} sub="For someone added by mistake. It isn't a rejection." onClose={onClose}
      footer={<><button type="button" className="t-btn" onClick={onClose}>Cancel</button><button type="button" className="t-btn t-no" disabled={busy} onClick={go}>{all ? 'Remove from the pool' : `Take off ${posId(p.id)}`}</button></>}>
      <div className="t-opt" style={{ marginTop: 0 }}>
        {p && <label><input type="radio" name="t-rm" checked={!all} onChange={() => setAll(false)} /><span><b>Only take them off {posId(p.id)}</b><br /><span className="t-mut t-sm">{others.length ? `They stay on ${list(others)}.` : 'They wait in the pipeline.'}</span></span></label>}
        {out && <label><input type="radio" name="t-rm" checked={all} onChange={() => setAll(true)} /><span><b>Remove them from the Talent Pool</b><br /><span className="t-mut t-sm">{others.length ? `Also off ${list(others)}. ` : ''}You can restore them from Discarded, in the Pipeline view, for {m.rules.discardedKeptDays} days. Then their CV and details are deleted for good.</span></span></label>}
      </div>
    </Dlg>
  )
}

export function DiscardDlg({ c, erase, onClose }) {
  const { m, act } = usePool()
  const [busy, setBusy] = useState(false)
  return (
    <Dlg title={erase ? `Delete ${c.fullName} for good?` : `Discard ${c.fullName}?`} sub={erase ? undefined : 'They leave the pipeline and the pool.'} width={480} onClose={onClose}
      footer={<><button type="button" className="t-btn" onClick={onClose}>Cancel</button><button type="button" className="t-btn t-no" disabled={busy} onClick={async () => { setBusy(true); const ok = await (erase ? act.erase(c) : act.discard(c)); setBusy(false); if (ok) onClose() }}>{erase ? 'Delete for good' : 'Discard'}</button></>}>
      <p>{erase ? "Their CV, attachments and assessments are deleted now. This can't be undone." : `You can restore them from the Discarded list for ${m.rules.discardedKeptDays} days. After that their CV and details are deleted for good.`}</p>
    </Dlg>
  )
}
