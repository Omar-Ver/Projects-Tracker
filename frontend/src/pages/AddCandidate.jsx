import { SeniorityInput } from '../components/Seniority'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { UploadCloud, FileText, Wand2, ShieldCheck, ShieldAlert, Loader2, Sparkles, Briefcase, UserPlus, AlertTriangle, RefreshCw, IdCard, Mail, CalendarDays, Wallet, Linkedin } from 'lucide-react'
import { linkedinUrl } from '../components/TakePicture'
import { api, qs } from '../api'
import { useAuth, useSystem, useToast } from '../context'
import { contractEndFromHire, fmtDate, money, posId } from '../format'
import { Field, PageHeader, useDebounced } from '../components/ui'
import { TeamInput } from '../components/Teams'
import { BlacklistedAddDialog, sendForApproval } from '../components/Blacklist'
import PhoneInput, { usePhoneProblem } from '../components/PhoneInput'
import { phoneProblem } from '../lib/phone'

const EMPTY = { employeeId: '', fullName: '', email: '', phone: '', linkedin: '', role: '', hireDate: '', monthlySalary: '', experienceYears: '', skills: '', shortName: '', team: '', recruiter: '', seniority: '', noticePeriod: '', positionBudget: '', contractEndDate: '', resignedOn: '' }

// One-click demo presets (mirror the seeded data so the duplicate rules can be tried instantly).
const PRESETS = [
  { key: 'valid', label: 'Valid candidate', tone: 'emerald',
    data: { fullName: 'Aisha Khan', email: 'aisha.khan@example.com', phone: '+1 (555) 321-7788', role: 'Senior Java Developer', experienceYears: 7, skills: 'Java, Spring Boot, AWS, Kafka', monthlySalary: 6900 } },
  { key: 'dup', label: 'Duplicate (active employee)', tone: 'amber',
    data: { fullName: 'Sarah M. Duplicate', email: ' Sarah.Mitchell@Example.com ', phone: '+1 555 010 1001', role: 'Senior Java Developer', experienceYears: 9, skills: 'Java, Spring', monthlySalary: 7000 } },
  { key: 'resigned', label: 'Phone of a resigned employee', tone: 'rose',
    data: { fullName: 'Mike Brownson', email: 'mike.brownson@example.com', phone: '+1-555-010-6006', role: 'Business Analyst', experienceYears: 6, skills: 'BPMN, SQL', monthlySalary: 5000 } },
]

const LABELS = { employeeId: 'employee ID', fullName: 'full name', role: 'role', seniority: 'seniority', hireDate: 'hire date' }

export default function AddCandidate() {
  const { can, user } = useAuth()   // salary and position budget fields follow the role's field access
  // the recruiter is whoever fills the form, unless they change it
  const me = user?.fullName || ''
  const toast = useToast()
  const navigate = useNavigate()
  const { date, refresh } = useSystem()
  const [params] = useSearchParams()
  const [form, setForm] = useState(() => ({ ...EMPTY, recruiter: me }))
  const endByHand = useRef(false)   // contract end typed in by hand: stop following the hire date
  // contract end follows the hire date (including the default hire date and resume parsing)
  useEffect(() => {
    if (endByHand.current || !form.hireDate || hireUnknown) return
    const end = contractEndFromHire(form.hireDate, date?.systemDate)
    setForm((f) => (f.contractEndDate === end ? f : { ...f, contractEndDate: end }))
  }, [form.hireDate, date?.systemDate])
  const [autoId, setAutoId] = useState(true)
  const [unitPrice, setUnitPrice] = useState('')   // optional special unit price (blank = the line's / vacancy's)
  const [conflicts, setConflicts] = useState({})
  const [blMatch, setBlMatch] = useState(null)        // the phone / e-mail belongs to a blacklisted person
  const [blDialog, setBlDialog] = useState(false)
  const [blSending, setBlSending] = useState(false)
  const [serverErrors, setServerErrors] = useState({})
  const [checking, setChecking] = useState(false)
  const [options, setOptions] = useState([])
  const [allocMode, setAllocMode] = useState(params.get('vacancy') || (!can.emp.add && can.emp.fill) ? 'vacancy' : 'line')
  const [project, setProject] = useState('')
  const [poNumber, setPoNumber] = useState('')
  const [showPoStart, setShowPoStart] = useState(false)
  const [vacProject, setVacProject] = useState('')
  const [vacTitle, setVacTitle] = useState('')
  const [lineItemId, setLineItemId] = useState('')
  const [vacancyId, setVacancyId] = useState(params.get('vacancy') || '')
  const [poStartDate, setPoStartDate] = useState('')
  // the hiring date isn't known yet: the position is filled now, the date set later (with reminders)
  const [hireUnknown, setHireUnknown] = useState(() => !!params.get('talent'))   // from the Talent Pool: waiting to join until a date is given
  const [parsed, setParsed] = useState(null)
  const [resumeFile, setResumeFile] = useState(null)   // the resume parsed: saved as the caliber CV once they are added
  const [parsing, setParsing] = useState(false)
  // hired from the Talent Pool: the accepted candidate this form starts from
  const [talent, setTalent] = useState(null)
  const talentId = params.get('talent')
  useEffect(() => {
    if (!talentId) return
    let gone = false
    api.get(`/api/talent/hire/${talentId}`).then((t) => {
      if (gone) return
      // the position's own job title wins over the candidate's, as for every vacancy: theirs only fills an empty box
      if (!autoRole.current.role) autoRole.current.role = t.role || null
      if (t.joinDate) setHireUnknown(false)   // the joining date set in the pool
      setTalent(t); setAllocMode('vacancy'); setVacancyId(String(t.vacancyId))
      setForm((f) => ({ ...f, fullName: t.fullName, email: t.email || '', phone: t.phone || '', linkedin: t.linkedin || '', seniority: t.seniority || f.seniority, role: f.role || t.role || '', hireDate: t.joinDate || f.hireDate, experienceYears: t.experienceYears ?? '', skills: t.skills || '', monthlySalary: t.expectedSalary ?? '' }))
    }).catch((e) => !gone && toast.error('Could not start from the Talent Pool', e.message))
    return () => { gone = true }
  }, [talentId]) // eslint-disable-line react-hooks/exhaustive-deps
  const [dragOver, setDragOver] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const fileRef = useRef()

  // defaults: next Employee ID, hire date = system date, allocation options
  const loadNextId = () => api.get('/api/employees/next-id').then((r) => setForm((f) => ({ ...f, employeeId: r.employeeId }))).catch(() => {})
  useEffect(() => { if (autoId) loadNextId() }, [autoId])
  useEffect(() => { if (date && !form.hireDate && !talentId) setForm((f) => ({ ...f, hireDate: date.systemDate })) }, [date]) // eslint-disable-line
  // full lines are listed too: a new hire there can only replace someone on the line
  // someone entered after they already left (resignation date passed) can be put on any line, closed POs too
  // a contract end that has already passed (no resignation date) means the same: they left on it, added as history
  const contractEnded = !form.resignedOn && !!form.contractEndDate && !!date?.systemDate && form.contractEndDate < date.systemDate
  const pastLeaver = (!!form.resignedOn && !!date?.systemDate && form.resignedOn <= date.systemDate) || contractEnded
  useEffect(() => {
    // positions without a PO yet are offered only to people allowed to onboard before the PO arrives
    api.get('/api/allocation-options?includeFull=true' + (pastLeaver ? '&forHistory=true' : can.hireWithoutPo ? '&withoutPo=true' : '')).then(setOptions).catch(() => {})
  }, [pastLeaver]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- one position, one person: a line that already has people (or an open vacancy) asks "is this a replacement?"
  const [occ, setOcc] = useState(null)          // who holds the chosen line
  const [replaces, setReplaces] = useState('')  // '' (not answered) | 'extra' | employee pk
  const [leaverLwd, setLeaverLwd] = useState('')
  // everyone the hire can replace: people on this line, and anyone leaving / gone and not replaced yet
  const [candidates, setCandidates] = useState([])
  useEffect(() => {
    setOcc(null); setReplaces(''); setLeaverLwd(''); setCandidates([])
    if (allocMode !== 'line' || !lineItemId) return
    let cancel = false
    api.get(`/api/po-lines/${lineItemId}/occupancy`).then((r) => !cancel && setOcc(r)).catch(() => {})
    api.get('/api/employees/replacement-candidates' + qs({ lineItemId })).then((r) => !cancel && setCandidates(r)).catch(() => {})
    return () => { cancel = true }
  }, [allocMode, lineItemId])

  // ---- real-time duplicate check (debounced) on Employee ID, email, phone
  const checkInput = useMemo(() => ({ employeeId: form.employeeId, email: form.email, phone: form.phone }),
    [form.employeeId, form.email, form.phone])
  const key = useDebounced(checkInput, 400)
  useEffect(() => {
    if (!key.employeeId && !key.email && !key.phone) { setConflicts({}); setBlMatch(null); return }
    let cancel = false
    setChecking(true)
    api.get('/api/employees/check-unique' + qs(key))
      .then((r) => { if (!cancel) { setConflicts(r.conflicts || {}); setBlMatch(r.blacklisted || null) } })
      .catch(() => {})
      .finally(() => !cancel && setChecking(false))
    return () => { cancel = true }
  }, [key])

  const lineOptions = options.filter((o) => o.type === 'LINE_ITEM')
  const vacancyOptions = options.filter((o) => o.type === 'VACANCY')
  // line items: Project → PO (only that project's POs) → line
  const projectNames = [...new Set(lineOptions.map((o) => o.projectName))].sort((a, b) => a.localeCompare(b))
  const projectPos = [...new Set(lineOptions.filter((o) => o.projectName === project).map((o) => o.poNumber))].sort()
  const freeOn = (po) => lineOptions.filter((o) => o.poNumber === po && o.projectName === project).reduce((n, o) => n + o.availableSlots, 0)
  const pickProject = (p) => {
    setProject(p); setLineItemId('')
    const pos = [...new Set(lineOptions.filter((o) => o.projectName === p).map((o) => o.poNumber))]
    setPoNumber(pos.length === 1 ? pos[0] : '')      // one PO for this project: pick it
  }
  // vacancies: Project → Opening (job title) → PO number & line (picked automatically when there is only one)
  const titleOf = (o) => o.title || o.description
  const vacProjects = [...new Set(vacancyOptions.map((o) => o.projectName))].sort((a, b) => a.localeCompare(b))
  const vacTitles = [...new Set(vacancyOptions.filter((o) => o.projectName === vacProject).map(titleOf))].sort((a, b) => a.localeCompare(b))
  const vacMatches = vacancyOptions.filter((o) => o.projectName === vacProject && titleOf(o) === vacTitle)
    // positions without a PO yet have no PO number or line: they sort last, by vacancy #
    .sort((a, b) => (!a.poNumber) - (!b.poNumber) || (a.poNumber || '').localeCompare(b.poNumber || '')
      || String(a.lineNumber ?? '').localeCompare(String(b.lineNumber ?? ''), undefined, { numeric: true }) || (a.vacancyId || 0) - (b.vacancyId || 0))
  const countIn = (title) => vacancyOptions.filter((o) => o.projectName === vacProject && titleOf(o) === title).length
  const pickVacProject = (p) => {
    setVacProject(p)
    const titles = [...new Set(vacancyOptions.filter((o) => o.projectName === p).map(titleOf))]
    pickVacTitle(titles.length === 1 ? titles[0] : '', p)
  }
  const pickVacTitle = (t, p = vacProject) => {
    setVacTitle(t)
    const m = vacancyOptions.filter((o) => o.projectName === p && titleOf(o) === t)
    setVacancyId(t && m.length === 1 ? String(m[0].vacancyId) : '')
  }
  // a vacancy chosen elsewhere (e.g. "Hire" from the vacancies list) fills in its project and opening
  useEffect(() => {
    if (!vacancyId || vacProject) return
    const v = vacancyOptions.find((o) => String(o.vacancyId) === String(vacancyId))
    if (v) { setVacProject(v.projectName); setVacTitle(titleOf(v)) }
  }, [vacancyId, options]) // eslint-disable-line react-hooks/exhaustive-deps
  const selected = allocMode === 'vacancy'
    ? vacancyOptions.find((o) => String(o.vacancyId) === String(vacancyId))
    : lineOptions.find((o) => String(o.lineItemId) === String(lineItemId))

  // Pre-fill the position budget from the chosen PO line (or vacancy). An amount the user typed is never overwritten;
  // one we filled in is replaced when they pick another line.
  const autoBudget = useRef(null)      // the value we last filled in automatically
  const selectedKey = selected ? `${selected.type}:${selected.vacancyId ?? selected.lineItemId}` : ''
  useEffect(() => { setUnitPrice('') }, [selectedKey])   // a special price belongs to the line it was typed for
  useEffect(() => {
    const next = selected?.positionBudget != null ? String(selected.positionBudget) : ''
    setForm((f) => {
      const untouched = f.positionBudget === '' || f.positionBudget === autoBudget.current
      if (!untouched) return f
      autoBudget.current = next || null
      return { ...f, positionBudget: next }
    })
  }, [selectedKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // a vacancy with a team: the new hire joins it (unless a team was typed already)
  useEffect(() => {
    if (selected?.team) setForm((f) => (f.team ? f : { ...f, team: selected.team }))
  }, [selectedKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const budgetFromLine = autoBudget.current != null && form.positionBudget === autoBudget.current && selected

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }))
    setServerErrors((s) => ({ ...s, [k]: undefined }))
  }

  // a blacklisted person who has left: their phone / e-mail doesn't block the form; saving asks to send it for approval
  const blFields = blMatch?.canRequest ? blMatch.fields || [] : []
  const errorFor = (k) => (blMatch && (blMatch.fields || []).includes(k)
    ? `Belongs to ${blMatch.fullName} (${blMatch.employeeId}), who is blacklisted: adding needs approval.`
    : conflicts[k] || serverErrors[k])
  const allocationMissing = !selected
  const hasConflicts = Object.keys(conflicts).some((k) => !blFields.includes(k))
  const occupied = !pastLeaver && allocMode === 'line' && occ && (occ.people.length > 0 || occ.openVacancies.length > 0)
  // the person this hire replaces: on the line (the question below) or anyone picked in the "Replacing" list
  const leaver = allocMode === 'line' && replaces && replaces !== 'extra'
    ? (occ?.people.find((p) => String(p.employeePk) === replaces)
      || (() => { const c = candidates.find((x) => String(x.employeePk) === replaces); return c && { ...c, name: c.fullName } })())
    : null
  const levelNeeded = !pastLeaver && (allocMode === 'vacancy' || !!leaver)   // a position is filled at a known level
  const required = ['employeeId', 'fullName', 'role', ...(levelNeeded ? ['seniority'] : []), ...(hireUnknown ? [] : ['hireDate'])]
  const missing = required.filter((k) => !String(form[k] || '').trim())
  // a replacement takes over the role (and seniority) of the person replaced, or of the vacancy: filled in for them.
  // What the user typed is kept; what we filled in is swapped when they pick someone else.
  const takeOver = leaver ? { role: leaver.role, seniority: leaver.seniority, from: leaver.name }
    : selected?.type === 'VACANCY' && (selected.role || selected.seniority)
      ? { role: selected.role, seniority: selected.seniority, from: selected.vacatedByEmployeeId ? `the person who left (${selected.vacatedByEmployeeId})` : `vacancy ${posId(selected.vacancyId)}` }
      : null
  const autoRole = useRef({ role: null, seniority: null })
  const takeOverKey = takeOver ? `${takeOver.role}|${takeOver.seniority}` : ''
  useEffect(() => {
    setForm((f) => {
      const next = { ...f }
      for (const k of ['role', 'seniority']) {
        const untouched = !String(f[k] || '').trim() || f[k] === autoRole.current[k]
        if (!untouched) continue
        const v = takeOver?.[k] || (f[k] === autoRole.current[k] ? '' : f[k])
        next[k] = v; autoRole.current[k] = v || null
      }
      return next
    })
  }, [takeOverKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const roleTaken = takeOver?.role && form.role === takeOver.role
  const seniorityTaken = takeOver?.seniority && form.seniority === takeOver.seniority
  const offLevel = takeOver?.seniority && form.seniority.trim() && form.seniority.trim().toLowerCase() !== takeOver.seniority.toLowerCase()
  const [phoneBad, phoneBox] = usePhoneProblem(form.phone), phoneWrong = !!phoneProblem(form.phone)
  const badLinkedin = !!form.linkedin.trim() && !linkedinUrl(form.linkedin)

  const answerMissing = (occupied && !replaces) || (leaver?.status === 'HIRED' && !leaverLwd)
  const canSubmit = !missing.length && !badLinkedin && !phoneWrong && !allocationMissing && !answerMissing && !hasConflicts && !checking && !submitting

  // ---- resume upload
  const handleFile = async (file) => {
    if (!file) return
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) { toast.error('Unsupported file', 'Upload a PDF, DOCX or TXT resume.'); return }
    setParsing(true)
    try {
      const r = await api.upload('/api/resumes/parse', file)
      setResumeFile(/\.(pdf|docx)$/i.test(file.name) ? file : null)
      applyParsed(r)
      if (Object.keys(r.conflicts || {}).length) toast.warning('Possible duplicate detected', Object.values(r.conflicts)[0])
      else toast.success('Resume parsed', `${r.fullName || 'Candidate'} — review the pre-filled fields before saving.`)
    } catch (e) {
      toast.error('Could not parse resume', e.message)
    } finally { setParsing(false) }
  }

  const applyParsed = (r) => {
    setParsed({ fileName: r.fileName, skills: r.skills || [], warnings: r.warnings || [], preview: r.textPreview })
    setForm((f) => ({
      ...f,
      fullName: r.fullName || f.fullName, email: r.email || f.email, phone: r.phone || f.phone, linkedin: r.linkedin || f.linkedin, // a replacement keeps the role of the person replaced, whatever the CV says
      role: f.role && f.role === autoRole.current.role ? f.role : r.role || f.role,
      experienceYears: r.experienceYears ?? f.experienceYears, skills: (r.skills || []).join(', ') || f.skills,
    }))
    setConflicts(r.conflicts || {})
    setServerErrors({})
  }

  const applyPreset = (p) => {
    setResumeFile(null)
    applyParsed({ fileName: `${p.label} (test preset)`, ...p.data, skills: p.data.skills.split(', '), warnings: [] })
    setForm((f) => ({ ...f, monthlySalary: p.data.monthlySalary }))
    // pick a sensible allocation so the only blocker left is the duplicate rule
    const free = lineOptions.filter((o) => o.availableSlots > 0)
    const match = free.find((o) => o.description === p.data.role) || free[0]
    if (match && allocMode === 'line' && !lineItemId) { setProject(match.projectName); setPoNumber(match.poNumber); setLineItemId(String(match.lineItemId)) }
  }

  const reset = () => {
    endByHand.current = false
    setResumeFile(null); setTalent(null); setHireUnknown(false)
    setForm({ ...EMPTY, recruiter: me, hireDate: date?.systemDate || '' }); setParsed(null); setConflicts({}); setServerErrors({}); setBlMatch(null)
    if (autoId) loadNextId()
  }

  // send the re-hire of the blacklisted person (with what was entered here) for approval
  const sendBlacklisted = async () => {
    setBlSending(true)
    try {
      const where = selected ? (selected.type === 'VACANCY'
        ? `position ${posId(selected.vacancyId)} (${selected.title || selected.description})`
        : `${selected.poNumber} line ${selected.lineNumber}`) : 'no position'
      const rehire = {
        hireDate: form.hireDate,
        employeeId: autoId ? null : form.employeeId.trim() || null,
        role: form.role.trim() || null,
        team: form.team || null,
        monthlySalary: form.monthlySalary === '' ? null : Number(form.monthlySalary),
        positionBudget: form.positionBudget === '' ? null : Number(form.positionBudget),
        lineItemId: allocMode === 'line' && lineItemId ? Number(lineItemId) : null,
        vacancyId: allocMode === 'vacancy' && vacancyId ? Number(vacancyId) : null,
        replacesEmployeeId: leaver ? leaver.employeePk : null,
        replacedLastWorkingDay: leaver?.status === 'HIRED' ? leaverLwd || null : null,
        note: `Added again through Add candidate as "${form.fullName.trim()}".`,
      }
      const summary = [`Add candidate "${form.fullName.trim()}"`, form.role && `as ${form.role.trim()}`, `from ${fmtDate(form.hireDate)}`, `on ${where}`,
        leaver && `replacing ${leaver.name}`].filter(Boolean).join(' · ')
      await sendForApproval(blMatch.employeePk, 'ADD', rehire, summary)
      toast.success('Sent for approval', `${blMatch.fullName} will be added once approved; you'll be told in the bell either way.`)
      setBlDialog(false); reset()
    } catch (err) { toast.error('Could not send it', Object.values(err.fieldErrors || {})[0] || err.message) } finally { setBlSending(false) }
  }

  const submit = async (e) => {
    e.preventDefault()
    if (allocationMissing) { setServerErrors((s) => ({ ...s, allocation: 'Select a PO Number and Line Item (or an open vacant position).' })); toast.error('PO allocation required', 'Every hire must be linked to a PO line item.'); return }
    if (blMatch) { setBlDialog(true); return }
    setSubmitting(true)
    try {
      const body = {
        ...form,
        employeeId: form.employeeId.trim(),
        autoGenerateId: autoId,
        monthlySalary: form.monthlySalary === '' ? null : Number(form.monthlySalary),
        experienceYears: form.experienceYears === '' ? null : Number(form.experienceYears),
        lineItemId: allocMode === 'line' ? Number(lineItemId) : null,
        vacancyId: allocMode === 'vacancy' ? Number(vacancyId) : null,
        hireDate: hireUnknown ? null : form.hireDate,
        hireDatePending: hireUnknown || null,
        poStartDate: hireUnknown ? null : poStartDate || null,
        unitPrice: unitPrice === '' || !selected?.poNumber ? null : Number(unitPrice),
        replacesEmployeeId: leaver ? leaver.employeePk : null,
        replacedLastWorkingDay: leaver?.status === 'HIRED' ? leaverLwd || null : null,
        additionalHeadcount: occupied && replaces === 'extra' ? true : null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        talentCandidateId: talent?.candidateId ?? null,
        linkedin: form.linkedin.trim(),
        extra: {
          shortName: form.shortName, team: form.team, recruiter: form.recruiter, seniority: form.seniority, noticePeriod: form.noticePeriod,
          positionBudget: form.positionBudget === '' ? null : Number(form.positionBudget),
          // with no hiring date the contract end is worked out once it is set (unless typed by hand)
          contractEndDate: hireUnknown && !endByHand.current ? null : form.contractEndDate || null,
          resignedOn: hireUnknown ? null : form.resignedOn || null,
        },
      }
      ;['shortName', 'team', 'recruiter', 'seniority', 'noticePeriod', 'positionBudget', 'contractEndDate', 'resignedOn'].forEach((k) => delete body[k])
      const created = await api.post('/api/employees', body)
      // someone entered with a past resignation date is already off the PO: their line is in the history
      const a = created.currentAssignment || created.poHistory?.[0]
      const where = a ? `${a.poNumber} line ${a.lineNumber}` : selected?.poNumber ? 'the PO' : `${selected?.projectName || 'the project'} (no PO yet)`
      toast.success('Employee onboarded', created.status === 'RESIGNED'
        ? `${created.employeeId} · ${created.fullName} recorded on ${where}, resigned ${created.lastWorkingDay}`
        : `${created.employeeId} · ${created.fullName} assigned to ${where}`)
      if (allocMode === 'vacancy') toast.info('Vacancy filled', `Vacant position ${posId(vacancyId)} is now closed.`)
      if (leaver) toast.info('Replacement recorded', `${created.fullName} replaces ${leaver.name} (${leaver.employeeId}) on ${where}.`)
      // the resume they were added from: kept on their profile as the caliber CV
      if (resumeFile) {
        const fd = new FormData(); fd.append('file', resumeFile)
        await api.form(`/api/employees/${created.id}/attachments/resume-cv`, fd)
          .then(() => toast.info('Caliber CV saved', `${resumeFile.name} is on ${created.fullName}'s profile, marked as the caliber CV.`))
          .catch((e) => toast.warning('Resume not saved', `${created.fullName} was added, but the resume couldn't be kept: ${e.message}`))
      }
      refresh()
      // from the Talent Pool: back there, where they now wait to join
      navigate(talent && can.see.talent ? '/talent' : `/employees/${created.id}`)
    } catch (err) {
      // blacklisted (the live check hadn't caught it yet): ask to send it for approval
      if (err.fieldErrors?.blacklisted) {
        const r = await api.get('/api/employees/check-unique' + qs({ email: form.email, phone: form.phone })).catch(() => null)
        if (r?.blacklisted) { setBlMatch(r.blacklisted); setBlDialog(true); return }
      }
      setServerErrors(err.fieldErrors || {})
      toast.error(err.status === 409 ? 'Duplicate detected' : 'Could not save', Object.values(err.fieldErrors || {})[0] || err.message)
    } finally { setSubmitting(false) }
  }

  return (
    <div>
      <PageHeader title="Add Candidate / Resume Upload" subtitle="Manual entry or drag-and-drop a resume. Employee ID, email and phone must be unique across all employees — including resigned ones." />
      {blDialog && blMatch && <BlacklistedAddDialog match={blMatch} busy={blSending} onSend={sendBlacklisted}
        onCancel={() => { setBlDialog(false); if (blMatch.canRequest) { reset(); toast.info('Not added', `${blMatch.fullName} was not added.`) } }} />}

      {talent && (
        <div className="mb-5 rounded-xl border border-emerald-300/70 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
          <b>{talent.fullName} was accepted in the Talent Pool for {posId(talent.vacancyId)}.</b> Fill in what is missing, then onboard them: the position is filled and they count as <b>Waiting to join</b> until their hiring date. {talent.joinDate ? 'The hiring date below is the joining date set in the Talent Pool.' : 'Untick “Not known yet” to give the date now.'} Whatever the pool has of their CV and picture goes to their employee profile.
        </div>
      )}

      <div className="grid gap-7 lg:grid-cols-5">
        {/* Left column: resume + presets */}
        <div className="space-y-7 lg:col-span-2">
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFile(e.dataTransfer.files[0]) }}
            onClick={() => fileRef.current?.click()}
            className={`card flex cursor-pointer flex-col items-center justify-center border-2 border-dashed p-8 text-center transition ${
              dragOver ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10' : 'border-slate-300 hover:border-indigo-400 dark:border-slate-700'
            }`}
            role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && fileRef.current?.click()}
          >
            <input ref={fileRef} type="file" accept=".pdf,.docx,.txt" className="hidden" onChange={(e) => { handleFile(e.target.files[0]); e.target.value = '' }} />
            {parsing ? <Loader2 className="h-10 w-10 animate-spin text-indigo-500" /> : <UploadCloud className="h-10 w-10 text-indigo-500" />}
            <p className="mt-3 font-semibold">{parsing ? 'Parsing resume…' : 'Drop a resume here'}</p>
            <p className="mt-1 text-sm text-slate-500">PDF, DOCX or TXT · max 10 MB · or click to browse</p>
            <p className="mt-3 text-xs text-slate-400">Extracts name, email, phone, role, experience and skills, then checks for duplicates immediately.</p>
          </div>

          {parsed && (
            <div className="card p-5">
              <p className="flex items-center gap-2 text-sm font-semibold"><FileText className="h-4 w-4 text-indigo-500" />{parsed.fileName}</p>
              {parsed.skills.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {parsed.skills.map((s) => <span key={s} className="rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">{s}</span>)}
                </div>
              )}
              {parsed.warnings.map((w) => <p key={w} className="mt-2 flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{w}</p>)}
            </div>
          )}

          <div className="card p-5">
            <p className="flex items-center gap-2 text-sm font-semibold"><Wand2 className="h-4 w-4 text-indigo-500" />Test presets</p>
            <p className="mt-1 text-xs text-slate-500">Simulate a parsed resume to try the anti-duplication rules.</p>
            <div className="mt-3 grid gap-2">
              {PRESETS.map((p) => (
                <button key={p.key} type="button" onClick={() => applyPreset(p)}
                  className={`btn-secondary justify-start text-left ${p.tone === 'emerald' ? 'hover:border-emerald-400' : p.tone === 'amber' ? 'hover:border-amber-400' : 'hover:border-rose-400'}`}>
                  <Sparkles className={`h-4 w-4 ${p.tone === 'emerald' ? 'text-emerald-500' : p.tone === 'amber' ? 'text-amber-500' : 'text-rose-500'}`} />{p.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right column: form */}
        <form onSubmit={submit} className="card p-5 lg:col-span-3" noValidate>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">Candidate details</h2>
            <div className="flex items-center gap-3">
              <ValidationPill checking={checking} conflicts={conflicts} blacklisted={blMatch} />
              <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={reset}><RefreshCw className="h-3.5 w-3.5" />Reset</button>
            </div>
          </div>

          <div className="space-y-6">
            <FormSection icon={IdCard} title="Identity">
              <Field className="sm:col-span-2" label="Employee ID" required error={errorFor('employeeId')}>
              <div className="flex gap-2">
                <input className={`input font-mono ${errorFor('employeeId') ? 'input-error' : ''}`} value={form.employeeId}
                  disabled={autoId} onChange={set('employeeId')} placeholder="EMP-1042" />
                <label className="flex shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700">
                  <input type="checkbox" checked={autoId} onChange={(e) => setAutoId(e.target.checked)} className="accent-indigo-600" />
                  Auto-generate
                </label>
              </div>
            </Field>
              <Field label="Full name" required error={errorFor('fullName')}><input className={`input ${errorFor('fullName') ? 'input-error' : ''}`} value={form.fullName} onChange={set('fullName')} /></Field>
              <Field label="Short name"><input className="input" value={form.shortName} onChange={set('shortName')} /></Field>
            </FormSection>
            <FormSection icon={Mail} title="Contact">
              <Field label="Email address" error={errorFor('email')} hint="Compared case-insensitively, trimmed"><input type="email" className={`input ${errorFor('email') ? 'input-error' : ''}`} value={form.email} onChange={set('email')} /></Field>
              <Field label="Phone number" error={errorFor('phone') || phoneBad} hint="Country code, then the number"><PhoneInput value={form.phone} onChange={(phone) => set('phone')({ target: { value: phone } })} invalid={errorFor('phone') || phoneBad} {...phoneBox} /></Field>
              <Field label="LinkedIn profile" className="sm:col-span-2" error={badLinkedin ? 'Enter a profile address, like linkedin.com/in/their-name.' : serverErrors.linkedin} hint={form.linkedin ? 'Check that it is theirs' : 'Read from the resume when it is there'}>
                <div className="flex gap-2"><input className={`input ${badLinkedin ? 'input-error' : ''}`} value={form.linkedin} onChange={set('linkedin')} placeholder="linkedin.com/in/their-name" />
                  {linkedinUrl(form.linkedin) && <a className="btn-secondary shrink-0 px-3" href={linkedinUrl(form.linkedin)} target="_blank" rel="noopener noreferrer" title="Open their LinkedIn profile" aria-label="Open their LinkedIn profile"><Linkedin className="h-4 w-4 text-sky-700 dark:text-sky-300" /></a>}</div></Field>
            </FormSection>
            <FormSection icon={Briefcase} title="Role & experience">
              <Field label="Role" required error={errorFor('role')} hint={roleTaken ? `Same as ${takeOver.from}` : undefined}><input className="input" value={form.role} onChange={set('role')} placeholder="e.g. Java Developer, Frontend (seniority goes in its own field)" /></Field>
              <Field label="Seniority" required={levelNeeded} error={serverErrors.seniority} hint={offLevel ? <span className="font-medium text-amber-700 dark:text-amber-300">The position is {takeOver.seniority}. Check this before saving.</span> : seniorityTaken ? `Same as ${takeOver.from}` : undefined}><SeniorityInput value={form.seniority} onChange={(v) => setForm((f) => ({ ...f, seniority: v }))} /></Field>
              <Field label="Team" hint={selected?.team && form.team === selected.team ? `From vacancy ${posId(selected.vacancyId)}` : undefined}>
              <TeamInput value={form.team} disabled={!can.teams} title={can.teams ? undefined : "Setting the team needs the \"Teams\" permission"} onChange={(v) => setForm((f) => ({ ...f, team: v }))} /></Field>
              <Field label="Experience (years)"><input type="number" min="0" max="60" className="input" value={form.experienceYears} onChange={set('experienceYears')} />
              {parsed?.experienceNote && <p className="mt-1 text-[11px] leading-snug text-slate-500" title="Worked out from the jobs in the CV">From the CV: {parsed.experienceNote}</p>}</Field>
              <Field label="Skills" className="sm:col-span-2"><input className="input" value={form.skills} onChange={set('skills')} placeholder="Comma separated" /></Field>
            </FormSection>
            <FormSection icon={CalendarDays} title="Hiring & employment">
              <Field label="Hire date" required={!hireUnknown} error={errorFor('hireDate')}
              hint={!hireUnknown && talent && form.hireDate && date ? (form.hireDate > date.systemDate ? 'They are Waiting to join until this day' : 'Today or earlier: they count as Hired at once') : hireUnknown ? 'Waiting to join. Set it later: they hold the position but go on the PO line (and are billed) only from that date. You are reminded every 2 days.' : undefined}>
              <input type="date" className={`input ${errorFor('hireDate') ? 'input-error' : ''}`} value={hireUnknown ? '' : form.hireDate} disabled={hireUnknown}
                onChange={(e) => { const hireDate = e.target.value; setForm((f) => ({ ...f, hireDate, ...(endByHand.current || !hireDate ? {} : { contractEndDate: contractEndFromHire(hireDate, date?.systemDate) }) })) }} />
              <label className="mt-1.5 inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input type="checkbox" className="h-3.5 w-3.5" checked={hireUnknown} onChange={(e) => { setHireUnknown(e.target.checked); if (!e.target.checked && !endByHand.current && form.hireDate) setForm((f) => ({ ...f, contractEndDate: contractEndFromHire(f.hireDate, date?.systemDate) })); if (e.target.checked) { setPoStartDate(''); setShowPoStart(false); if (!endByHand.current) setForm((f) => ({ ...f, contractEndDate: '' })) } }} />
                Not known yet
              </label>
            </Field>
              <Field label="Contract end date" error={errorFor('contractEndDate')}
              hint={contractEnded ? `Already passed: added as Resigned, with ${fmtDate(form.hireDate)} → ${fmtDate(form.contractEndDate)} as their history on the PO line`
                : endByHand.current ? 'Set by hand. A date that has already passed adds them as Resigned (history)' : 'Follows the hire date (one year from joining); change it if needed'}>
              <input type="date" className={`input ${contractEnded ? 'border-amber-400 ring-2 ring-amber-400/20' : ''}`} min={form.hireDate || undefined}
                value={form.contractEndDate} onChange={(e) => { endByHand.current = true; set('contractEndDate')(e) }} />
            </Field>
              <Field label="Notice period (days)"><input className="input" value={form.noticePeriod} onChange={set('noticePeriod')} /></Field>
              <Field label="Resignation date" hint="Only for someone leaving or already gone: Resigned once it has passed; the contract ends on it">
              <input type="date" className="input" min={form.hireDate || undefined} value={form.resignedOn}
                onChange={(e) => { const d = e.target.value; if (d) endByHand.current = true; setForm((f) => ({ ...f, resignedOn: d, contractEndDate: d || f.contractEndDate })) }} />
            </Field>
              <Field label="Recruiter" hint={me && form.recruiter === me ? 'You, as the one adding them; change it if someone else recruited them' : undefined}><input className="input" value={form.recruiter} onChange={set('recruiter')} /></Field>
            </FormSection>
            {(can.see.salary || can.see.budget) && (
              <FormSection icon={Wallet} title="Pay & budget">
                {can.see.salary && (
                  <Field label="Current salary" hint="Internal cost (unit price comes from the PO line)"><input type="number" min="0" className="input" value={form.monthlySalary} onChange={set('monthlySalary')} /></Field>
                )}
                {can.see.budget && (
                <Field label="Position budget" hint={budgetFromLine && !selected.poNumber ? `From vacancy ${posId(selected.vacancyId)}; change it if needed` : budgetFromLine ? `From ${selected.poNumber} line ${selected.lineNumber}${selected.type === 'VACANCY' ? ` (vacancy ${posId(selected.vacancyId)})` : ''}; change it if needed` : 'Paid for the position after our margin'}>
              <input type="number" min="0" className="input" value={form.positionBudget} onChange={set('positionBudget')} />
            </Field>
                )}
              </FormSection>
            )}
          </div>

          {/* Mandatory PO allocation */}
          <div className={`mt-6 rounded-xl border p-4 ${errorFor('allocation') ? 'border-rose-400 bg-rose-50/50 dark:bg-rose-500/5' : 'border-slate-200 dark:border-slate-800'}`}>
            <p className="flex items-center gap-2 text-sm font-semibold"><Briefcase className="h-4 w-4 text-indigo-500" />PO allocation <span className="text-rose-500">*</span></p>
            <div className="mt-3 flex gap-2">
              {[['line', `Active PO line item (${lineOptions.length})`], can.emp.fill && ['vacancy', `Open vacant position (${vacancyOptions.length})`]].filter(Boolean).map(([k, l]) => (
                <button type="button" key={k} onClick={() => { setAllocMode(k); setServerErrors((s) => ({ ...s, allocation: undefined })) }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${allocMode === k ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{l}</button>
              ))}
            </div>
            {allocMode === 'line' ? (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Project" required>
                  <select className="input" value={project} onChange={(e) => pickProject(e.target.value)}>
                    <option value="">Select project…</option>
                    {projectNames.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </Field>
                <Field label="PO number" required hint={project ? `${projectPos.length} active PO${projectPos.length === 1 ? '' : 's'}` : undefined}>
                  <select className="input" value={poNumber} disabled={!project} onChange={(e) => { setPoNumber(e.target.value); setLineItemId('') }}>
                    <option value="">{project ? 'Select PO…' : 'Pick a project first'}</option>
                    {projectPos.map((p) => <option key={p} value={p}>{p} ({freeOn(p)} free)</option>)}
                  </select>
                </Field>
                <Field label="PO line item" required>
                  <select className="input" value={lineItemId} disabled={!poNumber} onChange={(e) => setLineItemId(e.target.value)}>
                    <option value="">{poNumber ? 'Select line…' : 'Pick a PO first'}</option>
                    {lineOptions.filter((o) => o.poNumber === poNumber && o.projectName === project)
                      .sort((a, b) => String(a.lineNumber).localeCompare(String(b.lineNumber), undefined, { numeric: true }))
                      .map((o) => <option key={o.lineItemId} value={o.lineItemId}>{o.title || o.description} · Line {o.lineNumber}{o.availableSlots > 0 || pastLeaver ? '' : ' · full (replacement only)'}</option>)}
                  </select>
                </Field>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Project" required>
                  <select className="input" value={vacProject} onChange={(e) => pickVacProject(e.target.value)}>
                    <option value="">Select project…</option>
                    {vacProjects.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </Field>
                <Field label="Opening" required hint={vacProject ? `${vacTitles.length} opening${vacTitles.length === 1 ? '' : 's'} in this project` : undefined}>
                  <select className="input" value={vacTitle} disabled={!vacProject} onChange={(e) => pickVacTitle(e.target.value)}>
                    <option value="">{vacProject ? 'Select opening…' : 'Pick a project first'}</option>
                    {vacTitles.map((t) => { const n = countIn(t); return <option key={t} value={t}>{t}{n > 1 ? ` (${n})` : ''}</option> })}
                  </select>
                </Field>
                <Field label="PO number & line" required>
                  <select className="input" value={vacancyId} disabled={!vacTitle} onChange={(e) => setVacancyId(e.target.value)}>
                    <option value="">{vacTitle ? 'Select PO line…' : 'Pick an opening first'}</option>
                    {vacMatches.map((o) => {
                      const twin = vacMatches.filter((x) => x.poNumber === o.poNumber && x.lineNumber === o.lineNumber).length > 1
                      if (!o.poNumber) return <option key={o.vacancyId} value={o.vacancyId}>No PO yet · {posId(o.vacancyId)}{o.vacatedByEmployeeId ? ` (replacing ${o.vacatedByEmployeeId})` : ''}</option>
                      return <option key={o.vacancyId} value={o.vacancyId}>{o.poNumber} · Line {o.lineNumber}{twin ? ` · ${posId(o.vacancyId)}${o.vacatedByEmployeeId ? ` (replacing ${o.vacatedByEmployeeId})` : ''}` : ''}</option>
                    })}
                  </select>
                </Field>
              </div>
            )}
            {selected && !selected.poNumber && (
              <p className="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                <b>No PO yet.</b> {form.fullName || 'The candidate'} is onboarded into vacancy {posId(selected.vacancyId)} on {selected.projectName} and nothing is billed
                until a PO line is assigned to the position (Assign PO on the position). Then they go on that line from their start date.
                {selected.vacatedByEmployeeId && <> Replacing <b>{selected.vacatedByEmployeeId}</b>.</>}
              </p>
            )}
            {selected && selected.poNumber && (
              <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">
                Billing <b>{money(selected.monthlyRate, selected.currency)}/mo</b> on <b>{selected.poNumber}</b> line <b>{selected.lineNumber}</b>
                {selected.type === 'LINE_ITEM' && !pastLeaver && (selected.availableSlots > 0
                  ? <> · {selected.availableSlots} free slot{selected.availableSlots === 1 ? '' : 's'}</>
                  : <> · no free slot: only a replacement for someone on this line</>)}
                {selected.type === 'VACANCY' && <>
                  {selected.vacatedByEmployeeId && <> · replacing <b>{selected.vacatedByEmployeeId}</b></>}
                  {selected.availableFrom && <> · available from {fmtDate(selected.availableFrom)}</>}
                  {' '}· fills vacancy {posId(selected.vacancyId)}
                </>}
              </p>
            )}
            {selected && selected.poNumber && can.po.prices && (
              <Field label={`Special unit price (${selected.currency} / month)`} className="mt-3 sm:w-72" error={serverErrors.unitPrice}
                hint={unitPrice !== '' && Number(unitPrice) !== Number(selected.monthlyRate)
                  ? `The line still bills at most ${money(selected.monthlyRate, selected.currency)}; split the rest onto another PO line from the profile.`
                  : 'Optional. Leave empty to bill the PO line price.'}>
                <input type="number" min="0" step="0.01" className="input" value={unitPrice} placeholder={String(selected.monthlyRate ?? '')}
                  onChange={(e) => setUnitPrice(e.target.value)} />
              </Field>
            )}
            {allocMode === 'line' && lineItemId && can.emp.fill && (
              <ReplacingPicker candidates={candidates} replaces={replaces} leaver={leaver} hireDate={form.hireDate}
                onLine={!!occ?.people.some((p) => String(p.employeePk) === replaces)}
                onChange={(v) => { setReplaces(v || (occupied ? 'extra' : '')); setLeaverLwd('') }}
                leaverLwd={leaverLwd} setLeaverLwd={setLeaverLwd} error={!occupied && (errorFor('replacesEmployeeId') || errorFor('replacedLastWorkingDay'))} />
            )}
            {occupied && (
              <ReplacementQuestion occ={occ} replaces={replaces} setReplaces={setReplaces} leaverLwd={leaverLwd} setLeaverLwd={setLeaverLwd}
                hireDate={form.hireDate} canAdd={selected?.availableSlots > 0} mayAdd={can.emp.add} mayFill={can.emp.fill} error={errorFor('replacesEmployeeId') || errorFor('replacedLastWorkingDay') || errorFor('lineOccupied')}
                useVacancy={can.emp.fill && ((v) => { setAllocMode('vacancy'); setVacProject(''); setVacancyId(String(v)) })} />
            )}
            {/* billing starts on the hire date; only open this when the PO start is later */}
            {selected && !selected.poNumber ? null : hireUnknown ? (
              <p className="mt-3 text-xs text-slate-500">Billing on this PO starts once the hiring date is set.</p>
            ) : showPoStart || poStartDate ? (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Start date on this PO" error={errorFor('poStartDate')} hint="Invoices bill this PO from this date instead of the hire date.">
                  <div className="flex gap-2">
                    <input type="date" className={`input ${errorFor('poStartDate') ? 'input-error' : ''}`} min={form.hireDate || undefined}
                      value={poStartDate} onChange={(e) => setPoStartDate(e.target.value)} />
                    <button type="button" className="btn-ghost shrink-0 px-2 text-xs" onClick={() => { setPoStartDate(''); setShowPoStart(false) }}>Use hire date</button>
                  </div>
                </Field>
              </div>
            ) : (
              <p className="mt-3 text-xs text-slate-500">
                Billing on this PO starts on the hire date{form.hireDate ? ` (${fmtDate(form.hireDate)})` : ''}.{' '}
                <button type="button" className="font-semibold text-indigo-600 hover:underline dark:text-cyan-300" onClick={() => setShowPoStart(true)}>Starts later?</button>
              </p>
            )}
            {errorFor('allocation') && <p className="mt-2 text-xs font-medium text-rose-600">{errorFor('allocation')}</p>}
            {!lineOptions.length && !vacancyOptions.length && <p className="mt-2 text-xs text-amber-600">No free PO slots or open vacancies. Create a PO or add a line item on the dashboard first.</p>}
          </div>

          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
            {!canSubmit && !submitting && (
              <p className="text-xs text-slate-500">
                {hasConflicts ? 'Resolve the duplicate fields to continue.' : missing.length ? `Missing: ${missing.map((k) => LABELS[k]).join(', ')}` : badLinkedin ? 'Check the LinkedIn address.' : phoneWrong ? 'Check the phone number.' : allocationMissing ? 'Select a PO number and line item.'
                  : answerMissing ? (replaces ? 'Enter the last working day of the person being replaced.' : 'Say whether this hire replaces someone on the line.') : checking ? 'Checking for duplicates…' : ''}
              </p>
            )}
            <button type="submit" className="btn-primary" disabled={!canSubmit}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}Onboard employee
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

/**
 * The chosen line already has people (or an open vacancy): is the new hire replacing one of them, or an extra person?
 * A replacement fills the leaver's vacancy (opened now if needed), so the position is never staffed twice. The new hire
 * may join before the leaver's last day: that overlap is allowed.
 */
function ReplacementQuestion({ occ, replaces, setReplaces, leaverLwd, setLeaverLwd, hireDate, canAdd, mayAdd, mayFill, error, useVacancy }) {
  const loose = occ.openVacancies.filter((v) => !v.vacatedByEmployeeId)   // opened by hand, not tied to a leaver
  const statusText = (p) => p.status === 'RESIGNING' ? `resigning, last day ${fmtDate(p.lastWorkingDay)}` : p.status === 'HIRED' ? 'working, no last day set' : p.status.toLowerCase()
  return (
    <div className={`mt-3 rounded-lg p-3 text-sm ring-1 ring-inset ${error ? 'bg-rose-50 ring-rose-400 dark:bg-rose-500/10' : 'bg-amber-50 ring-amber-500/40 dark:bg-amber-500/10'}`}>
      <p className="flex items-start gap-2 font-semibold text-amber-900 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        {occ.poNumber} line {occ.lineNumber} already has {occ.people.length} {occ.people.length === 1 ? 'person' : 'people'}
        {occ.openVacancies.length > 0 && <> and {occ.openVacancies.length} open vacanc{occ.openVacancies.length === 1 ? 'y' : 'ies'}</>}. Is this new hire replacing one of them?
      </p>
      <div className="mt-2 space-y-1.5">
        {occ.people.map((p) => {
          const done = !!p.replacedBy || !mayFill   // replacing someone needs "Fill vacant positions"
          return (
            <label key={p.employeePk} className={`flex items-start gap-2 ${done ? 'opacity-60' : 'cursor-pointer'}`}>
              <input type="radio" name="replaces" className="mt-1" disabled={done} checked={replaces === String(p.employeePk)} onChange={() => setReplaces(String(p.employeePk))} />
              <span>Yes, replaces <b>{p.name}</b> <span className="font-mono text-xs">{p.employeeId}</span> ({statusText(p)})
                {p.replacedBy ? <span className="block text-xs">Already replaced by {p.replacedBy}.</span> : !mayFill && <span className="block text-xs">Your role can't fill positions.</span>}
                {!done && p.openVacancyId && <span className="block text-xs text-slate-600 dark:text-slate-400">Fills their open replacement vacancy {posId(p.openVacancyId)}.</span>}
                {!done && !p.openVacancyId && p.status === 'RESIGNING' && <span className="block text-xs text-slate-600 dark:text-slate-400">No replacement was planned; a replacement vacancy is opened and filled.</span>}
              </span>
            </label>
          )
        })}
        <label className={`flex items-start gap-2 ${canAdd && mayAdd ? 'cursor-pointer' : 'opacity-60'}`}>
          <input type="radio" name="replaces" className="mt-1" disabled={!canAdd || !mayAdd} checked={replaces === 'extra'} onChange={() => setReplaces('extra')} />
          <span>No, an <b>additional person</b> on this line{!mayAdd ? <span className="block text-xs">Your role can't add new candidates, only fill positions.</span> : !canAdd && <span className="block text-xs">The line is full: raise its headcount first.</span>}</span>
        </label>
      </div>
      {replaces && replaces !== 'extra' && (() => {
        const p = occ.people.find((x) => String(x.employeePk) === replaces)
        if (!p) return null
        const lastDay = p.status === 'HIRED' ? leaverLwd : p.lastWorkingDay
        return (
          <div className="mt-3 space-y-2">
            {p.status === 'HIRED' && (
              <Field label={`${p.name}'s last working day`} required hint="Records the resignation with a replacement; their vacancy is filled by this hire.">
                <input type="date" className="input max-w-xs" min={p.startDate || undefined} value={leaverLwd} onChange={(e) => setLeaverLwd(e.target.value)} />
              </Field>
            )}
            {lastDay && hireDate && hireDate <= lastDay && (
              <p className="text-xs text-slate-600 dark:text-slate-400">Overlap: the new hire joins on {fmtDate(hireDate)}, before {p.name}'s last day ({fmtDate(lastDay)}). That's allowed for a handover.</p>
            )}
          </div>
        )
      })()}
      {loose.length > 0 && useVacancy && (
        <p className="mt-3 text-xs text-slate-700 dark:text-slate-300">Open position{loose.length === 1 ? '' : 's'} on this line:{' '}
          {loose.map((v, i) => <span key={v.id}>{i > 0 && ', '}<button type="button" className="font-semibold text-indigo-600 hover:underline dark:text-cyan-300" onClick={() => useVacancy(v.id)}>fill {posId(v.id)} ({v.role})</button></span>)}
          {' '}instead of taking another slot.</p>
      )}
      {error && <p className="mt-2 text-xs font-medium text-rose-600">{error}</p>}
    </div>
  )
}

/**
 * "Replacing": anyone this hire replaces, on this line or not (leaving, or gone in the last year, and not replaced yet).
 * Their open replacement vacancy is closed by this hire, and both profiles show the link.
 */
function ReplacingPicker({ candidates, replaces, leaver, onLine, onChange, leaverLwd, setLeaverLwd, hireDate, error }) {
  const value = replaces && replaces !== 'extra' ? replaces : ''
  const here = candidates.filter((c) => c.onThisLine), others = candidates.filter((c) => !c.onThisLine)
  const label = (c) => [`${c.fullName} · ${c.employeeId}`, c.status.charAt(0) + c.status.slice(1).toLowerCase() + (c.lastWorkingDay ? ` (last day ${fmtDate(c.lastWorkingDay)})` : ''),
    `${c.poNumber} L${c.lineNumber}`, c.openVacancyId && `vacancy ${posId(c.openVacancyId)}`].filter(Boolean).join(' · ')
  const picked = candidates.find((c) => String(c.employeePk) === value)
  return (
    <div className="mt-3">
      <Field label="Replacing" error={error || undefined} hint="Optional. Pick who this hire replaces: their open vacancy is closed, and both profiles show who replaced whom.">
        <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Not replacing anyone</option>
          {here.length > 0 && <optgroup label="On this line now">{here.map((c) => <option key={c.employeePk} value={c.employeePk}>{label(c)}</option>)}</optgroup>}
          {others.length > 0 && <optgroup label="Leaving or left, not replaced yet">{others.map((c) => <option key={c.employeePk} value={c.employeePk}>{label(c)}</option>)}</optgroup>}
        </select>
      </Field>
      {picked && (
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
          {picked.openVacancyId ? <>Closes {picked.fullName}'s open vacancy {posId(picked.openVacancyId)}: this hire fills it.</>
            : <>{picked.fullName} has no open vacancy: one is recorded as filled by this hire.</>}
          {!picked.onThisLine && <> This hire still goes on the line chosen above ({picked.fullName} was on {picked.poNumber} line {picked.lineNumber}).</>}
        </p>
      )}
      {leaver?.status === 'HIRED' && !onLine && (
        <Field label={`${leaver.name}'s last working day`} required className="mt-2" hint="Records their resignation; this hire is their replacement.">
          <input type="date" className="input max-w-xs" value={leaverLwd} onChange={(e) => setLeaverLwd(e.target.value)} />
        </Field>
      )}
      {leaver && hireDate && leaver.lastWorkingDay && hireDate <= leaver.lastWorkingDay && !onLine && (
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Overlap: the new hire joins on {fmtDate(hireDate)}, before {leaver.name}'s last day ({fmtDate(leaver.lastWorkingDay)}). That's allowed for a handover.</p>
      )}
    </div>
  )
}

function ValidationPill({ checking, conflicts, blacklisted }) {
  const n = Object.keys(conflicts).length
  if (checking) return <span className="flex items-center gap-1.5 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" />Checking…</span>
  if (blacklisted) return <span className="flex items-center gap-1.5 text-xs font-semibold text-rose-600"><ShieldAlert className="h-3.5 w-3.5" />Blacklisted: needs approval</span>
  if (n) return <span className="flex items-center gap-1.5 text-xs font-semibold text-rose-600"><ShieldAlert className="h-3.5 w-3.5" />{n} conflict{n > 1 ? 's' : ''}</span>
  return <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600"><ShieldCheck className="h-3.5 w-3.5" />No duplicates</span>
}

/** One group of the candidate form: a small heading over a two-column grid (one column on phones). */
function FormSection({ icon: Icon, title, children }) {
  return (
    <section>
      <h3 className="mb-3 flex items-center gap-2 border-b border-slate-200 pb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:border-white/10 dark:text-slate-400">
        <Icon className="h-3.5 w-3.5 text-indigo-500 dark:text-cyan-400" />{title}
      </h3>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
    </section>
  )
}
