// The signed-in user's own profile: name, HR code and email (kept by an administrator), a profile picture and cover
// (Instagram / Facebook shapes), photos, and a banner of up to five stickers made from their pictures.
// Only ever the user's own: there is no address for anyone else's profile.
// When an administrator turns a festive design on (Settings → Festive designs), this page alone dresses up for it.
// The designs (Christmas, Ramadan, …) live in components/festives.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Check, Pencil, Camera, ChevronLeft, ChevronRight, ImagePlus, Mail, BadgeCheck, AtSign, Sparkles, Trash2, X, Plus } from 'lucide-react'
import { api, errorText } from '../api'
import { useAuth, useSettings, useToast } from '../context'
import { ConfirmDialog, Modal, CardSkeleton, Skeleton } from '../components/ui'
import ImageCropper, { openPicture } from '../components/ImageCropper'
import StickerMaker from '../components/StickerMaker'
import { Tilt } from '../components/Festive'
import { FESTIVES, FESTIVE_LIST } from '../components/festives'
import { DelegationPanel } from '../components/Delegation'
import SignInOptions from '../components/SignInOptions'
import { ExtraStar } from '../components/ExtraPermissions'

const TILTS = [-6, 4, -3, 6, -4]

export default function Profile() {
  const toast = useToast()
  const { user, can, refresh } = useAuth()
  const { settings } = useSettings()
  const [params, setParams] = useSearchParams()
  const [p, setP] = useState(null)
  const [error, setError] = useState('')
  const [crop, setCrop] = useState(null)          // { kind, bitmap }
  const [busy, setBusy] = useState(false)
  const [stickerOpen, setStickerOpen] = useState(false)
  const [viewer, setViewer] = useState(null)      // a photo
  const [removing, setRemoving] = useState(null)  // { image, label }
  const [titleDraft, setTitleDraft] = useState(null)   // null: not editing
  const fileRef = useRef(null)
  const pendingKind = useRef('PHOTO')

  const load = useCallback(() => api.get('/api/me/profile').then(setP).catch((e) => setError(errorText(e))), [])
  useEffect(() => { load() }, [load])

  // administrators can look at any design before it starts (?preview=ramadan; "festive" is the older Christmas link)
  const asked = params.get('preview') === 'festive' ? 'christmas' : params.get('preview')
  const previewing = can?.admin && FESTIVES[asked] ? asked : null
  const design = FESTIVES[previewing || p?.festiveKey] || null
  const seasonOn = !!design
  // each person may switch the look off for themselves (kept on this browser, for this design this year: next time it comes back)
  const season = `${design?.key || ''}-${new Date().getFullYear()}`
  const offKey = `poms.festiveOff.${user?.username || ''}`
  const [festiveOff, setFestiveOff] = useState(false)
  useEffect(() => { try { setFestiveOff(!!design && localStorage.getItem(offKey) === season) } catch { /* private mode */ } }, [offKey, season, design])
  const switchFestive = () => setFestiveOff((off) => {
    try { if (off) localStorage.removeItem(offKey); else localStorage.setItem(offKey, season) } catch { /* private mode: just this visit */ }
    return !off
  })
  const festive = seasonOn && !festiveOff

  const saveTitle = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      setP(await api.put('/api/me/title', { title: titleDraft }))
      setTitleDraft(null); refresh()
      toast.success('Title saved')
    } catch (err) { toast.error('Could not save your title', errorText(err)) } finally { setBusy(false) }
  }
  const pick = (kind) => { pendingKind.current = kind; fileRef.current?.click() }
  const onFile = async (file) => {
    if (!file) return
    try { setCrop({ kind: pendingKind.current, bitmap: await openPicture(file) }) } catch (e) { toast.error('Could not open the picture', e.message) }
  }
  const send = async (kind, blob, cutOut = false) => {
    const fd = new FormData()
    fd.append('kind', kind)
    fd.append('cutOut', String(cutOut))
    fd.append('file', blob, kind === 'STICKER' ? 'sticker.png' : 'picture.jpg')
    await api.form('/api/me/images', fd)
  }
  const saveCrop = async (blob) => {
    setBusy(true)
    try {
      await send(crop.kind, blob)
      toast.success(crop.kind === 'AVATAR' ? 'Profile picture updated' : crop.kind === 'COVER' ? 'Cover updated' : 'Photo added')
      setCrop(null)
      await load()
      if (crop.kind === 'AVATAR') refresh()
    } catch (e) { toast.error('Could not save the picture', errorText(e)) } finally { setBusy(false) }
  }
  const saveSticker = async (blob, cutOut) => {
    setBusy(true)
    try {
      await send('STICKER', blob, cutOut)
      toast.success('Sticker added', 'It is on your banner now.')
      setStickerOpen(false)
      await load()
    } catch (e) { toast.error('Could not add the sticker', errorText(e)) } finally { setBusy(false) }
  }
  const remove = async () => {
    const { image } = removing
    setBusy(true)
    try {
      await api.del(`/api/me/images/${image.id}`)
      setRemoving(null); setViewer(null)
      await load()
      if (image.kind === 'AVATAR') refresh()
    } catch (e) { toast.error('Could not remove it', errorText(e)) } finally { setBusy(false) }
  }
  const moveSticker = async (i, to) => {
    const ids = p.stickers.map((s) => s.id)
    if (to < 0 || to >= ids.length) return
    const [x] = ids.splice(i, 1)
    ids.splice(to, 0, x)
    setP((cur) => ({ ...cur, stickers: ids.map((id) => cur.stickers.find((s) => s.id === id)) }))
    try { await api.put('/api/me/images/order', { kind: 'STICKER', ids }) } catch (e) { toast.error('Could not reorder', errorText(e)); load() }
  }

  if (error) return <div className="card p-6 text-sm text-rose-600">{error}</div>
  if (!p) return (
    <div className="space-y-6" role="status" aria-label="Loading">
      <div className="card overflow-hidden"><Skeleton className="h-40 w-full rounded-none" /><div className="flex items-center gap-4 p-5"><Skeleton className="h-20 w-20 rounded-full" /><div className="flex-1 space-y-2.5"><Skeleton className="h-5 w-48" /><Skeleton className="h-3.5 w-32" /></div></div></div>
      <CardSkeleton lines={4} />
    </div>
  )

  const surface = festive ? `${design.glass} rounded-2xl` : 'card'
  const { Scene, Plate, Topper, Frame, CoverDecor, AvatarDecor } = design || {}
  const SwitchIcon = design?.icon
  const muted = festive ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
  const firstName = (p.fullName || user?.fullName || '').split(' ')[0]
  const extraNames = (p.extraPermissions || []).map((x) => x.label).join(', ')
  const initials = (p.fullName || '?').split(' ').map((s) => s[0]).slice(0, 2).join('').toUpperCase()

  return (
    <div className={`relative ${festive ? 'pb-16' : ''}`}>
      {festive && <Scene />}
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="hidden"
        onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }} />

      <div className={`relative z-10 mx-auto max-w-5xl space-y-5 ${festive && design.tree ? 'festive-beside-tree' : ''}`}>
        {/* the festive switches: this person's own on / off, and (administrators) which design to show */}
        {(seasonOn || can?.admin) && (
          <div className="flex flex-wrap items-center justify-end gap-2">
          {/* the season's look, on or off for this person: a quiet switch in the corner, clearer on hover */}
          {seasonOn && (
            <button type="button" role="switch" aria-checked={!festiveOff} onClick={switchFestive}
              title={festiveOff ? `Turn the ${design.title} look back on` : `Turn the ${design.title} look off (just for you)`}
              className="flex items-center gap-2 rounded-full bg-slate-900/80 px-3 py-1.5 text-xs font-semibold text-white opacity-75 shadow-lg ring-1 ring-white/15 transition hover:opacity-100 focus-visible:opacity-100">
              <SwitchIcon className={`h-4 w-4 ${festiveOff ? 'text-slate-400' : design.switchIcon}`} />
              <span>{design.title} look</span>
              <span className={`relative h-4 w-7 rounded-full transition ${festiveOff ? 'bg-slate-500' : 'bg-emerald-400'}`}>
                <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${festiveOff ? 'left-0.5' : 'left-[0.875rem]'}`} />
              </span>
            </button>
          )}
          {/* administrators: look at any festive design on this page, before or outside its days */}
          {can?.admin && (
            <label className="flex items-center gap-2 rounded-full bg-slate-900/80 py-1 pl-3 pr-1.5 text-xs font-semibold text-white opacity-75 shadow-lg ring-1 ring-white/15 transition hover:opacity-100 focus-within:opacity-100">
              <Sparkles className="h-4 w-4 text-amber-200" />
              <span>Show design</span>
              <select className="rounded-full border-0 bg-white/10 py-0.5 pl-2 pr-7 text-xs font-semibold text-white focus:ring-1 focus:ring-amber-200 [&>option]:text-slate-900"
                value={previewing || ''} aria-label="Show a festive design"
                onChange={(e) => setParams((cur) => { const n = new URLSearchParams(cur); if (e.target.value) n.set('preview', e.target.value); else n.delete('preview'); return n }, { replace: true })}>
                <option value="">{p.festiveKey ? `As scheduled (${FESTIVES[p.festiveKey]?.title || p.festiveKey})` : 'As scheduled (none today)'}</option>
                {FESTIVE_LIST.map((d) => <option key={d.key} value={d.key}>{d.title}</option>)}
              </select>
            </label>
          )}
          </div>
        )}
        {festive && (
          <div className="pt-2 text-center">
            <p className={`text-amber-200/80 ${design.eyebrowClass || 'font-serif text-sm uppercase tracking-[.35em]'}`}>{design.eyebrow}</p>
            <h1 className="festive-glow mt-1 font-serif text-3xl text-amber-50 sm:text-4xl">{design.greeting(firstName)}</h1>
            {(design.wish || settings?.companyName) && <p className="mt-1 text-sm text-slate-300">{[design.wish, settings?.companyName && `from everyone at ${settings.companyName}`].filter(Boolean).join(', ')}</p>}
          </div>
        )}

        {/* ---------------- header: cover, picture, details */}
        <Tilt disabled={!festive} max={4} className={festive && Frame ? 'pb-10 pt-12' : ''}>
          <section className={`${surface} relative overflow-hidden`}>
            {festive && Plate && !Frame && <Plate />}
            {festive && Topper && <Topper />}
            <div className={`group relative aspect-[820/312] w-full ${p.cover ? '' : festive ? design.cover : 'bg-gradient-to-br from-[#0a2240] via-[#14507a] to-[#1fa3b8]'}`}>
              {p.cover && <img src={p.cover.url} alt="Your cover" className="h-full w-full object-cover" />}
              {festive && <CoverDecor />}
              <div className="absolute bottom-3 right-3 z-10 flex gap-2">
                <button className="flex items-center gap-1.5 rounded-lg bg-black/65 px-3 py-1.5 text-xs font-semibold text-white hover:bg-black/75" onClick={() => pick('COVER')}>
                  <Camera className="h-4 w-4" />{p.cover ? 'Change cover' : 'Add a cover'}
                </button>
                {p.cover && (
                  <button className="rounded-lg bg-black/65 p-1.5 text-white hover:bg-black/75" onClick={() => setRemoving({ image: p.cover, label: 'your cover picture' })} aria-label="Remove the cover picture">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            <div className="relative px-4 pb-5 sm:px-6">
              {/* only the picture overlaps the cover; the name always starts below it */}
              <div className="flex items-start gap-x-4 sm:gap-x-5">
                <div className={`festive-depth-2 relative -mt-12 shrink-0 sm:-mt-16 ${festive ? design.avatarRoom || '' : ''}`}>
                  <div className={`h-24 w-24 overflow-hidden rounded-full ring-4 sm:h-32 sm:w-32 ${festive ? design.ring : 'ring-white dark:ring-surface-card'} bg-gradient-to-br from-[#183c60] to-[#10233c]`}>
                    {p.avatar
                      ? <img src={p.avatar.url} alt="Your profile picture" className="h-full w-full object-cover" />
                      : <span className="grid h-full w-full place-items-center text-2xl font-bold text-cyan-50 sm:text-3xl">{initials}</span>}
                  </div>
                  {festive && <AvatarDecor />}
                  <button className="absolute bottom-0.5 right-0.5 rounded-full bg-indigo-600 p-2 text-white shadow-lg ring-2 ring-white hover:bg-indigo-700 dark:ring-surface-card"
                    onClick={() => pick('AVATAR')} aria-label={p.avatar ? 'Change your profile picture' : 'Add a profile picture'} title="Profile picture (square)">
                    <Camera className="h-4 w-4" />
                  </button>
                </div>
                <div className="min-w-0 flex-1 pt-3">
                  <h2 className={`text-xl font-bold leading-tight [overflow-wrap:anywhere] sm:text-3xl ${festive ? 'font-serif' : ''} ${p.extraPermissions?.length ? (festive ? 'text-fuchsia-300' : 'text-fuchsia-700 dark:text-fuchsia-300') : festive ? 'text-white' : ''}`}>{p.fullName}
                    {/* fuchsia name + symbol: they have permissions on top of their role */}
                    {p.extraPermissions?.length > 0 && <span className="ml-2 inline-block align-middle" role="img" title={`On top of the role: ${extraNames}`} aria-label={`Has permissions on top of the role: ${extraNames}`}><ExtraStar className="h-5 w-5 sm:h-6 sm:w-6" /></span>}</h2>
                  {/* the title is theirs; the role (what they may do) is said separately */}
                  {titleDraft !== null ? (
                    <form onSubmit={saveTitle} className="mt-1.5 flex max-w-md items-center gap-1.5">
                      <input className="input py-1.5" maxLength={100} value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setTitleDraft(null) }}
                        placeholder="e.g. Senior Recruiter" aria-label="Your title" autoFocus />
                      <button className="btn-primary px-2.5" disabled={busy} aria-label="Save your title"><Check className="h-4 w-4" /></button>
                      <button type="button" className="btn-secondary px-2.5" onClick={() => setTitleDraft(null)} aria-label="Cancel"><X className="h-4 w-4" /></button>
                    </form>
                  ) : (p.title || can?.ownTitle) && (
                    <p className={`mt-0.5 flex items-center gap-1.5 text-sm sm:text-base ${festive ? 'text-slate-100' : 'text-slate-700 dark:text-slate-200'}`}>
                      <span className={`[overflow-wrap:anywhere] ${p.title ? 'font-medium' : 'italic opacity-60'}`}>{p.title || 'No title yet'}</span>
                      {can?.ownTitle && <button className="shrink-0 rounded p-1 opacity-60 hover:opacity-100" onClick={() => setTitleDraft(p.title || '')} aria-label="Change your title" title="Change your title"><Pencil className="h-3.5 w-3.5" /></button>}
                    </p>
                  )}
                  <p className={`mt-1 text-sm ${muted}`}>Role: {p.roleLabel}</p>
                  {p.avatar && (
                    <button className={`mt-1 text-xs font-medium hover:underline ${festive ? 'text-slate-300' : 'text-slate-500'}`} onClick={() => setRemoving({ image: p.avatar, label: 'your profile picture' })}>Remove picture</button>
                  )}
                </div>
              </div>
              <dl className="mt-5 grid gap-3 sm:grid-cols-3">
                <Detail icon={BadgeCheck} label="HR code" value={p.hrCode} festive={festive} />
                <Detail icon={Mail} label="Email" value={p.email || (p.username.includes('@') ? p.username : null)} festive={festive} />
                <Detail icon={AtSign} label="Username" value={p.loginName || (p.username.includes('@') ? null : p.username)} festive={festive} mono />
              </dl>
              <p className={`mt-3 text-xs ${muted}`}>Your name, HR code and email are kept by your administrator: ask them if something needs changing.</p>
            </div>
          </section>
          {festive && Frame && <Frame />}
        </Tilt>

        {/* ---------------- signing in: their own username, and this device's fingerprint */}
        <SignInOptions profile={p} onProfile={setP} surface={surface} festive={festive} muted={muted} />

        {/* ---------------- delegation: lending some permissions to someone else for a period */}
        <DelegationPanel surface={surface} festive={festive} muted={muted} />

        {/* ---------------- sticker banner */}
        <section className={`${surface} p-4 sm:p-5`}>
          {festive && Plate && <Plate />}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className={`font-semibold ${festive ? 'font-serif text-lg text-white' : ''}`}>My stickers</h2>
              <p className={`text-xs ${muted}`}>{p.stickers.length} of {p.limits.stickers} · made from your pictures, cut out or whole</p>
            </div>
            <button className="btn-primary" disabled={p.stickers.length >= p.limits.stickers} onClick={() => setStickerOpen(true)}
              title={p.stickers.length >= p.limits.stickers ? 'Five is the most: remove one to add another' : undefined}>
              <Sparkles className="h-4 w-4" />Make a sticker
            </button>
          </div>
          <StickerBanner stickers={p.stickers} max={p.limits.stickers} festive={festive} onAdd={() => setStickerOpen(true)}
            onMove={moveSticker} onRemove={(s) => setRemoving({ image: s, label: 'this sticker' })} />
        </section>

        {/* ---------------- photos */}
        <section className={`${surface} p-4 sm:p-5`}>
          {festive && Plate && <Plate />}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className={`font-semibold ${festive ? 'font-serif text-lg text-white' : ''}`}>My photos</h2>
              <p className={`text-xs ${muted}`}>{p.photos.length} of {p.limits.photos} · square, portrait (4:5) or landscape (1.91:1), as on Instagram</p>
            </div>
            <button className="btn-secondary" disabled={p.photos.length >= p.limits.photos} onClick={() => pick('PHOTO')}><ImagePlus className="h-4 w-4" />Add a photo</button>
          </div>
          {p.photos.length ? (
            <div className="mt-4 grid grid-cols-3 gap-1 sm:gap-2">
              {p.photos.map((ph) => (
                <button key={ph.id} className="group relative aspect-square overflow-hidden rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 sm:rounded-lg" onClick={() => setViewer(ph)} aria-label="Open photo">
                  <img src={ph.url} alt="" loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
                </button>
              ))}
            </div>
          ) : (
            <button className={`mt-4 flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-sm ${festive ? 'border-white/20 text-slate-300 hover:bg-white/5' : 'border-slate-300 text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-[#4e5058]/30'}`} onClick={() => pick('PHOTO')}>
              <ImagePlus className="h-7 w-7" />Add your first photo
            </button>
          )}
        </section>
      </div>

      {crop && (
        <ImageCropper open kind={crop.kind} bitmap={crop.bitmap} busy={busy} onClose={() => setCrop(null)} onDone={saveCrop}
          title={crop.kind === 'AVATAR' ? 'Profile picture' : crop.kind === 'COVER' ? 'Cover picture' : 'Add a photo'} />
      )}
      <StickerMaker open={stickerOpen} onClose={() => setStickerOpen(false)} onSave={saveSticker} saving={busy} photos={p.photos} />
      <Modal open={!!viewer} onClose={() => setViewer(null)} title="Photo" width="max-w-3xl"
        footer={viewer && <button className="btn-secondary text-rose-600" onClick={() => setRemoving({ image: viewer, label: 'this photo' })}><Trash2 className="h-4 w-4" />Remove</button>}>
        {viewer && <img src={viewer.url} alt="" className="mx-auto max-h-[70vh] w-auto rounded-lg" style={{ aspectRatio: `${viewer.width} / ${viewer.height}` }} />}
      </Modal>
      <ConfirmDialog open={!!removing} onClose={() => setRemoving(null)} onConfirm={remove} busy={busy} title="Remove it?" confirmLabel="Remove">
        This removes {removing?.label} from your profile. It can't be brought back, but you can always add another.
      </ConfirmDialog>
    </div>
  )
}

function Detail({ icon: Icon, label, value, festive, mono }) {
  return (
    <div className={`flex min-w-0 items-center gap-3 rounded-xl p-3 ${festive ? 'bg-white/5 ring-1 ring-white/10' : 'bg-slate-50 dark:bg-slate-800/50'}`}>
      <Icon className={`h-5 w-5 shrink-0 ${festive ? 'text-amber-200' : 'text-cyan-700 dark:text-cyan-300'}`} />
      <div className="min-w-0">
        <dt className={`text-[11px] font-semibold uppercase tracking-wide ${festive ? 'text-slate-300' : 'text-slate-500'}`}>{label}</dt>
        <dd className={`truncate text-sm font-medium ${mono ? 'font-mono' : ''} ${value ? '' : 'italic opacity-60'}`} title={value || undefined}>{value || 'Not set yet'}</dd>
      </div>
    </div>
  )
}

/** The banner: stickers on a soft band, gently tilted; in the festive theme they hang like ornaments from a string. */
function StickerBanner({ stickers, max, festive, onAdd, onMove, onRemove }) {
  const empty = Math.max(0, max - stickers.length)
  return (
    <div className={`relative mt-4 overflow-hidden rounded-2xl ${festive ? 'bg-gradient-to-b from-white/[.06] to-white/[.02] pt-8' : 'bg-gradient-to-r from-indigo-50 via-cyan-50 to-amber-50 dark:from-indigo-500/10 dark:via-cyan-500/10 dark:to-amber-500/10'}`}>
      {festive && (
        <svg className="pointer-events-none absolute inset-x-0 top-2 h-6 w-full" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 2 Q 50 10 100 2" fill="none" stroke="#e6c27a" strokeWidth=".4" />
        </svg>
      )}
      <ul className="flex min-h-[11rem] flex-wrap items-center justify-center gap-x-6 gap-y-4 px-4 py-5 sm:justify-around">
        {stickers.map((s, i) => (
          <li key={s.id} className={`group relative ${festive ? 'festive-ornament' : ''}`} style={festive ? { animationDelay: `${-i * 0.9}s` } : undefined}>
            {festive && <span className="absolute -top-12 left-1/2 h-12 w-px -translate-x-1/2 bg-amber-200/60" aria-hidden="true" />}
            <img loading="lazy" decoding="async" src={s.url} alt={s.cutOut ? 'Sticker (cut out)' : 'Sticker'}
              className="h-24 w-auto max-w-[9rem] object-contain drop-shadow-[0_6px_10px_rgba(15,23,42,.25)] transition duration-300 group-hover:scale-110 group-hover:rotate-0 sm:h-28"
              style={{ transform: festive ? undefined : `rotate(${TILTS[i % TILTS.length]}deg)` }} />
            {/* on hover or keyboard focus: move and remove */}
            <div className="absolute -bottom-2 left-1/2 flex -translate-x-1/2 gap-1 rounded-full bg-white/95 p-0.5 opacity-0 shadow-md ring-1 ring-slate-200 transition group-hover:opacity-100 group-focus-within:opacity-100 dark:bg-slate-800 dark:ring-slate-700">
              <button className="rounded-full p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700" disabled={i === 0} onClick={() => onMove(i, i - 1)} aria-label="Move left"><ChevronLeft className="h-3.5 w-3.5" /></button>
              <button className="rounded-full p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10" onClick={() => onRemove(s)} aria-label="Remove this sticker"><X className="h-3.5 w-3.5" /></button>
              <button className="rounded-full p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700" disabled={i === stickers.length - 1} onClick={() => onMove(i, i + 1)} aria-label="Move right"><ChevronRight className="h-3.5 w-3.5" /></button>
            </div>
          </li>
        ))}
        {Array.from({ length: empty }, (_, i) => (
          <li key={`empty-${i}`}>
            <button onClick={onAdd} aria-label="Make a sticker"
              className={`grid h-20 w-20 place-items-center rounded-full border-2 border-dashed transition sm:h-24 sm:w-24 ${festive ? 'border-amber-200/30 text-amber-100/60 hover:border-amber-200/70 hover:text-amber-100' : 'border-slate-300 text-slate-400 hover:border-indigo-400 hover:text-indigo-500 dark:border-slate-600'}`}>
              <Plus className="h-6 w-6" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
