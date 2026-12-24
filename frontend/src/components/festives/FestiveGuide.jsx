// Shown once to each person, the first time they meet a festive design: which little icon turns it on and off, on the
// system and on their profile. The icon stays usable meanwhile, so it can be tried. Waits for pop-ups to be closed.
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ICONS, STYLES, TITLES, useLooks } from './looks'

const WORD = { christmas: 'snowflake', ramadan: 'moon', halloween: 'hat' }
const AT = { system: '[data-look-toggle=system]', menu: '#user-menu', profile: '[data-look-toggle=profile]' }
const busy = () => [...document.querySelectorAll('[role=dialog]')].some((d) => !d.hasAttribute('data-festive-guide'))

export default function FestiveGuide() {
  const { key, systemKey, seen } = useLooks()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [step, setStep] = useState(systemKey ? 'system' : pathname === '/profile' ? 'profile' : 'menu')
  const [box, setBox] = useState(null)   // where the icon is; null: wait
  const card = useRef(null), main = useRef(null), calm = useRef(0)
  const next = pathname === '/profile' ? 'profile' : 'menu'

  // someone walks to their profile by themselves, or away from it
  useEffect(() => { if (step !== 'system') setStep(next) }, [next]) // eslint-disable-line react-hooks/exhaustive-deps

  // follow the icon; hide while something else is open, and start only once the page has been quiet for a moment
  useEffect(() => {
    let raf = 0, last = ''
    let el = null
    const look = () => {
      raf = requestAnimationFrame(look)
      const now = document.querySelector(AT[step])
      if (now !== el) { if (el) el.style.opacity = ''; el = now; if (el && step === 'profile') el.scrollIntoView({ block: 'center' }) }
      if (!el || busy()) { calm.current = 0; if (last) { last = ''; setBox(null) } return }
      calm.current ||= performance.now()
      if (!last && performance.now() - calm.current < (step === 'system' ? 1500 : 250)) return
      if (step !== 'menu') el.style.opacity = 1
      const r = el.getBoundingClientRect(), side = Math.max(r.width, r.height, 40) + 4
      const wide = step === 'menu'
      const b = { x: r.left + r.width / 2, y: r.top + r.height / 2, w: wide ? r.width + 8 : side, h: wide ? r.height + 8 : side, vw: document.documentElement.clientWidth, vh: window.innerHeight }
      const said = Object.values(b).map(Math.round).join()
      if (said !== last) { last = said; setBox(b) }
    }
    raf = requestAnimationFrame(look)
    return () => { cancelAnimationFrame(raf); if (el) el.style.opacity = '' }
  }, [step])

  const showing = !!box
  useEffect(() => { if (showing) main.current?.focus({ preventScroll: true }) }, [showing, step])
  useEffect(() => {
    if (!showing) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); seen() }
      if (e.key !== 'Tab') return
      // Tab goes round the icon and the guide's own buttons
      const stops = [step !== 'menu' && document.querySelector(AT[step]), ...card.current.querySelectorAll('button')].filter(Boolean)
      const i = stops.indexOf(document.activeElement)
      e.preventDefault(); stops[(i + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showing, step, seen])

  if (!box) return null
  const Icon = ICONS[key], word = WORD[key], title = TITLES[key]
  const L = box.x - box.w / 2, T = box.y - box.h / 2, R = L + box.w, B = T + box.h, r = Math.min(20, box.h / 2)
  const width = Math.min(344, box.vw - 24), left = Math.max(12, Math.min(box.vw - width - 12, box.x - width / 2))
  const many = !!STYLES[key]   // a menu with several looks, instead of a switch
  const text = {
    system: many ? [`Pick your ${title} look`, <>There are three. Click this {word} to choose the one you like, or to turn the look off. Try it now if you like.</>] : [`The system has a ${title} look`, <>Prefer it plain? Click this {word} to turn the look off, and click it again to bring it back. Try it now if you like.</>],
    menu: systemKey
      ? ['Your profile has its own look', <>Open <b>My profile</b> from this menu. {many ? <>The {word} at the top right of that page picks its look, which can be a different one.</> : <>The {word} at the top right of that page turns only your profile&rsquo;s look on or off.</>}</>]
      : [`Your profile has a ${title} look`, <>Open <b>My profile</b> from this menu to see it. The {word} at the top right of that page turns it off, and on again.</>],
    profile: ['This one is for your profile', many ? <>This {word} picks the look of your profile page only.</> : <>This {word} turns the look on or off on your profile page only.</>],
  }[step]
  const steps = systemKey ? 2 : 1, at = step === 'system' ? 1 : steps

  return (
    <div className="pointer-events-none fixed inset-0 z-[90] print:hidden">
      {/* dims the page, with a hole where the icon is: it can still be clicked */}
      <div className="pointer-events-auto absolute inset-0 bg-slate-950/60"
        style={{ clipPath: `path(evenodd, "M0 0H${box.vw + 40}V${box.vh + 40}H0ZM${L + r} ${T}H${R - r}A${r} ${r} 0 0 1 ${R} ${T + r}V${B - r}A${r} ${r} 0 0 1 ${R - r} ${B}H${L + r}A${r} ${r} 0 0 1 ${L} ${B - r}V${T + r}A${r} ${r} 0 0 1 ${L + r} ${T}Z")` }} />
      <span className="pointer-events-none absolute border-2 border-amber-300 shadow-[0_0_22px_4px_rgba(252,211,77,.45)]" style={{ left: L, top: T, width: box.w, height: box.h, borderRadius: r }} />
      <div ref={card} data-festive-guide role="dialog" aria-labelledby="fg-title" aria-describedby="fg-text"
        className="pointer-events-auto absolute rounded-2xl bg-white p-5 text-slate-900 shadow-2xl dark:bg-surface-card dark:text-slate-100 dark:ring-1 dark:ring-white/10" style={{ left, top: B + 16, width }}>
        <span className="absolute -top-1.5 h-3 w-3 rotate-45 bg-white dark:bg-surface-card" style={{ left: Math.max(18, Math.min(width - 30, box.x - left - 6)) }} />
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-300/15 dark:text-amber-200"><Icon size={20} /></span>
          <div className="min-w-0">
            <h2 id="fg-title" className="text-base font-semibold leading-snug">{text[0]}</h2>
            <p id="fg-text" className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{text[1]} Only you see the change.</p>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-end gap-2">
          {steps > 1 && <span className="mr-auto text-xs text-slate-500 dark:text-slate-400">{at} of {steps}</span>}
          {step === 'system' && <>
            <button type="button" className="btn-ghost" onClick={seen}>Skip</button>
            <button type="button" ref={main} className="btn-primary" onClick={() => setStep(next)}>Next</button>
          </>}
          {step === 'menu' && <>
            <button type="button" className="btn-ghost" onClick={() => navigate('/profile')}>Show me</button>
            <button type="button" ref={main} className="btn-primary" onClick={seen}>Got it</button>
          </>}
          {step === 'profile' && <button type="button" ref={main} className="btn-primary" onClick={seen}>Got it</button>}
        </div>
      </div>
    </div>
  )
}
