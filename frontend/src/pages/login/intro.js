/**
 * The opening film of the sign-in page (about 5 s): the night Earth lights up, light traces the company logo, the name
 * appears, then both glide into their place on the sign-in card. Only looks: it knows nothing about signing in.
 *
 *   idle -> playing -> stopping -> completed      (and completed -> playing for a replay)
 *
 * The state is written on the page's root as data-intro, which the styles follow. Everything that moves is a Web Animation
 * kept in one list, so stopping is: clear the timers, cancel the list. Cancelled, the page is exactly the sign-in page.
 */
const MOVE_AT = 3650, TOTAL = 4850, SHORT = 1300   // ms: logo and name set off to the card; the end; the short version
const OUT = 'cubic-bezier(.22,1,.36,1)', IN_OUT = 'cubic-bezier(.65,0,.35,1)'

export const reducedMotion = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false } }

/** parts on the page are found by their data-i name. onSound(on): the sound was turned on or off. */
export function createIntro(root, { onSound } = {}) {
  let state = root.dataset.intro, anims = [], timers = [], returnTo = null, audio = null
  const all = (name) => [...root.querySelectorAll(`[data-i~="${name}"]`)]
  const one = (name) => root.querySelector(`[data-i~="${name}"]`)

  const setState = (s) => { state = s; root.dataset.intro = s; one('login').inert = s === 'playing' || s === 'idle' }
  const move = (el, frames, delay, duration, easing = OUT) => {
    if (!el) return
    anims.push(el.animate(frames, { delay, duration, easing, fill: 'both' }))
  }
  const later = (fn, ms) => timers.push(setTimeout(fn, ms))
  const reset = () => { timers.forEach(clearTimeout); timers = []; anims.forEach((a) => a.cancel()); anims = []; one('login').style.opacity = '' }

  /** from: the button that asked for a replay; it gets the focus back afterwards (otherwise the first field does). */
  function play(from) {
    if (state === 'playing' || state === 'stopping') return
    returnTo = from || null
    window.scrollTo(0, 0)
    setState('playing')
    if (from) one('skip').focus({ preventScroll: true })
    if (reducedMotion()) { short(); return }

    // 1. awakening: the light comes up on the Earth, thin lines draw themselves
    move(one('veil'), { opacity: [1, 0.42] }, 0, 1500, 'ease-out')
    move(one('stars'), { opacity: [0, 1] }, 100, 900, 'ease-out')
    move(one('earth'), { opacity: [0, 1], transform: ['translate3d(-3%,9%,0)', 'none'] }, 150, 3600)
    all('line').forEach((el, i) => move(el, { strokeDasharray: ['0 1', '1 0'] }, 350 + i * 140, 1300, IN_OUT))
    all('node').forEach((el, i) => move(el, { opacity: [0, 1] }, 1500 + i * 120, 400))
    move(one('ghost'), { opacity: [0, 0] }, 0, MOVE_AT)
    move(one('waves'), { opacity: [0, 1] }, 900, 1800, 'ease-out')
    // 2. the logo: light runs round inside its own shape and leaves it behind
    move(one('halo'), [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 0.55, offset: 0.35 }, { opacity: 1, transform: 'scale(1.08)', offset: 0.62 }, { opacity: 0.62, transform: 'scale(1)' }], 350, 2500, 'ease-out')
    move(one('stage'), { '--wipe': ['0deg', '400deg'] }, 700, 1200, IN_OUT)
    move(one('reveal'), { transform: ['scale(.94)', 'none'] }, 700, 1500)
    all('edge').forEach((el) => move(el, [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'scale(.96)', offset: 0.1 }, { opacity: 1, offset: 0.76 }, { opacity: 0, transform: 'none' }], 700, 1500))
    move(one('sweep'), { transform: ['translateX(-160%) skewX(-20deg)', 'translateX(360%) skewX(-20deg)'] }, 2050, 950, IN_OUT)
    // 3. the name and the motto
    all('word').forEach((el, i) => move(el, { opacity: [0, 1], transform: ['translateY(16px)', 'none'] }, 1950 + i * 170, 750))
    all('motto').forEach((el, i) => move(el, { opacity: [0, 1], transform: ['translateY(9px)', 'none'] }, 2450 + i * 85, 600))
    // 4. into the card
    later(land, MOVE_AT)
    later(() => finish('end'), TOTAL)
  }

  /** Reduced motion: logo and name fade in, stay a moment and give way. Nothing travels. */
  function short() {
    ;['stage', 'title', 'tagline'].forEach((n) => move(one(n), { opacity: [0, 1] }, 0, 300, 'linear'))
    all('edge').forEach((el) => move(el, { opacity: [0, 0] }, 0, 1))
    move(one('veil'), { opacity: [0.6, 0.6] }, 0, 1)
    later(() => finish('skip'), SHORT)
  }

  const travel = (el, to) => {
    const a = el.getBoundingClientRect(), b = to.getBoundingClientRect()
    move(el, { transform: ['none', `translate(${b.left + b.width / 2 - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top - a.height / 2}px) scale(${b.width / a.width})`] }, 0, 820, IN_OUT)
  }
  function land() {
    travel(one('stage'), one('card-logo'))
    travel(one('title'), one('card-name'))
    move(one('tagline'), { opacity: [1, 0] }, 0, 260, 'ease-out')
    move(one('halo'), { opacity: [0.62, 0] }, 0, 700)
    move(one('controls'), { opacity: [1, 0] }, 350, 350)
    move(one('veil'), { opacity: [0.42, 0] }, 0, 850, 'ease-out')
    move(one('ghost'), { opacity: [0, 0.17] }, 200, 750)
    // the card's own logo and name wait until the travelling ones have landed on them
    ;['card-logo', 'card-name'].forEach((n) => move(one(n), { opacity: [0, 0] }, 0, TOTAL))
    one('login').style.opacity = 1
    move(one('card'), { opacity: [0, 1], transform: ['translateY(22px)', 'none'] }, 260, 600)
    all('item').forEach((el, i) => move(el, { opacity: [0, 1], transform: ['translateY(10px)', 'none'] }, 560 + i * 28, 400))
  }

  /** how: 'end' (played through), 'skip' (a short fade) or 'stop' (at once). */
  function finish(how) {
    if (state !== 'playing') return
    setState('stopping')
    timers.forEach(clearTimeout)
    timers = []
    const done = () => {
      reset()
      silence()
      setState('completed')
      ;(returnTo || one('first-field'))?.focus({ preventScroll: true })
    }
    if (how !== 'skip') { done(); return }
    const dim = getComputedStyle(one('veil')).opacity
    anims.forEach((a) => a.pause())
    one('login').style.opacity = ''
    ;[one('card'), one('card-logo'), one('card-name'), ...all('item')].forEach((el) => el?.getAnimations().forEach((a) => a.cancel()))
    move(one('intro'), { opacity: [1, 0] }, 0, 260, 'ease-out')
    move(one('veil'), { opacity: [dim, 0] }, 0, 360, 'ease-out')
    move(one('login'), { opacity: [0, 1] }, 0, 360, 'ease-out')
    later(done, 370)
  }

  // optional sound: a soft low swell with a quiet shimmer, made here (no files); off until asked for
  function silence() {
    if (!audio) return
    audio.close?.().catch?.(() => {})
    audio = null
    onSound?.(false)
  }
  function toggleSound() {
    if (audio) { silence(); return }
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)()
      audio = ac
      const at = ac.currentTime + 0.05
      const master = ac.createGain(); master.gain.value = 0.18; master.connect(ac.destination)
      for (const [freq, type, start, length, peak] of [[55, 'sine', 0, 3, 0.5], [110, 'sine', 0.2, 2.6, 0.18], [880, 'triangle', 0.6, 2, 0.05], [1320, 'sine', 0.8, 1.8, 0.03]]) {
        const tone = ac.createOscillator(), gain = ac.createGain()
        tone.type = type; tone.frequency.value = freq
        gain.gain.setValueAtTime(0.0001, at + start)
        gain.gain.exponentialRampToValueAtTime(peak, at + start + length * 0.35)
        gain.gain.exponentialRampToValueAtTime(0.0001, at + start + length)
        tone.connect(gain); gain.connect(master); tone.start(at + start); tone.stop(at + start + length)
      }
      onSound?.(true)
    } catch { audio = null }
  }

  const onKey = (e) => { if (e.key === 'Escape' && state === 'playing') { e.preventDefault(); finish('skip') } }
  window.addEventListener('keydown', onKey)
  setState(state)

  return {
    play, toggleSound,
    begin: () => { if (state === 'idle') play() },
    skip: () => finish('skip'),
    stop: () => finish('stop'),
    destroy: () => { window.removeEventListener('keydown', onKey); reset(); silence() },
  }
}
