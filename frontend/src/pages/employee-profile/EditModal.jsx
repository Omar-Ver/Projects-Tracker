import { SeniorityInput } from '../../components/Seniority'
import { useEffect, useState } from 'react'
import { api, errorText } from '../../api'
import { useAuth, useSystem, useToast } from '../../context'
import { contractEndFromHire } from '../../format'
import { Field, Modal } from '../../components/ui'
import { linkedinUrl } from '../../components/TakePicture'
import { TeamInput } from '../../components/Teams'
import PhoneInput, { usePhoneProblem } from '../../components/PhoneInput'
import { phoneProblem } from '../../lib/phone'

export function EditModal({ open, onClose, emp, onSaved, focusId = false }) {
  const toast = useToast()
  const { can } = useAuth()   // fields the role can't see aren't shown; the server keeps their stored values
  const { date } = useSystem()
  const [f, setF] = useState(null)
  const [endFollows, setEndFollows] = useState(true)   // contract end follows the hire date until typed in by hand
  const [endChanged, setEndChanged] = useState(false)
  const [errors, setErrors] = useState({})
  // shown as the resignation date: the date typed in here, else the last working day set from the Resignation panel
  const leavingOn = emp.resignedOn ?? emp.lastWorkingDay ?? ''
  useEffect(() => {
    if (open) {
      setF({ employeeId: emp.employeeId, fullName: emp.fullName, email: emp.email ?? '', workEmail: emp.workEmail ?? '', phone: emp.phone ?? '', linkedin: emp.linkedin ?? '', role: emp.role, hireDate: emp.hireDate,
        monthlySalary: emp.monthlySalary ?? '', skills: emp.skills ?? '', experienceYears: emp.experienceYears ?? '',
        shortName: emp.shortName ?? '', team: emp.team ?? '', recruiter: emp.recruiter ?? '', seniority: emp.seniority ?? '', noticePeriod: emp.noticePeriod ?? '',
        positionBudget: emp.positionBudget ?? '', resignationReason: emp.resignationReason ?? '', resignedOn: leavingOn, notes: emp.notes ?? '', contractEndDate: emp.contractEndDate ?? '' })
      setErrors({})
      setEndFollows(true); setEndChanged(false)
    }
  }, [open, emp])
  const [phoneBad, phoneBox] = usePhoneProblem(f?.phone, emp.phone)
  if (!f) return null
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  // changing the hire date moves the contract end with it (one-year terms), unless it was set by hand here
  const setHire = (e) => {
    const hireDate = e.target.value
    if (endFollows && hireDate) {
      const end = contractEndFromHire(hireDate, date?.systemDate)
      setF({ ...f, hireDate, contractEndDate: end }); setEndChanged(end !== (emp.contractEndDate ?? ''))
    } else setF({ ...f, hireDate })
  }
  const setEnd = (e) => { setEndFollows(false); setEndChanged(false); setF({ ...f, contractEndDate: e.target.value }) }
  const num = (v) => (v === '' ? null : Number(v))
  // the date was there and the field was emptied: they are not leaving after all (back to Hired)
  const withdrawn = !!leavingOn && !f.resignedOn
  // the same people who may set the picture; it has a save of its own
  const mayLinkedin = can.edit.nameId || can.edit.contacts || can.edit.hr || can.admin
  const findLinkedin = async () => {
    try {
      const { linkedin } = await api.get(`/api/employees/${emp.id}/linkedin-in-cv`)
      if (linkedin) { setF((x) => ({ ...x, linkedin })); toast.info('Found in their CV', 'Check that it is theirs, then save.') } else toast.info('Not in their CV', 'Paste the address of their profile instead.')
    } catch (e) { toast.error('Could not read the CV', errorText(e)) }
  }
  const save = async () => {
    if (f.linkedin.trim() && !linkedinUrl(f.linkedin)) { setErrors({ linkedin: 'Enter a profile address, like linkedin.com/in/their-name.' }); toast.error('Check the LinkedIn address'); return }
    if (phoneProblem(f.phone, emp.phone)) { setErrors({ phone: phoneProblem(f.phone, emp.phone) }); toast.error('Check the phone number'); return }
    try {
      const resignedOn = f.resignedOn === leavingOn ? (emp.resignedOn ?? null) : (f.resignedOn || null)
      // the work e-mail has its own save (checked for duplicates first, so nothing else is saved if it is taken)
      if (can.see.contacts && can.edit.contacts && (f.workEmail || '').trim() !== (emp.workEmail || '')) {
        await api.put(`/api/employees/${emp.id}/work-email`, { workEmail: f.workEmail.trim() })
      }
      await api.put(`/api/employees/${emp.id}`, {
        employeeId: f.employeeId, fullName: f.fullName, email: f.email || null, phone: f.phone || null, role: f.role,
        hireDate: f.hireDate || null, monthlySalary: num(f.monthlySalary), skills: f.skills, experienceYears: num(f.experienceYears),
        extra: {
          shortName: f.shortName, team: f.team, recruiter: f.recruiter, seniority: f.seniority, noticePeriod: f.noticePeriod,
          positionBudget: num(f.positionBudget), resignationReason: f.resignationReason, resignedOn, notes: f.notes, contractEndDate: f.contractEndDate || null,
        },
      })
      if (mayLinkedin && f.linkedin.trim() !== (emp.linkedin || '')) await api.put(`/api/employees/${emp.id}/linkedin`, { linkedin: f.linkedin.trim() || null })
      if (withdrawn) {
        const res = await api.put(`/api/employees/${emp.id}/withdraw-resignation`)
        toast.success(`${f.employeeId} is back to Hired`, res.messages?.join(' ') || 'Resignation removed.')
      } else toast.success('Profile updated', f.employeeId)
      onSaved(); onClose()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save', errorText(e)) }
  }
  const err = (k) => (errors[k] ? 'input-error' : '')
  return (
    <Modal open={open} onClose={onClose} title={`Edit ${emp.employeeId}`} width="max-w-3xl"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save}>Save changes</button></>}>
      {Object.values(can.edit).some((v) => !v) && (
        <p className="mb-3 text-xs text-slate-500">Greyed-out fields need another permission (Administration → the user's role).</p>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <fieldset disabled={!can.edit.nameId} className="contents"><Field label="Employee ID / HR code" required error={errors.employeeId} hint="Locked once billed on an invoice"><input className={`input ${err('employeeId')}`} value={f.employeeId} onChange={set('employeeId')} autoFocus={focusId} onFocus={(e) => focusId && e.target.select()} /></Field></fieldset>
        <fieldset disabled={!can.edit.nameId} className="contents"><Field label="Full name" required error={errors.fullName} className="sm:col-span-2"><input className="input" value={f.fullName} onChange={set('fullName')} /></Field></fieldset>
        <fieldset disabled={!can.edit.nameId} className="contents"><Field label="Short name"><input className="input" value={f.shortName} onChange={set('shortName')} /></Field></fieldset>
        {can.see.contacts && <>
          <fieldset disabled={!can.edit.contacts} className="contents"><Field label="Email" error={errors.email}><input className={`input ${err('email')}`} value={f.email} onChange={set('email')} /></Field></fieldset>
          <fieldset disabled={!can.edit.contacts} className="contents"><Field label="Work e-mail" error={errors.workEmail}><input type="email" className={`input ${err('workEmail')}`} value={f.workEmail} onChange={set('workEmail')} placeholder="name@company.com" /></Field></fieldset>
          <fieldset disabled={!can.edit.contacts} className="contents"><Field label="Phone" error={errors.phone || phoneBad}><PhoneInput label="Phone" value={f.phone} onChange={(phone) => setF((x) => ({ ...x, phone }))} invalid={errors.phone || phoneBad} {...phoneBox} /></Field></fieldset>
        </>}
        <fieldset disabled={!mayLinkedin} className="contents"><Field label="LinkedIn profile" error={errors.linkedin} className="sm:col-span-2">
          <div className="flex gap-2"><input className={`input ${err('linkedin')}`} value={f.linkedin} onChange={set('linkedin')} placeholder="linkedin.com/in/their-name" />
            {!f.linkedin.trim() && <button type="button" className="btn-secondary shrink-0" onClick={findLinkedin}>Find in the CV</button>}</div></Field></fieldset>
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Title / role" required error={errors.role}><input className="input" value={f.role} onChange={set('role')} /></Field></fieldset>
        <Field label="Team"><TeamInput value={f.team} disabled={!can.teams} title={can.teams ? undefined : "Setting the team needs the \"Teams\" permission"} onChange={(v) => set('team')({ target: { value: v } })} /></Field>
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Hire date" required={!emp.hireDatePending} error={errors.hireDate} hint={emp.hireDatePending && !f.hireDate ? 'Not known yet: enter it once it is, and they go on the PO line from that day' : undefined}>
          <input type="date" className="input" value={f.hireDate ?? ''} onChange={setHire} /></Field></fieldset>
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Contract end date" hint={endChanged ? 'Updated from the new hire date (one-year terms). Change it if needed.' : endFollows ? 'Follows the hire date when you change it' : 'Set by hand'}>
          <input type="date" className={`input ${endChanged ? 'border-cyan-400 ring-2 ring-cyan-400/20' : ''}`} value={f.contractEndDate} onChange={setEnd} />
        </Field></fieldset>
        {can.see.salary && <fieldset disabled={!can.edit.salary} className="contents"><Field label="Current salary" error={errors.monthlySalary}><input type="number" className="input" value={f.monthlySalary} onChange={set('monthlySalary')} /></Field></fieldset>}
        {can.see.budget && <fieldset disabled={!can.edit.budget} className="contents"><Field label="Position budget" hint="Paid after our margin" error={errors['extra.positionBudget']}><input type="number" className="input" value={f.positionBudget} onChange={set('positionBudget')} /></Field></fieldset>}
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Notice period"><input className="input" value={f.noticePeriod} onChange={set('noticePeriod')} placeholder="e.g. 30" /></Field></fieldset>
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Seniority"><SeniorityInput value={f.seniority} onChange={(v) => set('seniority')({ target: { value: v } })} /></Field></fieldset>
        <fieldset disabled={!can.edit.hr} className="contents"><Field label="Recruiter"><input className="input" value={f.recruiter} onChange={set('recruiter')} /></Field></fieldset>
        <fieldset disabled={!can.edit.skills} className="contents"><Field label="Experience (years)"><input type="number" className="input" value={f.experienceYears} onChange={set('experienceYears')} /></Field></fieldset>
        <fieldset disabled={!can.edit.resign} className="contents"><Field label="Resignation date" hint={withdrawn
          ? 'Removed: saving puts them back to Hired as a working employee (back on their PO line)'
          : 'The last working day: Resigned once it has passed (Resigning until then); the contract ends on it. Clear it to undo the resignation.'}>
          <input type="date" className="input" min={f.hireDate || undefined} value={f.resignedOn}
            onChange={(e) => { const d = e.target.value; if (d) { setEndFollows(false); setEndChanged(false) } setF({ ...f, resignedOn: d, contractEndDate: d || f.contractEndDate }) }} />
        </Field></fieldset>
        <fieldset disabled={!can.edit.resign} className="contents"><Field label="Resignation reason" className="sm:col-span-2"><input className="input" value={f.resignationReason} onChange={set('resignationReason')} /></Field></fieldset>
        <fieldset disabled={!can.edit.skills} className="contents"><Field label="Skills" className="sm:col-span-3"><input className="input" value={f.skills} onChange={set('skills')} /></Field></fieldset>
      </div>
    </Modal>
  )
}
