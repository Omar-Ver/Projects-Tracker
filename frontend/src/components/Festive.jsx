// The festive (Christmas) look of the profile page, when an administrator has it on: a night scene with warm
// lights and falling snow, fairy lights, glass ornaments and a gentle 3D tilt. Generic art drawn in CSS / SVG.
// People who ask their system for less motion get the still picture: no falling snow, swinging or tilting.
import { useEffect, useRef, useState } from 'react'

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

/** Behind the page: the night sky, warm out-of-focus lights, snow and a snowy ground. */
export function FestiveScene() {
  const reduced = useReducedMotion()
  return (
    <div className="festive-scene pointer-events-none fixed inset-0 z-0" aria-hidden="true">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,#1d2f5c_0%,#0b1530_45%,#050a18_100%)]" />
      {/* warm bokeh */}
      {[['12%', '18%', 220, '#f5b84b'], ['78%', '12%', 260, '#e2574c'], ['62%', '58%', 320, '#f0c060'], ['22%', '72%', 260, '#d94848'], ['88%', '80%', 200, '#ffd27a']].map(([x, y, s, c], i) => (
        <span key={i} className={`festive-bokeh ${reduced ? '' : 'festive-drift'}`}
          style={{ left: x, top: y, width: s, height: s, background: `radial-gradient(circle, ${c}55 0%, ${c}00 70%)`, animationDelay: `${-i * 3}s` }} />
      ))}
      <Snow reduced={reduced} />
      {/* snowy hills along the bottom */}
      <svg className="absolute bottom-0 left-0 h-32 w-full sm:h-40" viewBox="0 0 1440 160" preserveAspectRatio="none">
        <path d="M0 90 C 240 40 420 120 720 80 S 1200 30 1440 85 V160 H0 Z" fill="#dfe8f5" opacity=".14" />
        <path d="M0 120 C 300 80 520 150 860 112 S 1260 90 1440 118 V160 H0 Z" fill="#eef3fb" opacity=".22" />
      </svg>
      {/* cinematic vignette */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,rgba(2,6,18,.65)_100%)]" />
    </div>
  )
}

/** Falling snow on a canvas: near flakes larger, faster and brighter than far ones. Paused while the tab is hidden. */
function Snow({ reduced }) {
  const ref = useRef(null)
  useEffect(() => {
    const c = ref.current
    const g = c.getContext('2d')
    let w = 0, h = 0, raf = 0, flakes = []
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const make = (top) => {
      const z = Math.random()   // 0 far … 1 near
      return { x: Math.random() * w, y: top ? -10 : Math.random() * h, z, r: 0.6 + z * 2.4, vy: 0.25 + z * 1.1, phase: Math.random() * 6.28, sway: 0.2 + z * 0.6 }
    }
    const resize = () => {
      w = c.clientWidth; h = c.clientHeight
      c.width = w * dpr; c.height = h * dpr
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      const n = Math.round(Math.min(160, (w * h) / 9000))
      flakes = Array.from({ length: reduced ? Math.round(n / 2) : n }, () => make(false))
    }
    const draw = () => {
      g.clearRect(0, 0, w, h)
      for (const f of flakes) {
        g.globalAlpha = 0.35 + f.z * 0.6
        g.beginPath()
        g.arc(f.x, f.y, f.r, 0, 6.283)
        g.fillStyle = '#ffffff'
        g.fill()
      }
    }
    const step = (t) => {
      for (const f of flakes) {
        f.y += f.vy
        f.x += Math.sin(t / 1400 + f.phase) * f.sway * 0.4
        if (f.y > h + 8) Object.assign(f, make(true))
      }
      draw()
      raf = requestAnimationFrame(step)
    }
    resize()
    if (reduced) draw(); else raf = requestAnimationFrame(step)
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

/** A string of fairy lights in warm colours, twinkling one after another. */
export function Garland({ count = 18, className = '' }) {
  const colors = ['#ffd36b', '#ff7a6b', '#8fe3b0', '#7fc8ff', '#ffb3d1']
  return (
    <div className={`pointer-events-none relative h-8 ${className}`} aria-hidden="true">
      <svg className="absolute inset-x-0 top-0 h-6 w-full" viewBox="0 0 100 10" preserveAspectRatio="none">
        <path d="M0 1 Q 12.5 8 25 2 T 50 2 T 75 2 T 100 1" fill="none" stroke="#2b3a2c" strokeWidth=".5" />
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
 * Tilts its content in 3D towards the pointer, with a soft sheen of light where the pointer is.
 * Children may use translate-z classes (festive-depth-*) to float in front.
 */
export function Tilt({ children, className = '', max = 6, disabled }) {
  const ref = useRef(null)
  const reduced = useReducedMotion()
  const off = disabled || reduced
  const [t, setT] = useState({ rx: 0, ry: 0, gx: 50, gy: 30, on: false })
  const move = (e) => {
    if (off || e.pointerType === 'touch') return
    const b = ref.current.getBoundingClientRect()
    const px = (e.clientX - b.left) / b.width, py = (e.clientY - b.top) / b.height
    setT({ rx: (0.5 - py) * max, ry: (px - 0.5) * max, gx: px * 100, gy: py * 100, on: true })
  }
  return (
    <div className={`[perspective:1400px] ${className}`} onPointerMove={move} onPointerLeave={() => setT((s) => ({ ...s, rx: 0, ry: 0, on: false }))}>
      <div ref={ref} className="relative transition-transform duration-300 ease-out [transform-style:preserve-3d]"
        style={{ transform: `rotateX(${t.rx}deg) rotateY(${t.ry}deg)` }}>
        {children}
        {!off && (
          <div className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300"
            style={{ opacity: t.on ? 1 : 0, background: `radial-gradient(circle at ${t.gx}% ${t.gy}%, rgba(255,240,210,.16), transparent 45%)` }} />
        )}
      </div>
    </div>
  )
}
