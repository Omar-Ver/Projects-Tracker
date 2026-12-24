// The Christmas look of the whole system: a snowy night behind the pages. A forest with a cabin, stars, a moon and
// falling snow stay still behind the scrolling page; the menu and top bar turn night blue with a string of lights under
// them, snow lies on the cards, and the Christmas tree stands at the foot of each page. Cards stay as they are, so
// numbers and tables read as always. The profile keeps its own design and the Talent Pool its own sky: there only the
// menu and top bar change. Colours and cards: winterNight.css, switched on by data-look on <html>.
// Nothing of it is printed; people who ask for less motion get it still.
import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../Festive'
import { ChristmasTree } from './ChristmasTree'
import { useSystemLook } from './systemLook'
import outside from './room/outside.webp'
import './winterNight.css'

/** Puts the look on the page while it is shown. `full`: also behind the page, not only on the menu and top bar. */
export default function WinterNight({ full, onShown }) {
  useSystemLook('winter', full, onShown)
  if (!full) return null
  return (
    <div className="wn-sky" aria-hidden="true">
      <i className="wn-stars" /><i className="wn-moon" />
      <i className="wn-forest" style={{ backgroundImage: `url(${outside})` }} />
      <Snow />
    </div>
  )
}

function Snow() {
  const ref = useRef(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    const c = ref.current, g = c.getContext('2d')
    let w = 0, h = 0, flakes = [], raf = 0, tick = 0
    const draw = (t) => {
      g.clearRect(0, 0, w, h); g.fillStyle = '#f3f8ff'
      for (const s of flakes) { g.globalAlpha = s.a; g.beginPath(); g.arc(s.x + Math.sin(t / 1500 + s.p) * 9, s.y, s.r, 0, 6.283); g.fill() }
    }
    const size = () => {
      if (c.offsetWidth === w && c.offsetHeight === h) return
      w = c.width = c.offsetWidth; h = c.height = c.offsetHeight
      flakes = Array.from({ length: Math.round(230 * Math.min(1, w / 1200)) }, () => {
        const near = Math.random() ** 2
        return { x: Math.random() * w, y: Math.random() * h, r: 0.8 + near * 3, v: 0.4 + near * 1.4, p: Math.random() * 6.3, a: 0.35 + near * 0.55 }
      })
      draw(0)
    }
    // 30 pictures a second are enough for snow
    const loop = (t) => {
      raf = requestAnimationFrame(loop)
      if (document.hidden || tick++ % 2) return
      for (const s of flakes) { s.y += s.v; if (s.y > h + 5) { s.y = -5; s.x = Math.random() * w } }
      draw(t)
    }
    const watch = new ResizeObserver(size)
    watch.observe(c)
    if (!reduced) raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); watch.disconnect() }
  }, [reduced])
  return <canvas ref={ref} className="wn-snow" />
}

const WARM = ['#ffd98a', '#ffe9bd', '#ff9d6b']

/** The string of lights under the top bar. Part of the bar's height, so what sticks under the bar stays clear of it. */
export function StringLights() {
  const [n] = useState(() => (window.innerWidth < 700 ? 6 : 16))
  const seg = 100 / n
  const cable = Array.from({ length: n }, (_, i) => `Q${(i + 0.5) * seg} 14 ${(i + 1) * seg} 2`).join('')
  return (
    <div className="wn-lights" aria-hidden="true">
      <svg viewBox="0 0 100 18" preserveAspectRatio="none"><path d={`M0 2${cable}`} vectorEffect="non-scaling-stroke" /></svg>
      {Array.from({ length: n * 3 }, (_, k) => {
        const at = [0.22, 0.5, 0.78][k % 3]
        return <b key={k} style={{ left: `${(Math.floor(k / 3) + at) * seg}%`, top: k % 3 === 1 ? 8 : 6.5, '--c': WARM[(k * 5 + Math.floor(k / 3)) % 3], animationDelay: `${-((k * 7) % 41) / 10}s` }} />
      })}
    </div>
  )
}

/** The tree in the snow, at the foot of the page. Drawn the first time it is scrolled to, when its lights come on. */
export function SnowyFoot() {
  const ref = useRef(null)
  const reduced = useReducedMotion()
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); watch.disconnect() } }, { rootMargin: '-60px' })
    watch.observe(ref.current)
    return () => watch.disconnect()
  }, [])
  return (
    <div ref={ref} className="wn-foot" aria-hidden="true">
      <svg viewBox="0 0 1200 120" preserveAspectRatio="none">
        <path fill="#c4d8ee" d="M0 70C160 30 320 26 520 58S900 96 1200 34V120H0Z" /><path fill="#f4f9ff" d="M0 92C220 60 380 74 600 88S980 70 1200 78V120H0Z" />
      </svg>
      {seen && <ChristmasTree reduced={reduced} />}
    </div>
  )
}
