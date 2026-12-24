// Which festive design is on today, and whether this person wants it: one switch for the whole system, one for their
// profile. The server remembers both, for this design this season (next time it comes back on). Kept apart from the
// designs themselves (index.jsx), which only download where they are shown.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Ban, Check, Moon, Snowflake } from 'lucide-react'
import { api, errorText } from '../../api'
import { useAuth, useSystem, useToast } from '../../context'
import { WitchHat } from './WitchHat'
import road from './halloween/road/small.webp'
import lake from './halloween/lake/small.webp'
import grove from './halloween/grove/small.webp'

export const TITLES = { christmas: 'Christmas', ramadan: 'Ramadan', halloween: 'Halloween' }
export const ICONS = { christmas: Snowflake, ramadan: Moon, halloween: WitchHat }
// the designs that also dress the whole system
const WHOLE_SYSTEM = ['christmas', 'ramadan', 'halloween']
// the designs with several looks to choose between, as the server lists them (SeasonThemeService.Festive); the first is what
// people get until they pick
export const STYLES = {
  halloween: [
    { key: 'grove', title: 'Book of spells', text: 'A forest clearing, parchment pages', picture: grove },
    { key: 'road', title: 'Castle road', text: 'Lamps and pumpkins, blue and gold', picture: road },
    { key: 'lake', title: 'Moonlit lake', text: 'Water and lanterns, violet and silver', picture: lake },
  ],
}

const Ctx = createContext({ key: null, off: [], guide: false, seen: () => {}, isOn: () => false, styleOf: () => null, pick: () => {}, flip: () => {}, reload: () => {} })
export const useLooks = () => useContext(Ctx)

export function LooksProvider({ children }) {
  const { user } = useAuth()
  const { date } = useSystem()
  const toast = useToast()
  const kept = `poms.festive.${user.username}`
  // last time's answer first, so the page doesn't change its clothes in front of you
  const [s, setS] = useState(() => { try { return JSON.parse(localStorage.getItem(kept)) || { key: null, off: [] } } catch { return { key: null, off: [] } } })
  const take = useCallback((r) => { setS(r); try { localStorage.setItem(kept, JSON.stringify({ key: r.key, off: r.off, styles: r.styles })) } catch { /* private mode */ } }, [kept])

  const [asked, setAsked] = useState(0)
  useEffect(() => {
    if (!date) return undefined
    let gone = false
    const load = async () => {
      let r = await api.get('/api/me/festive')
      // the profile's switch used to be kept in the browser only: hand it over once
      const old = `poms.festiveOff.${user.username}`
      let was = null
      try { was = localStorage.getItem(old) } catch { /* private mode */ }
      if (was && r.key && was === `${r.key}-${new Date().getFullYear()}` && !date.simulated) {
        r = await api.put('/api/me/festive', { where: 'profile', key: r.key, on: false })
        localStorage.removeItem(old)
      }
      if (!gone) take(r)
    }
    load().catch(() => {})
    return () => { gone = true }
  }, [user.username, date?.systemDate, date?.simulated, take, asked]) // eslint-disable-line react-hooks/exhaustive-deps

  const simulated = !!date?.simulated
  const value = useMemo(() => {
    const isOn = (where, key) => !!key && !s.off.includes(`${where}:${key}`)
    const flip = async (where, key) => {
      const on = !isOn(where, key), name = `${where}:${key}`
      const next = { ...s, off: on ? s.off.filter((x) => x !== name) : [...s.off, name] }
      take(next)
      try { await api.put('/api/me/festive', { where, key, on }) } catch (e) { take(s); toast.error('Could not save your choice', errorText(e)) }
    }
    /** The look they picked of a design that has several (null: it has one). */
    const styleOf = (where, key) => {
      const all = STYLES[key], mine = s.styles?.[`${where}:${key}`]
      return all ? (all.find((x) => x.key === mine) || all[0]).key : null
    }
    const pick = async (where, key, style) => {
      const name = `${where}:${key}`
      take({ ...s, off: s.off.filter((x) => x !== name), styles: { ...s.styles, [name]: style } })
      try { await api.put('/api/me/festive', { where, key, on: true, style }) } catch (e) { take(s); toast.error('Could not save your choice', errorText(e)) }
    }
    // the guide to a design is shown once; not while looking at a simulated day, which would use it up
    const seen = () => { take({ ...s, guide: false }); api.put('/api/me/festive/seen', { key: s.key }).catch(() => {}) }
    return { key: s.key, off: s.off, guide: !!s.guide && !simulated, seen, systemKey: WHOLE_SYSTEM.includes(s.key) ? s.key : null, isOn, styleOf, pick, flip, reload: () => setAsked((n) => n + 1) }
  }, [s, take, toast, simulated])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** The same faint icon for a design with several looks: it opens a small menu with each of them, and Off. */
function LookMenu({ where, design, className }) {
  const { isOn, flip, styleOf, pick } = useLooks()
  const [at, setAt] = useState(null)   // where the menu opens; null: closed
  const button = useRef(null), menu = useRef(null)
  const Icon = ICONS[design], on = isOn(where, design), now = on ? styleOf(where, design) : 'off'
  const label = `${TITLES[design]} look ${where === 'system' ? 'of the system' : 'of your profile'}`
  const open = () => {
    const b = button.current.getBoundingClientRect(), width = Math.min(296, window.innerWidth - 16)
    setAt({ top: b.bottom + 6, left: Math.max(8, Math.min(window.innerWidth - width - 8, b.right - width)), width, maxHeight: Math.max(200, window.innerHeight - b.bottom - 14) })
  }
  const close = (back) => { setAt(null); if (back) button.current?.focus({ preventScroll: true }) }
  useEffect(() => {
    if (!at) return undefined
    ;(menu.current.querySelector('[aria-checked=true]') || menu.current.querySelector('[role=menuitemradio]')).focus({ preventScroll: true })
    const away = (e) => { if (!menu.current?.contains(e.target) && !button.current?.contains(e.target)) setAt(null) }
    const gone = () => setAt(null)
    document.addEventListener('pointerdown', away, true); window.addEventListener('resize', gone); window.addEventListener('scroll', gone)
    return () => { document.removeEventListener('pointerdown', away, true); window.removeEventListener('resize', gone); window.removeEventListener('scroll', gone) }
  }, [at])
  const onKey = (e) => {
    e.nativeEvent.stopImmediatePropagation()   // not also for the guide or the page behind
    const items = [...menu.current.querySelectorAll('[role=menuitemradio]')], i = items.indexOf(document.activeElement)
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }[e.key]
    if (to !== undefined) { e.preventDefault(); items[(to + items.length) % items.length].focus() }
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(true) }
  }
  const choose = (key) => { if (key === 'off') { if (on) flip(where, design) } else if (key !== now) pick(where, design, key); close(true) }
  const row = 'flex w-full items-center gap-3 rounded-lg p-1.5 text-left hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:bg-white/10'
  return (
    <>
      <button ref={button} type="button" data-look-toggle={where} aria-haspopup="menu" aria-expanded={!!at} aria-label={label} onClick={() => (at ? close() : open())}
        title={`${label}: ${on ? STYLES[design].find((x) => x.key === now).title : 'off'}. Click to choose (just for you)`}
        className={`relative grid h-10 w-6 shrink-0 place-items-center rounded-lg transition-opacity hover:opacity-100 focus-visible:opacity-100 print:hidden ${at ? 'opacity-100' : 'opacity-35'} ${className}`}>
        <Icon size={16} />
        {!on && <span className="absolute h-[1.5px] w-5 -rotate-45 rounded bg-current" />}
      </button>
      {at && createPortal(
        <div ref={menu} role="menu" aria-label={label} onKeyDown={onKey} style={at}
          className="fixed z-[95] overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 text-slate-900 shadow-2xl dark:border-white/10 dark:bg-surface-card dark:text-slate-100 print:hidden">
          <p className="px-1.5 pb-1.5 pt-0.5 text-xs font-semibold text-slate-600 dark:text-slate-300">{where === 'system' ? 'All pages' : 'Your profile'}: pick your {TITLES[design]} look</p>
          {STYLES[design].map((x) => (
            <button key={x.key} type="button" role="menuitemradio" tabIndex={-1} aria-checked={now === x.key} className={row} onClick={() => choose(x.key)}>
              <img src={x.picture} alt="" className="h-11 w-[74px] shrink-0 rounded-md object-cover" />
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{x.title}</span><span className="block text-xs text-slate-600 dark:text-slate-300">{x.text}</span></span>
              {now === x.key && <Check size={16} className="shrink-0" />}
            </button>
          ))}
          <button type="button" role="menuitemradio" tabIndex={-1} aria-checked={now === 'off'} className={row} onClick={() => choose('off')}>
            <span className="grid h-9 w-[74px] shrink-0 place-items-center rounded-md bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300"><Ban size={16} /></span>
            <span className="min-w-0 flex-1 text-sm font-semibold">Off</span>
            {now === 'off' && <Check size={16} className="shrink-0" />}
          </button>
          <p className="px-1.5 pb-0.5 pt-1.5 text-xs text-slate-600 dark:text-slate-300">Only you see your choice.</p>
        </div>, document.body)}
    </>
  )
}

/** A faint little icon that turns a design on or off for this person (or lets them pick, where it has several looks); clear when pointed at. Struck through while off. */
export function LookToggle(props) {
  return STYLES[props.design] ? <LookMenu className="" {...props} /> : <LookSwitch {...props} />
}

function LookSwitch({ where, design, className = '' }) {
  const { isOn, flip } = useLooks()
  const Icon = ICONS[design]
  if (!Icon) return null
  const on = isOn(where, design)
  const label = `${TITLES[design]} look ${where === 'system' ? 'of the system' : 'of your profile'}`
  return (
    <button type="button" role="switch" data-look-toggle={where} aria-checked={on} aria-label={label} onClick={() => flip(where, design)}
      title={`${label}: ${on ? 'on. Click to turn it off' : 'off. Click to turn it on'} (just for you)`}
      className={`relative grid h-10 w-6 shrink-0 place-items-center rounded-lg opacity-35 transition-opacity hover:opacity-100 focus-visible:opacity-100 print:hidden ${className}`}>
      <Icon size={16} />
      {!on && <span className="absolute h-[1.5px] w-5 -rotate-45 rounded bg-current" />}
    </button>
  )
}
