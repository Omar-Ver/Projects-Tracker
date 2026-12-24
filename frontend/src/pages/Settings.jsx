import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Building2, Globe2, ShieldCheck, Upload, Trash2, Save, Info, Sparkles, ExternalLink } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSettings, useSystem, useToast } from '../context'
import { PALETTES, applyBrand, swatch } from '../brand'
import { Field, PageHeader, Spinner, Tabs, Toggle, CardSkeleton, TableSkeleton } from '../components/ui'
import ImportPanel from '../components/ImportPanel'
import ServerSpeed from '../components/ServerSpeed'
import { FESTIVES } from '../components/festives'
import { useLooks } from '../components/festives/looks'

// Users and roles live in Administration -> Users & Roles (pages/Administration.jsx).
const TABS = [
  { key: 'company', label: 'Company & branding', icon: Building2 },
  { key: 'regional', label: 'Regional & numbering', icon: Globe2 },
  { key: 'access', label: 'System', icon: ShieldCheck },
  { key: 'season', label: 'Festive designs', icon: Sparkles },
  { key: 'import', label: 'Data import', icon: Upload },
]

const LOCALE_LABEL = {
  'en-US': 'English (United States) — 1,234.56 · Jan 31, 2026',
  'en-GB': 'English (United Kingdom) — 1,234.56 · 31 Jan 2026',
  'en-IN': 'English (India) — 1,23,456.78',
  'en-AE': 'English (UAE)',
  'ar-EG': 'العربية (مصر) — Arabic digits',
  'de-DE': 'Deutsch — 1.234,56 · 31.01.2026',
  'fr-FR': 'Français — 1 234,56',
  'es-ES': 'Español — 1.234,56',
}

export default function Admin() {
  const [tab, setTab] = useState('company')
  return (
    <div>
      <PageHeader title="System Settings" subtitle="Company branding, formats and numbering, the System Date simulator and data import. Users and roles are under Users & Roles." />
      <div className="mb-4 sm:mb-5">
        <Tabs active={tab} onChange={setTab} tabs={TABS.map((t) => ({ key: t.key, label: t.label }))} />
      </div>
      {['company', 'regional', 'access'].includes(tab) && <PreferencesForm tab={tab} />}
      {tab === 'access' && <ServerSpeed />}
      {tab === 'season' && <SeasonTab />}
      {tab === 'import' && <ImportPanel />}
    </div>
  )
}

// ====================================================================== preferences

function PreferencesForm({ tab }) {
  const { settings, apply } = useSettings()
  const { refresh: refreshAuth } = useAuth()
  const { loadDate, refresh } = useSystem()
  const toast = useToast()
  const [f, setF] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => { if (settings?.locales && !f) setF(settings) }, [settings, f])
  // leaving the page without saving undoes the colour preview
  const saved = useRef(settings)
  saved.current = settings
  useEffect(() => () => { if (saved.current?.brandColor) applyBrand(saved.current.brandColor) }, [])
  if (!f) return <div className="space-y-6"><CardSkeleton lines={4} /><CardSkeleton lines={6} /></div>

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const dirty = Object.keys(f).some((k) => JSON.stringify(f[k]) !== JSON.stringify(settings?.[k]))

  const save = async () => {
    setSaving(true)
    try {
      const saved = await api.put('/api/settings', f)
      apply(saved)
      setF(saved)
      setErrors({})
      toast.success('Settings saved', 'Changes apply to everyone straight away.')
      await Promise.all([refreshAuth(), loadDate()])
      refresh()
    } catch (e) {
      setErrors(e.fieldErrors || {})
      toast.error('Could not save settings', errorText(e))
    } finally { setSaving(false) }
  }
  const discard = () => { setF(settings); applyBrand(settings.brandColor); setErrors({}) }

  return (
    <div className="space-y-5">
      {tab === 'company' && <CompanyTab f={f} set={set} errors={errors} />}
      {tab === 'regional' && <RegionalTab f={f} set={set} errors={errors} />}
      {tab === 'access' && <AccessTab f={f} set={set} errors={errors} />}
      <div className={`sticky bottom-0 z-10 -mx-4 items-center justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur dark:border-slate-800 dark:bg-surface-card/95 sm:bottom-4 sm:mx-0 sm:flex sm:rounded-xl sm:border sm:py-2 sm:shadow-lg ${dirty ? 'flex' : 'hidden'}`}>
        {dirty && <span className="mr-auto self-center rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">Unsaved<span className="hidden sm:inline"> changes</span></span>}
        <button className="btn-secondary" disabled={!dirty || saving} onClick={discard}>Discard</button>
        <button className="btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}Save settings</button>
      </div>
    </div>
  )
}

function Section({ title, description, children }) {
  return (
    <section className="card grid gap-4 p-4 sm:p-5 md:grid-cols-3 md:gap-7">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-1 text-[13px] text-slate-500 dark:text-slate-400 sm:text-sm">{description}</p>}
      </div>
      <div className="space-y-4 md:col-span-2">{children}</div>
    </section>
  )
}

function CompanyTab({ f, set, errors }) {
  const toast = useToast()
  const fileRef = useRef(null)

  // Downscale the logo in the browser so it stays small (max 512 px, PNG).
  const onLogo = (file) => {
    if (!file) return
    if (!file.type.startsWith('image/') || file.type.includes('svg')) { toast.error('Unsupported file', 'Use a PNG, JPG, WEBP or GIF image.'); return }
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const scale = Math.min(1, 512 / Math.max(img.width, img.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        const url = canvas.toDataURL('image/png')
        if (url.length > 400000) { toast.error('Logo too large', 'Please use a simpler or smaller image.'); return }
        set('logoDataUrl', url)
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  }

  return (
    <>
      <Section title="Company details" description="Shown in the sidebar, on the sign-in page and on printed invoices.">
        <Field label="Company name" required error={errors.companyName}>
          <input className={`input ${errors.companyName ? 'input-error' : ''}`} value={f.companyName} maxLength={100} onChange={(e) => set('companyName', e.target.value)} />
        </Field>
        <Field label="Legal name (billing sheets)" error={errors.legalName} hint="Full registered name for the top of the Excel billing sheet, e.g. “ADVANSYS for Engineering Services & Consultancy”. Leave empty to use the company name.">
          <input className={`input ${errors.legalName ? 'input-error' : ''}`} value={f.legalName || ''} maxLength={150} onChange={(e) => set('legalName', e.target.value)} />
        </Field>
        <Field label="Address / invoice header" error={errors.companyAddress} hint="Printed at the top of every invoice (address, tax number, phone…).">
          <textarea className="input" rows={3} maxLength={500} value={f.companyAddress} onChange={(e) => set('companyAddress', e.target.value)} />
        </Field>
      </Section>

      <Section title="Logo" description="A square or wide PNG/JPG works best. It is resized automatically.">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
            {f.logoDataUrl ? <img src={f.logoDataUrl} alt="Company logo" className="h-full w-full object-contain" /> : <Building2 className="h-8 w-8 text-slate-300" />}
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { onLogo(e.target.files?.[0]); e.target.value = '' }} />
          <button className="btn-secondary" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" />Upload logo</button>
          {f.logoDataUrl && <button className="btn-ghost text-rose-600" onClick={() => set('logoDataUrl', '')}><Trash2 className="h-4 w-4" />Remove</button>}
        </div>
        {errors.logoDataUrl && <p className="text-xs font-medium text-rose-600">{errors.logoDataUrl}</p>}
      </Section>

      <Section title="Brand colour" description="Used for buttons, links and highlights. The preview updates as you click.">
        <div className="flex flex-wrap gap-2">
          {f.brandColors.map((c) => (
            <button key={c} onClick={() => { set('brandColor', c); applyBrand(c) }} title={c}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium capitalize transition ${f.brandColor === c ? 'border-slate-900 ring-2 ring-slate-900/10 dark:border-white' : 'border-slate-200 hover:border-slate-400 dark:border-slate-700'}`}>
              <span className="h-4 w-4 rounded-full" style={{ background: swatch(c) }} />{c}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Preview</span>
          <button className="btn-primary">Primary button</button>
          <span className="rounded-lg bg-indigo-50 px-2.5 py-1 text-sm font-medium text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">Selected menu item</span>
          <span className="font-mono text-sm font-semibold text-indigo-600 dark:text-indigo-400">EMP-1001</span>
        </div>
        {!PALETTES[f.brandColor] && <p className="text-xs text-rose-600">Unknown colour</p>}
      </Section>
    </>
  )
}

function RegionalTab({ f, set, errors }) {
  const sample = useMemo(() => {
    try {
      return new Intl.NumberFormat(f.locale, { style: 'currency', currency: f.currency || 'USD' }).format(123456.78)
    } catch { return '—' }
  }, [f.locale, f.currency])
  const ym = new Date()
  const stem = `${(f.invoicePrefix || '').toUpperCase()}${ym.getFullYear()}${String(ym.getMonth() + 1).padStart(2, '0')}-001`
  return (
    <>
      <Section title="Currency & format" description="Default currency for new POs and totals, and how numbers and dates are written.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Default currency" required error={errors.currency} hint="3-letter ISO code, e.g. USD, EUR, GBP, EGP, AED, SAR">
            <input className={`input uppercase ${errors.currency ? 'input-error' : ''}`} maxLength={3} value={f.currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} />
          </Field>
          <Field label="Regional format" error={errors.locale}>
            <select className="input" value={f.locale} onChange={(e) => set('locale', e.target.value)}>
              {f.locales.map((l) => <option key={l} value={l}>{LOCALE_LABEL[l] || l}</option>)}
            </select>
          </Field>
        </div>
        <p className="text-sm text-slate-500">Example: <b className="text-slate-800 dark:text-slate-200">{sample}</b></p>
        <p className="flex items-start gap-1.5 text-xs text-slate-500"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />Each PO keeps its own currency; changing the default does not convert existing POs.</p>
      </Section>

      <Section title="Numbering" description="Prefixes for new Employee IDs and issued invoice numbers. Existing numbers never change.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Employee ID prefix" required error={errors.employeeIdPrefix} hint={`Next IDs look like ${(f.employeeIdPrefix || '').toUpperCase()}1001`}>
            <input className={`input uppercase ${errors.employeeIdPrefix ? 'input-error' : ''}`} maxLength={10} value={f.employeeIdPrefix} onChange={(e) => set('employeeIdPrefix', e.target.value.toUpperCase())} />
          </Field>
          <Field label="Invoice number prefix" required error={errors.invoicePrefix} hint={`Next invoice looks like ${stem}`}>
            <input className={`input uppercase ${errors.invoicePrefix ? 'input-error' : ''}`} maxLength={10} value={f.invoicePrefix} onChange={(e) => set('invoicePrefix', e.target.value.toUpperCase())} />
          </Field>
        </div>
      </Section>

      <Section title="Invoice footer" description="Payment terms, bank details or a thank-you note, printed at the bottom of every invoice.">
        <Field error={errors.invoiceFooter}>
          <textarea className="input" rows={4} maxLength={1000} placeholder="e.g. Payment due within 30 days. Bank: … IBAN: …" value={f.invoiceFooter} onChange={(e) => set('invoiceFooter', e.target.value)} />
        </Field>
      </Section>
    </>
  )
}

function AccessTab({ f, set, errors }) {
  const day = (k) => <input type="number" min="1" max="365" className="input" value={f[k] ?? ''} onChange={(e) => set(k, e.target.value === '' ? '' : Number(e.target.value))} />
  return (
    <>
    <Section title="Talent Pool" description="What a candidate needs before they can be accepted, and when waiting is pointed out.">
      <Toggle checked={!!f.talentMandatory} onChange={(v) => set('talentMandatory', v)} label="Technical interview and HR assessment are mandatory"
        description="On: both results are needed to add a candidate, and both must be passed to accept them. Off: preferred, and a reminder shows when one is missing." />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="A position waits too long after (days)" error={errors.talentPositionDays} hint="Counted while it is open, without the days on hold.">{day('talentPositionDays')}</Field>
        <Field label="A candidate waits too long after (days)" error={errors.talentCandidateDays} hint="Counted from the day they were put on the position.">{day('talentCandidateDays')}</Field>
        <Field label="On the joining day, leave the Talent Pool at" error={errors.talentVanishTime} hint="An accepted candidate's position stays there until this time on the day they join.">
          <input type="time" required className="input" value={f.talentVanishTime ?? '09:00'} onChange={(e) => set('talentVanishTime', e.target.value)} /></Field>
      </div>
    </Section>
    <Section title="System date simulator" description="Lets administrators, and whoever has the permission, look at the app as of another day, to see resignations, salaries and invoices coming. Only they see that date, and nothing is saved meanwhile.">
      <Toggle checked={f.dateSimulationEnabled} disabled={!f.dateSimulationAllowedByServer}
        onChange={(v) => set('dateSimulationEnabled', v)}
        label="Show the System Date simulator"
        description={f.dateSimulationAllowedByServer
          ? 'When turned off, whoever is looking at another day is back on the real date.'
          : 'Disabled on this server (ALLOW_DATE_SIMULATION=false).'} />
      {errors.dateSimulationEnabled && <p className="text-xs text-rose-600">{errors.dateSimulationEnabled}</p>}
    </Section>
    </>
  )
}


// ====================================================================== festive designs

const fmtDay = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')

/** The festive designs of users' own profile pages, and of the whole system: each off, on every year, or between two dates. */
function SeasonTab() {
  const toast = useToast()
  const { reload } = useLooks()
  const [list, setList] = useState(null)
  const load = () => api.get('/api/settings/festives').then(setList).catch((e) => toast.error('Could not load the festive designs', errorText(e)))
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!list) return <div className="card overflow-hidden"><TableSkeleton rows={6} cols={4} /></div>
  const shown = list.find((d) => d.shownNow)
  return (
    <div className="space-y-5">
      <p className="flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Each design dresses up users' own profile pages. It also dresses the whole system: a winter night at Christmas, a mosque courtyard in Ramadan, a wizarding world at Halloween. What cards and tables say stays as it is. Today (the app's date is {fmtDay(list[0]?.today)}) the design is{' '}
          <b>{shown ? shown.title : 'none'}</b>. If two are on the same day, a scheduled one wins over a yearly one.
          Everyone can switch it off for themselves (or, at Halloween, pick one of three) with the faint icon in the top bar (the system) and on their profile (the profile), and those who ask their device for less motion see it still.</span>
      </p>
      {list.map((d) => <FestiveCard key={d.key} d={d} onSaved={() => { load(); reload() }} />)}
    </div>
  )
}

function FestiveCard({ d, onSaved }) {
  const toast = useToast()
  const design = FESTIVES[d.key]
  const year = Number((d.today || '').slice(0, 4)) || new Date().getFullYear()
  const [f, setF] = useState({ mode: d.mode, from: d.from || d.yearlyFrom || `${year}-12-01`, to: d.to || d.yearlyTo || `${year}-12-31` })
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const dirty = f.mode !== d.mode || (f.mode === 'SCHEDULED' && (f.from !== d.from || f.to !== d.to))
  const modes = [
    ['OFF', 'Off', 'It never shows.'],
    [d.yearlyMode, d.yearlyLabel, `${d.yearlyHint} Next: ${fmtDay(d.yearlyFrom)} to ${fmtDay(d.yearlyTo)}.`],
    ['SCHEDULED', 'Scheduled', 'On between two days you pick (both included).'],
  ]
  const save = async () => {
    setSaving(true)
    try {
      const r = await api.put(`/api/settings/festives/${d.key}`, f.mode === 'SCHEDULED' ? f : { mode: f.mode })
      setErrors({})
      toast.success(`${d.title} design saved`, r.activeNow ? 'It is on from today.' : r.mode === 'OFF' ? 'It is off.' : 'It will show when its days come.')
      onSaved()
    } catch (e) { setErrors(e.fieldErrors || {}); toast.error('Could not save', errorText(e)) } finally { setSaving(false) }
  }
  const Icon = design?.icon || Sparkles
  return (
    <Section title={<span className="flex flex-wrap items-center gap-2"><Icon className="h-4 w-4 text-amber-500" />{d.title}
      {d.shownNow ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">Showing today</span>
        : d.activeNow ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">On, but another design wins today</span>
          : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-700/60 dark:text-slate-300">Not showing today</span>}</span>}
      description={design?.description}>
      <div className="space-y-2" role="radiogroup" aria-label={`When the ${d.title} design shows`}>
        {modes.map(([k, label, hint]) => (
          <label key={k} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${f.mode === k ? 'border-indigo-300 bg-indigo-50/60 dark:border-indigo-400/40 dark:bg-indigo-500/10' : 'border-slate-200 dark:border-slate-700'}`}>
            <input type="radio" name={`season-mode-${d.key}`} className="mt-1 h-4 w-4 accent-indigo-600" checked={f.mode === k} onChange={() => setF({ ...f, mode: k })} />
            <span><span className="block text-sm font-semibold">{label}</span><span className="block text-xs text-slate-500">{hint}</span></span>
          </label>
        ))}
      </div>
      {f.mode === 'SCHEDULED' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="First day" error={errors.from}><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="Last day" error={errors.to}><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Link to={`/profile?preview=${d.key}`} className="btn-secondary mr-auto"><ExternalLink className="h-4 w-4" /><span className="sm:hidden">Preview</span><span className="hidden sm:inline">Show the design on my profile</span></Link>
        {dirty && <span className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">Unsaved changes</span>}
        <button className="btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? <Spinner className="h-4 w-4" /> : <Save className="h-4 w-4" />}Save</button>
      </div>
    </Section>
  )
}
