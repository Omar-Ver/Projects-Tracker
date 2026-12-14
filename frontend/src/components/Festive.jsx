// The Christmas look of the profile page, when an administrator has it on: a deep blue winter night with blue and
// gold out-of-focus lights, shooting stars, snow falling at every depth, a glittering snowfield, 3D ice-crystal
// snowflakes and a Christmas tree in 3D that lights up when the page opens, with lit reindeer beside it; the page's
// containers become frozen crystal plates with snow and icicles on top. Generic art drawn in CSS / SVG / canvas.
// The background stays still under the pointer. People who ask for less motion get the still picture.
//
// Kept light on purpose: nothing is blurred per frame (blur and glow are baked into the pictures), the snow is
// copied from small pre-drawn sprites, and everything else that moves only changes transform or opacity.
import { useEffect, useRef, useState } from 'react'
import { CRYSTALS, CRYSTALS_SOFT } from './festives/crystal'
import { ChristmasTree } from './festives/ChristmasTree'

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const m = matchMedia('(prefers-reduced-motion: reduce)')
    const on = () => setReduced(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return reduced
}

// blue, violet and gold out-of-focus lights: [left, top, size, colour]
const BOKEH = [
  ['6%', '14%', 80, '#3f8cff'], ['15%', '38%', 34, '#ffb347'], ['24%', '9%', 52, '#6fb6ff'], ['31%', '52%', 26, '#ffd27a'],
  ['42%', '22%', 100, '#2f6dff'], ['50%', '44%', 30, '#c3a6ff'], ['58%', '12%', 42, '#ffcf7a'], ['66%', '34%', 70, '#4aa3ff'],
  ['73%', '8%', 28, '#ffb347'], ['80%', '46%', 50, '#7fb2ff'], ['88%', '20%', 90, '#2f7bff'], ['94%', '40%', 32, '#ffd98a'],
  ['10%', '62%', 60, '#5c9bff'], ['37%', '66%', 22, '#ffe2a8'], ['62%', '60%', 48, '#8ec5ff'], ['84%', '64%', 24, '#ffbf66'],
]

/**
 * Behind the page: a deep blue winter night with blue and gold out-of-focus lights, shooting stars, snow falling at
 * every depth (near flakes large and soft, far ones tiny and sharp, crystals and ice shards tumbling), a glittering
 * snowfield, big ice-crystal snowflakes in 3D, and the Christmas tree on the right (wide screens).
 */
export function FestiveScene() {
  const reduced = useReducedMotion()
  return (
    <div className="festive-scene pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_75%,#0f4c9c_0%,#0a2a63_30%,#061736_60%,#02060f_100%)]" />
      {!reduced && [0, 1, 2].map((i) => <span key={i} className="festive-shooting" style={{ top: `${6 + i * 11}%`, left: `${55 + i * 15}%`, animationDelay: `${i * 4.3 + 1}s`, animationDuration: `${9 + i * 3}s` }} />)}
      {BOKEH.map(([x, y, s, c], i) => (
        <span key={i} className={`festive-bokeh ${reduced ? '' : 'festive-drift'}`}
          style={{ left: x, top: y, width: s, height: s, animationDelay: `${-i * 2.3}s`,
            background: `radial-gradient(circle at 45% 45%, ${c}dd 0%, ${c}99 35%, ${c}33 60%, ${c}00 70%)` }} />
      ))}
      <Snowfield />
      {/* a crystal resting on the snow, and big ones falling at every depth */}
      <CrystalFlake kind="fern" className="bottom-[7%] left-[3%] w-40 sm:w-56" />
      <FallingCrystals reduced={reduced} />
      <ChristmasTree reduced={reduced} />
      <Snow reduced={reduced} />
      {/* cinematic vignette */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_50%,rgba(1,4,14,.7)_100%)]" />
    </div>
  )
}

/** The ground: drifts of frosty snow glowing blue, brightest where the light falls. */
function Snowfield() {
  return (
    <svg className="absolute bottom-0 left-0 h-[34%] w-full" viewBox="0 0 1440 300" preserveAspectRatio="none">
      <defs>
        <linearGradient id="festive-snow-far" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7fb8ff" stopOpacity=".55" /><stop offset="1" stopColor="#0b2a5e" stopOpacity=".9" /></linearGradient>
        <linearGradient id="festive-snow-near" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e6f3ff" /><stop offset=".35" stopColor="#8fc2ff" /><stop offset="1" stopColor="#0d2e66" /></linearGradient>
        <radialGradient id="festive-snow-light" cx="50%" cy="10%" r="60%"><stop offset="0" stopColor="#ffffff" stopOpacity=".55" /><stop offset="1" stopColor="#ffffff" stopOpacity="0" /></radialGradient>
      </defs>
      <path d="M0 120 C 180 70 360 130 560 96 S 940 60 1140 100 S 1360 80 1440 92 V300 H0 Z" fill="url(#festive-snow-far)" opacity=".8" />
      <path d="M0 170 C 220 120 420 190 700 150 S 1100 120 1300 160 S 1420 150 1440 152 V300 H0 Z" fill="url(#festive-snow-near)" opacity=".9" />
      <ellipse cx="720" cy="170" rx="600" ry="60" fill="url(#festive-snow-light)" />
    </svg>
  )
}

/**
 * A big ice-crystal snowflake in 3D (crystals from festives/crystal.js): two copies a little apart in depth for the
 * thickness of the ice, turning slowly so the light runs across its facets. soft: out of focus (near and far flakes).
 */
export function CrystalFlake({ className = '', style, kind = 'fern', delay = 0, soft = false }) {
  const src = (soft ? CRYSTALS_SOFT : CRYSTALS)[kind]
  return (
    <div className={`festive-flake absolute aspect-square ${className}`} style={style}>
      <div className="festive-flake-glow" />
      <div className="festive-flake-spin" style={{ animationDelay: `${delay}s` }}>
        <img src={src} alt="" decoding="async" className="festive-flake-layer" style={{ opacity: 0.45, transform: 'translateZ(-6px)' }} />
        <img src={src} alt="" decoding="async" className="festive-flake-layer" style={{ transform: 'translateZ(6px)' }} />
      </div>
    </div>
  )
}

// big crystals drifting down at different depths: [left %, size px, soft, seconds to fall, start (0-1), kind, where it rests (vh) when still]
const FALLING = [
  [2, 250, true, 70, 0.1, 'fern', 45], [74, 230, true, 82, 0.55, 'plate', 72], [17, 140, false, 55, 0.35, 'fern', 88],
  [60, 120, false, 50, 0.8, 'stellar', 28], [44, 70, true, 45, 0.6, 'plate', 58], [9, 80, true, 48, 0.7, 'stellar', 16],
  [32, 200, true, 76, 0.9, 'stellar', 12],
]

/** The big crystals: falling slowly from above the screen to below it, each at its depth. */
function FallingCrystals({ reduced }) {
  return FALLING.map(([x, s, soft, secs, start, kind, rest], i) => (
    <div key={i} className={`festive-fall ${reduced ? 'festive-still' : ''}`}
      style={{ left: `${x}%`, '--rest': `${rest}vh`, '--sway': `${i % 2 ? 40 : -40}px`, animationDuration: `${secs}s`, animationDelay: `${-start * secs}s` }}>
      <CrystalFlake kind={kind} soft={soft} delay={-i * 1.7} style={{ width: `min(${s}px, ${(s / 9).toFixed(1)}vw)`, opacity: soft ? 0.65 : 0.95 }} />
    </div>
  ))
}

/** A small round sprite: a soft out-of-focus flake, or a sharp dot. */
function dotSprite(soft) {
  const c = document.createElement('canvas'); c.width = c.height = 32
  const g = c.getContext('2d')
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16)
  if (soft) { grad.addColorStop(0, 'rgba(255,255,255,.8)'); grad.addColorStop(0.45, 'rgba(220,238,255,.4)'); grad.addColorStop(1, 'rgba(220,238,255,0)') }
  else { grad.addColorStop(0, '#fff'); grad.addColorStop(0.55, 'rgba(255,255,255,.95)'); grad.addColorStop(0.75, 'rgba(255,255,255,0)') }
  g.fillStyle = grad; g.fillRect(0, 0, 32, 32)
  return c
}

/**
 * Falling snow on a canvas, at every depth: far flakes tiny and sharp, near ones big, soft and fast, with ice
 * crystals and shards tumbling. Everything is copied from small pre-drawn sprites. Paused while the tab is hidden.
 */
function Snow({ reduced }) {
  const ref = useRef(null)
  useEffect(() => {
    const c = ref.current
    const g = c.getContext('2d')
    let w = 0, h = 0, raf = 0, flakes = [], glitter = []
    const dpr = Math.min(1.5, window.devicePixelRatio || 1)
    const soft = dotSprite(true), sharp = dotSprite(false)
    const make = (top) => {
      const z = Math.random() ** 1.6   // most flakes far away, a few close
      const crystal = z > 0.45 && z < 0.85 && Math.random() < 0.3
      const shard = !crystal && z > 0.3 && Math.random() < 0.1
      return { x: Math.random() * w, y: top ? -40 : Math.random() * h, z, crystal, shard, kind: Math.floor(Math.random() * 3),
        r: crystal ? 8 + z * 16 : shard ? 2 + z * 4 : 0.6 + z * z * 7,
        pts: Array.from({ length: 4 }, (_, i) => [Math.cos(i * 1.57 + Math.random() * 0.6) * (0.5 + Math.random() * 0.5), Math.sin(i * 1.57 + Math.random() * 0.6) * (0.5 + Math.random() * 0.5)]),
        vy: 0.2 + z * 1.6, phase: Math.random() * 6.28, sway: 0.2 + z * 0.8, spin: (Math.random() - 0.5) * 0.02, a: Math.random() * 6.28 }
    }
    const resize = () => {
      w = c.clientWidth; h = c.clientHeight
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr)
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      const n = Math.round(Math.min(180, (w * h) / 8000))
      flakes = Array.from({ length: reduced ? Math.round(n / 2) : n }, () => make(false))
      // glitter on the snowfield
      glitter = Array.from({ length: Math.round(w / 10) }, () => ({ x: Math.random() * w, y: h * (0.72 + Math.random() * 0.28), r: 0.6 + Math.random() * 1.4, phase: Math.random() * 6.28, speed: 1 + Math.random() * 3 }))
    }
    // the crystal pictures, drawn once onto small canvases so each frame only copies them
    const sprites = []
    Object.values(CRYSTALS).forEach((src, i) => {
      const img = new Image()
      img.onload = () => {
        const sc = document.createElement('canvas'); sc.width = sc.height = 64
        sc.getContext('2d').drawImage(img, 0, 0, 64, 64)
        sprites[i] = sc
        if (reduced) draw(0)
      }
      img.src = src
    })
    const draw = (t) => {
      g.clearRect(0, 0, w, h)
      for (const s of glitter) {
        g.globalAlpha = reduced ? 0.6 : 0.1 + 0.9 * Math.max(0, Math.sin(t / 1000 * s.speed + s.phase)) ** 4
        g.drawImage(sharp, s.x - s.r, s.y - s.r, s.r * 2, s.r * 2)
      }
      for (const f of flakes) {
        if (f.crystal) {
          const sp = sprites[f.kind]
          if (!sp) continue
          g.globalAlpha = 0.9
          g.setTransform(dpr, 0, 0, dpr, f.x * dpr, f.y * dpr)
          g.rotate(f.a)
          g.scale(0.55 + 0.45 * Math.abs(Math.cos(f.a * 1.7)), 1)   // turning in 3D: squashed as it rolls
          g.drawImage(sp, -f.r, -f.r, f.r * 2, f.r * 2)
          g.setTransform(dpr, 0, 0, dpr, 0, 0)
        } else if (f.shard) {
          g.globalAlpha = 0.45 + 0.5 * Math.abs(Math.sin(t / 500 + f.phase))
          g.setTransform(dpr, 0, 0, dpr, f.x * dpr, f.y * dpr)
          g.rotate(f.a)
          g.beginPath(); f.pts.forEach(([px, py], i) => (i ? g.lineTo(px * f.r, py * f.r) : g.moveTo(px * f.r, py * f.r))); g.closePath()
          g.fillStyle = 'rgba(190, 240, 255, .55)'; g.fill()
          g.strokeStyle = 'rgba(255, 255, 255, .9)'; g.lineWidth = 0.7; g.stroke()
          g.setTransform(dpr, 0, 0, dpr, 0, 0)
        } else if (f.z > 0.7) {   // near: big and out of focus
          g.globalAlpha = 1
          g.drawImage(soft, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2)
        } else {
          g.globalAlpha = 0.35 + f.z * 0.65
          const r = Math.max(1, f.r * 1.4)
          g.drawImage(sharp, f.x - r, f.y - r, r * 2, r * 2)
        }
      }
      g.globalAlpha = 1
    }
    const step = (t) => {
      for (const f of flakes) {
        f.y += f.vy
        f.x += Math.sin(t / 1400 + f.phase) * f.sway * 0.4
        f.a += f.spin
        if (f.y > h + 40) Object.assign(f, make(true))
      }
      draw(t)
      raf = requestAnimationFrame(step)
    }
    resize()
    if (reduced) draw(0); else raf = requestAnimationFrame(step)
    const onVis = () => {
      cancelAnimationFrame(raf)
      if (!document.hidden && !reduced) raf = requestAnimationFrame(step)
    }
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVis)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); document.removeEventListener('visibilitychange', onVis) }
  }, [reduced])
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />
}

/**
 * Turns a container into a frozen crystal plate: frost growing in from its corners (under the content) and fresh
 * snow along its top edge with icicles hanging from it.
 */
export function FrozenPlate() {
  const icicles = [[6, 12], [11, 7], [19, 15], [27, 9], [38, 13], [46, 6], [57, 16], [66, 8], [74, 12], [83, 10], [91, 14], [96, 7]]
  return (
    <>
      <svg className="pointer-events-none absolute left-0 top-0 -z-10 h-40 w-40 opacity-50" viewBox="0 0 160 160" aria-hidden="true"><Frost /></svg>
      <svg className="pointer-events-none absolute bottom-0 right-0 -z-10 h-40 w-40 rotate-180 opacity-40" viewBox="0 0 160 160" aria-hidden="true"><Frost /></svg>
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-6" aria-hidden="true">
        <svg className="absolute inset-x-0 top-0 h-3.5 w-full drop-shadow-[0_2px_3px_rgba(120,170,255,.45)]" viewBox="0 0 400 14" preserveAspectRatio="none">
          <defs><linearGradient id="festive-cap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#cfe5ff" /></linearGradient></defs>
          <path d="M0 0 H400 V7 C 385 11 372 6 356 9 S 330 13 312 8 S 282 5 264 10 S 236 12 218 7 S 190 4 172 9 S 146 13 126 8 S 98 5 80 10 S 52 12 36 7 S 12 6 0 9 Z" fill="url(#festive-cap)" />
        </svg>
        {icicles.map(([x, l], i) => (
          <span key={i} className="festive-icicle absolute top-2" style={{ left: `${x}%`, height: l, animationDelay: `${-i * 0.7}s` }} />
        ))}
      </div>
    </>
  )
}

/** Frost crystals growing from a corner, like a frozen window pane. */
function Frost() {
  const branch = (x, y, len, a, depth, key) => {
    const r = (a * Math.PI) / 180
    const x2 = x + Math.cos(r) * len, y2 = y + Math.sin(r) * len
    const out = [<path key={key} d={`M${x} ${y} L${x2} ${y2}`} />]
    if (depth > 0) {
      for (const f of [0.35, 0.65]) {
        const bx = x + (x2 - x) * f, by = y + (y2 - y) * f
        out.push(...branch(bx, by, len * 0.42, a - 45, depth - 1, `${key}l${f}`), ...branch(bx, by, len * 0.42, a + 45, depth - 1, `${key}r${f}`))
      }
    }
    return out
  }
  return (
    <g stroke="#dff0ff" strokeWidth="1" strokeLinecap="round" fill="none">
      {branch(0, 0, 120, 45, 2, 'a')}{branch(0, 0, 80, 15, 1, 'b')}{branch(0, 0, 80, 75, 1, 'c')}
    </g>
  )
}

/** A string of fairy lights in warm colours, twinkling one after another. */
export function Garland({ count = 18, className = '' }) {
  const colors = ['#ffd36b', '#9fd4ff', '#ffffff', '#ffb347', '#7fb2ff']
  return (
    <div className={`pointer-events-none relative h-8 ${className}`} aria-hidden="true">
      <svg className="absolute inset-x-0 top-0 h-6 w-full" viewBox="0 0 100 10" preserveAspectRatio="none">
        <path d="M0 1 Q 12.5 8 25 2 T 50 2 T 75 2 T 100 1" fill="none" stroke="#c9dcf5" strokeWidth=".35" opacity=".7" />
      </svg>
      {Array.from({ length: count }, (_, i) => {
        const x = (i + 0.5) / count
        // follow the wire's waves
        const y = 4 + Math.abs(Math.sin(x * Math.PI * 4)) * 12
        const c = colors[i % colors.length]
        return (
          <span key={i} className="festive-bulb absolute h-2.5 w-2 -translate-x-1/2 rounded-b-full rounded-t-sm"
            style={{ left: `${x * 100}%`, top: y, background: c, color: c, animationDelay: `${(i % 6) * 0.35}s` }} />
        )
      })}
    </div>
  )
}

/** A glass bauble on a thread: a sphere with a highlight, swinging gently. */
export function Ornament({ color = '#d33a3a', size = 34, thread = 28, delay = 0, className = '', style }) {
  return (
    <div className={`festive-swing pointer-events-none absolute ${className}`} style={{ animationDelay: `${delay}s`, ...style }} aria-hidden="true">
      <div className="mx-auto w-px bg-amber-200/60" style={{ height: thread }} />
      <div className="mx-auto h-2 w-3 rounded-sm bg-gradient-to-b from-amber-200 to-amber-500" />
      <div className="rounded-full shadow-[0_8px_20px_rgba(0,0,0,.45)]" style={{
        width: size, height: size,
        background: `radial-gradient(circle at 32% 28%, #ffffffcc 0 8%, ${color} 26%, ${color}cc 55%, #0a0a14 110%)`,
      }} />
    </div>
  )
}

/** A sprig of holly for a corner. */
export function Holly({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 64 40" aria-hidden="true">
      <path d="M30 22 C 20 8, 8 14, 2 6 C 8 18, 4 22, 10 28 C 16 24, 24 30, 30 22 Z" fill="#1f7a4a" stroke="#0f4d2d" strokeWidth="1" />
      <path d="M34 22 C 44 8, 56 14, 62 6 C 56 18, 60 22, 54 28 C 48 24, 40 30, 34 22 Z" fill="#23905a" stroke="#0f4d2d" strokeWidth="1" />
      <circle cx="28" cy="25" r="4.5" fill="#d42f3a" /><circle cx="36" cy="25" r="4.5" fill="#e23a44" /><circle cx="32" cy="31" r="4.5" fill="#c4242f" />
      <circle cx="27" cy="23.5" r="1.3" fill="#fff" opacity=".7" /><circle cx="35" cy="23.5" r="1.3" fill="#fff" opacity=".7" />
    </svg>
  )
}

/**
 * Tilts its content in 3D towards the pointer while it is over it, with a soft sheen of light where the pointer is.
 * Children may use translate-z classes (festive-depth-*) to float in front. Styles are written straight to the
 * element (once a frame), so moving the pointer never re-renders the page.
 */
export function Tilt({ children, className = '', max = 6, disabled }) {
  const ref = useRef(null)
  const sheen = useRef(null)
  const raf = useRef(0)
  const reduced = useReducedMotion()
  const off = disabled || reduced
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  useEffect(() => { if (off && ref.current) ref.current.style.transform = '' }, [off])
  const move = (e) => {
    if (off || e.pointerType === 'touch') return
    const { clientX, clientY } = e
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(() => {
      const el = ref.current
      if (!el) return
      const b = el.getBoundingClientRect()
      const px = (clientX - b.left) / b.width, py = (clientY - b.top) / b.height
      el.style.transform = `rotateX(${((0.5 - py) * max).toFixed(2)}deg) rotateY(${((px - 0.5) * max).toFixed(2)}deg)`
      if (sheen.current) {
        sheen.current.style.opacity = '1'
        sheen.current.style.background = `radial-gradient(circle at ${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%, rgba(255,240,210,.16), transparent 45%)`
      }
    })
  }
  const leave = () => {
    cancelAnimationFrame(raf.current)
    if (ref.current) ref.current.style.transform = ''
    if (sheen.current) sheen.current.style.opacity = '0'
  }
  return (
    <div className={`[perspective:1400px] ${className}`} onPointerMove={move} onPointerLeave={leave}>
      <div ref={ref} className="relative transition-transform duration-300 ease-out [transform-style:preserve-3d]">
        {children}
        {!off && <div ref={sheen} className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300" />}
      </div>
    </div>
  )
}
