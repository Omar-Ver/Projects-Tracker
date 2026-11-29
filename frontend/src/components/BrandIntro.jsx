import { useEffect, useRef, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'

/**
 * Cinematic brand introduction (~7 s), shown once per browser session before the sign-in screen.
 *   Scene 1  0.0–1.5 s  awakening: midnight navy, faint cyan ambient light, points of light, a thin beam crosses
 *   Scene 2  1.5–3.0 s  energy formation: circuit-like light trails converge on the centre
 *   Scene 3  3.0–5.0 s  reveal: the company logo (Settings → Company) emerges, a light sweep crosses it,
 *                       "ADVANSYS ESC" and the tagline resolve
 *   Scene 4  5.0–7.0 s  the logo holds, the light recedes, and the intro dissolves into the sign-in screen
 * The canvas draws scenes 1–2; the logo and type are DOM + CSS animations (GPU-friendly, no dependencies).
 * Skippable (button, click, Esc / Enter / Space). Optional sound: off by default, only after the user turns it on.
 */
export const INTRO_TOTAL_MS = 6900    // when onDone fires (sign-in screen is fully revealed)
const LEAVE_AT_MS = 6100              // when the dissolve into the sign-in screen starts

export default function BrandIntro({ name = 'Advansys ESC', logo, onLeave, onDone }) {
  const canvas = useRef(null)
  const [leaving, setLeaving] = useState(false)
  const [sound, setSound] = useState(false)
  const audio = useRef(null)
  const started = useRef(performance.now())
  const left = useRef(false)

  const leave = (fast = false) => {
    if (left.current) return
    left.current = true
    setLeaving(true)
    onLeave?.()
    setTimeout(() => onDone?.(), fast ? 450 : INTRO_TOTAL_MS - LEAVE_AT_MS)
  }

  // ---- canvas: ambient light, points of light, the beam, converging trails
  useEffect(() => {
    const c = canvas.current
    const ctx = c.getContext('2d')
    let w = 0, h = 0, raf = 0
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const resize = () => {
      w = c.clientWidth; h = c.clientHeight
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const rnd = (a, b) => a + Math.random() * (b - a)
    const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2) // easeInOutCubic
    const ramp = (t, a, b) => ease((t - a) / (b - a))

    const points = Array.from({ length: 70 }, () => ({
      x: Math.random(), y: Math.random(), r: rnd(0.5, 1.5), vy: rnd(-0.006, -0.0015), born: rnd(0.1, 1.4), tw: rnd(0, 6.28),
      tint: Math.random() < 0.25 ? '14,165,233' : '0,180,216',
    }))
    // circuit-like trails: start beyond the edge, run straight, turn 45°, end on a ring around the centre.
    // Built in pixels each frame so they meet the ring on any screen shape.
    const trails = Array.from({ length: 16 }, (_, i) => ({
      ang: (i / 16) * Math.PI * 2 + rnd(-0.12, 0.12), delay: rnd(0, 0.45), blue: i % 3 === 0, width: i % 4 === 0 ? 1.6 : 1,
    }))
    const ringR = () => Math.min(w, h) * 0.2
    const trailPts = (tr) => {
      const R = ringR(), far = Math.hypot(w, h) * 0.6
      const end = { x: w / 2 + Math.cos(tr.ang) * R, y: h / 2 + Math.sin(tr.ang) * R }
      const start = { x: w / 2 + Math.cos(tr.ang) * far, y: h / 2 + Math.sin(tr.ang) * far }
      const dx = end.x - start.x, dy = end.y - start.y
      const diag = Math.min(Math.abs(dx), Math.abs(dy))
      const elbow = Math.abs(dx) > Math.abs(dy) ? { x: end.x - Math.sign(dx) * diag, y: start.y } : { x: start.x, y: end.y - Math.sign(dy) * diag }
      return [start, elbow, end]
    }
    const along = (pts, f) => {   // point at fraction f along a polyline
      const segs = [], total = []
      let sum = 0
      for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y); segs.push(l); sum += l; total.push(sum) }
      let d = f * sum
      for (let i = 0; i < segs.length; i++) {
        if (d <= segs[i] || i === segs.length - 1) { const u = Math.min(1, d / segs[i]); return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * u, y: pts[i].y + (pts[i + 1].y - pts[i].y) * u, i } }
        d -= segs[i]
      }
      return pts[pts.length - 1]
    }

    const start = performance.now()
    started.current = start
    const frame = (now) => {
      const t = (now - start) / 1000
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = '#060b14'
      ctx.fillRect(0, 0, w, h)
      const recede = 1 - ramp(t, 5.0, 6.6)    // scene 4: light recedes

      // ambient glow, brightening as the logo arrives
      const glowA = (0.07 * ramp(t, 0, 1.5) + 0.09 * ramp(t, 2.6, 3.6)) * recede
      const g = ctx.createRadialGradient(w / 2, h * 0.47, 0, w / 2, h * 0.47, Math.max(w, h) * 0.55)
      g.addColorStop(0, `rgba(0,180,216,${glowA})`)
      g.addColorStop(0.5, `rgba(14,165,233,${glowA * 0.3})`)
      g.addColorStop(1, 'rgba(6,11,20,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)

      ctx.globalCompositeOperation = 'lighter'
      // points of light: fade in one by one, drift upward, breathe gently (no flashing)
      for (const p of points) {
        p.y += p.vy / 60
        if (p.y < -0.02) p.y = 1.02
        const a = ramp(t, p.born, p.born + 0.8) * (0.35 + 0.25 * Math.sin(t * 1.2 + p.tw)) * (0.45 + 0.55 * recede)
        ctx.fillStyle = `rgba(${p.tint},${a})`
        ctx.beginPath(); ctx.arc(p.x * w, p.y * h, p.r, 0, Math.PI * 2); ctx.fill()
      }

      // scene 1: a thin electric-cyan beam travels slowly across
      const beam = ramp(t, 0.35, 1.9)
      const beamA = Math.sin(Math.min(1, Math.max(0, (t - 0.35) / 1.75)) * Math.PI)
      if (beamA > 0.01) {
        const y = h * 0.5 + (beam - 0.5) * h * 0.06
        const x = -0.15 * w + beam * 1.3 * w
        const lg = ctx.createLinearGradient(x - w * 0.35, 0, x, 0)
        lg.addColorStop(0, 'rgba(0,180,216,0)')
        lg.addColorStop(1, `rgba(103,232,249,${0.75 * beamA})`)
        ctx.strokeStyle = lg; ctx.lineWidth = 1.2
        ctx.shadowBlur = 12; ctx.shadowColor = 'rgba(0,180,216,0.9)'
        ctx.beginPath(); ctx.moveTo(x - w * 0.35, y + h * 0.012); ctx.lineTo(x, y); ctx.stroke()
        ctx.fillStyle = `rgba(207,250,254,${beamA})`
        ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill()
        ctx.shadowBlur = 0
      }

      // scene 2: trails converge on the centre (drawn path + travelling head with a node)
      const trailsA = ramp(t, 1.4, 1.8) * (1 - ramp(t, 3.3, 4.6) * 0.82) * recede
      if (trailsA > 0.01) {
        for (const tr of trails) {
          const f = ramp(t, 1.5 + tr.delay, 2.85 + tr.delay * 0.4)
          if (f <= 0) continue
          const pts = trailPts(tr)
          const head = along(pts, f)
          const col = tr.blue ? '14,165,233' : '0,180,216'
          ctx.lineWidth = tr.width
          ctx.strokeStyle = `rgba(${col},${0.5 * trailsA})`
          ctx.shadowBlur = 8; ctx.shadowColor = `rgba(${col},0.8)`
          ctx.beginPath()
          ctx.moveTo(pts[0].x, pts[0].y)
          for (let i = 1; i <= head.i; i++) ctx.lineTo(pts[i].x, pts[i].y)
          ctx.lineTo(head.x, head.y)
          ctx.stroke()
          // node at the head (like the logo's circuit ends)
          ctx.fillStyle = `rgba(207,250,254,${0.9 * trailsA})`
          ctx.beginPath(); ctx.arc(head.x, head.y, f >= 1 ? 2.2 : 1.6, 0, Math.PI * 2); ctx.fill()
          ctx.shadowBlur = 0
        }
        // the formation completes: a faint ring settles where the trails meet
        const ring = ramp(t, 2.7, 3.3)
        if (ring > 0) {
          ctx.strokeStyle = `rgba(103,232,249,${0.35 * ring * trailsA})`
          ctx.lineWidth = 1
          ctx.beginPath(); ctx.arc(w / 2, h / 2, ringR() * (0.94 + 0.06 * ring), 0, Math.PI * 2)
          ctx.stroke()
        }
      }

      if (t < INTRO_TOTAL_MS / 1000 + 0.2) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    const timer = setTimeout(() => leave(), LEAVE_AT_MS)
    return () => { cancelAnimationFrame(raf); clearTimeout(timer); window.removeEventListener('resize', resize) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // skip with the keyboard
  useEffect(() => {
    const onKey = (e) => { if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); leave(true) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => () => audio.current?.close?.(), [])

  // optional sound: a soft low swell with a quiet shimmer at the reveal (synthesised, no files)
  const toggleSound = (e) => {
    e.stopPropagation()
    if (sound) { audio.current?.close?.(); audio.current = null; setSound(false); return }
    try {
      const ac = new (window.AudioContext || window.webkitAudioContext)()
      audio.current = ac
      const elapsed = (performance.now() - started.current) / 1000
      const at = ac.currentTime + Math.max(0.05, 3.0 - elapsed)   // line up with the logo reveal
      const master = ac.createGain(); master.gain.value = 0.18; master.connect(ac.destination)
      const tone = (freq, type, startAt, dur, peak) => {
        const o = ac.createOscillator(); const gn = ac.createGain()
        o.type = type; o.frequency.setValueAtTime(freq, startAt)
        gn.gain.setValueAtTime(0.0001, startAt)
        gn.gain.exponentialRampToValueAtTime(peak, startAt + dur * 0.35)
        gn.gain.exponentialRampToValueAtTime(0.0001, startAt + dur)
        o.connect(gn); gn.connect(master); o.start(startAt); o.stop(startAt + dur + 0.05)
      }
      tone(55, 'sine', at - 0.6, 3.6, 0.5)       // low swell
      tone(110, 'sine', at - 0.3, 3.0, 0.18)
      tone(880, 'triangle', at + 0.4, 2.2, 0.05) // shimmer
      tone(1320, 'sine', at + 0.6, 2.0, 0.03)
      setSound(true)
    } catch { setSound(false) }
  }

  return (
    <div className={`intro-root fixed inset-0 z-[100] cursor-pointer overflow-hidden bg-[#060b14] ${leaving ? 'intro-leave' : ''}`}
      onClick={() => leave(true)} role="presentation">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-hidden="true" />

      {/* scene 3: logo + wordmark */}
      <div className="absolute inset-0 flex flex-col items-center justify-center px-6">
        <div className="intro-logo relative h-[min(34vmin,240px)] w-[min(34vmin,240px)]">
          {logo
            ? <img src={logo} alt="" className="intro-logo-img h-full w-full select-none object-contain" draggable="false" />
            : <div className="intro-logo-img grid h-full w-full place-items-center font-mono text-6xl font-bold text-cyan-200">{name.charAt(0)}</div>}
          <span className="intro-sweep" aria-hidden="true" />
        </div>
        <h1 className="mt-7 flex font-sans text-[clamp(22px,4.4vw,44px)] font-semibold tracking-[0.3em] text-white" aria-label={name}>
          {[...name.toUpperCase()].map((ch, i) => (
            <span key={i} className="intro-letter" style={{ animationDelay: `${3.55 + i * 0.045}s` }} aria-hidden="true">{ch === ' ' ? ' ' : ch}</span>
          ))}
        </h1>
        <div className="intro-rule mt-5 h-px w-44 bg-gradient-to-r from-transparent via-cyan-300/80 to-transparent" />
        <p className="intro-tagline mt-4 text-center text-[clamp(11px,1.5vw,15px)] font-light tracking-[0.08em] text-slate-300">Engineering the Future of Workforce Management</p>
        <p className="intro-motto mt-3 text-center font-mono text-[clamp(9px,1.1vw,11px)] uppercase tracking-[0.42em] text-cyan-300/70">Precision · Intelligence · Engineering</p>
      </div>

      <div className="absolute bottom-6 right-6 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
        <button onClick={toggleSound} aria-pressed={sound} aria-label={sound ? 'Turn sound off' : 'Turn sound on'} title={sound ? 'Sound on' : 'Sound off'}
          className="grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-white/[.04] text-slate-300 backdrop-blur transition hover:border-cyan-300/40 hover:text-cyan-100">
          {sound ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>
        <button onClick={() => leave(true)}
          className="h-9 rounded-full border border-white/15 bg-white/[.04] px-4 font-mono text-[10px] uppercase tracking-[0.25em] text-slate-300 backdrop-blur transition hover:border-cyan-300/40 hover:text-cyan-100">
          Skip intro
        </button>
      </div>
    </div>
  )
}
