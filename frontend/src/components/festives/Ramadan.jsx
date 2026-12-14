// The Ramadan look of the profile page: a Ramadan night seen through carved arches (a purple sky turning gold at the
// horizon, a crescent moon, domes and minarets, rugs and candles on the floor) in layers of depth (still under the
// pointer), real 3D lanterns (six glass panels) swinging and turning, and twinkling stars. Generic art in CSS / SVG.
// People who ask their system for less motion get the still picture.
import { useEffect, useRef } from 'react'
import { useReducedMotion } from '../Festive'

/** Behind the page: sky, moon, skyline, the arched wall, floor with rugs and candles, lanterns and stars. */
export function RamadanScene() {
  const reduced = useReducedMotion()
  return (
    <div className="ramadan-scene pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      {/* sky: deep purple overhead, warm gold at the horizon */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#1a0b3a_0%,#3a1863_32%,#7a3a7c_52%,#d9735a_70%,#f6b66a_80%,#3a1a52_100%)]" />
      <div className="ramadan-layer" style={{ '--d': 0.15 }}>
        <Moon />
      </div>
      <div className="ramadan-layer" style={{ '--d': 0.3 }}><FarSkyline /></div>
      <div className="ramadan-layer" style={{ '--d': 0.55 }}><Mosque /></div>
      <div className="ramadan-layer" style={{ '--d': 0.9, inset: '-3%' }}><ArchedHall reduced={reduced} /></div>
      <Sparkles reduced={reduced} />
      <div className="ramadan-layer" style={{ '--d': 1.3 }}>
        <Lantern3D className="left-[4%] top-0" chain={90} size={46} />
        <Lantern3D className="left-[11%] top-0" chain={190} size={34} delay={-2} />
        <Lantern3D className="right-[5%] top-0" chain={130} size={42} delay={-1} />
        <Lantern3D className="right-[12%] top-0" chain={60} size={28} delay={-3} />
      </div>
      <LightString className="absolute inset-x-0 top-0 h-24" count={28} />
      {/* cinematic vignette */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_50%,rgba(14,4,30,.7)_100%)]" />
    </div>
  )
}

function Moon() {
  return (
    <div className="absolute left-[84%] top-[20%] -translate-x-1/2">
      <div className="ramadan-moon-glow absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full" />
      <svg viewBox="0 0 100 100" className="relative h-28 w-28 drop-shadow-[0_0_24px_rgba(255,220,150,.8)] sm:h-36 sm:w-36">
        <defs>
          <mask id="ramadan-crescent"><rect width="100" height="100" fill="#fff" /><circle cx="64" cy="40" r="38" fill="#000" /></mask>
          <radialGradient id="ramadan-moon" cx="35%" cy="40%"><stop offset="0" stopColor="#fff6dc" /><stop offset="1" stopColor="#f5c66d" /></radialGradient>
        </defs>
        <circle cx="48" cy="50" r="40" fill="url(#ramadan-moon)" mask="url(#ramadan-crescent)" />
        <path d="M78 18 l2.2 6.4 6.8.1 -5.4 4.1 2 6.5 -5.6-3.9 -5.6 3.9 2-6.5 -5.4-4.1 6.8-.1z" fill="#ffe7a8" />
      </svg>
    </div>
  )
}

/** Far away and hazy: dunes, minarets and domes. */
function FarSkyline() {
  return (
    <svg className="absolute bottom-[18%] left-0 h-[42%] w-full" viewBox="0 0 1440 400" preserveAspectRatio="xMidYMax slice">
      <g fill="#8a4f8f" opacity=".45">
        <path d="M0 330 C 200 290 380 340 600 312 S 1000 280 1200 318 S 1380 300 1440 310 V400 H0 Z" />
        <rect x="292" y="150" width="18" height="200" /><rect x="284" y="205" width="34" height="7" /><path d="M292 150 L301 110 L310 150 Z" />
        <rect x="1162" y="170" width="16" height="180" /><rect x="1155" y="220" width="30" height="6" /><path d="M1162 170 L1170 135 L1178 170 Z" />
        <path d="M520 330 Q520 262 572 252 Q624 262 624 330 Z" /><path d="M780 330 Q780 280 816 272 Q852 280 852 330 Z" />
      </g>
    </svg>
  )
}

/** The mosque: a great onion dome with a crescent finial, smaller domes, minarets with balconies, lit doorways. */
function Mosque() {
  return (
    <svg className="absolute bottom-[16%] left-0 h-[52%] w-full" viewBox="0 0 1440 500" preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id="ramadan-stone" x1="0" x2="1"><stop offset="0" stopColor="#4a2468" /><stop offset=".6" stopColor="#35184f" /><stop offset="1" stopColor="#241038" /></linearGradient>
        <linearGradient id="ramadan-door" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffd28a" /><stop offset="1" stopColor="#e0884a" /></linearGradient>
      </defs>
      <g fill="url(#ramadan-stone)">
        {/* minarets on the left */}
        {[[380, 60], [470, 120]].map(([x, top]) => (
          <g key={x}>
            <rect x={x - 12} y={top} width="24" height={500 - top} />
            <rect x={x - 20} y={top + 70} width="40" height="9" rx="2" /><rect x={x - 17} y={top + 150} width="34" height="8" rx="2" />
            <path d={`M${x - 12} ${top} L${x} ${top - 46} L${x + 12} ${top} Z`} />
            <line x1={x} y1={top - 46} x2={x} y2={top - 62} stroke="#f2c27a" strokeWidth="2" />
          </g>
        ))}
        {/* the great hall */}
        <rect x="900" y="330" width="320" height="170" />
        <rect x="945" y="290" width="230" height="44" />
        <path d="M955 292 C 955 228 1010 205 1060 150 C 1110 205 1165 228 1165 292 Z" />
        <path d="M900 332 Q 900 300 930 292 Q 960 300 960 332 Z" /><path d="M1160 332 Q 1160 300 1190 292 Q 1220 300 1220 332 Z" />
        {/* two minarets beside it */}
        {[[860, 140], [1262, 160]].map(([x, top]) => (
          <g key={x}>
            <rect x={x - 11} y={top} width="22" height={500 - top} />
            <rect x={x - 18} y={top + 60} width="36" height="8" rx="2" />
            <path d={`M${x - 11} ${top} L${x} ${top - 40} L${x + 11} ${top} Z`} />
          </g>
        ))}
        <rect x="600" y="400" width="300" height="100" /><path d="M640 402 Q640 360 690 350 Q740 360 740 402 Z" />
      </g>
      <line x1="1060" y1="150" x2="1060" y2="118" stroke="#f2c27a" strokeWidth="3" />
      <path d="M1060 96 a12 12 0 1 0 9 20 a9 9 0 1 1 -9 -20z" fill="#f2c27a" />
      {/* lit doorways and windows */}
      <g fill="url(#ramadan-door)" opacity=".9">
        <path d="M1035 500 V440 Q1035 410 1060 400 Q1085 410 1085 440 V500 Z" />
        {[960, 1000, 1120, 1160].map((x) => <path key={x} d={`M${x} 420 V395 Q${x} 382 ${x + 9} 377 Q${x + 18} 382 ${x + 18} 395 V420 Z`} />)}
        {[650, 700, 760, 820].map((x) => <path key={x} d={`M${x} 470 V448 Q${x} 438 ${x + 8} 434 Q${x + 16} 438 ${x + 16} 448 V470 Z`} />)}
      </g>
    </svg>
  )
}

/** The hall we look out from: a carved wall with three pointed arches, a ledge, and a floor with two rugs and candles. */
function ArchedHall({ reduced }) {
  // a pointed (Moorish) arch: sides up to the spring line, then two curves meeting at the top
  const arch = (l, r, top, spring, bottom) => {
    const m = (l + r) / 2, w = r - l
    return `M${l} ${bottom} V${spring} C${l} ${spring - (spring - top) * 0.55} ${m - w * 0.12} ${top + 22} ${m} ${top} C${m + w * 0.12} ${top + 22} ${r} ${spring - (spring - top) * 0.55} ${r} ${spring} V${bottom} Z`
  }
  const windows = [[90, 400, 300, 520], [480, 960, 110, 430], [1040, 1350, 300, 520]]
  const holes = windows.map(([l, r, t, s]) => arch(l, r, t, s, 700)).join(' ')
  return (
    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="ramadan-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1f0c3d" /><stop offset=".75" stopColor="#2c1250" /><stop offset="1" stopColor="#3b1a5e" /></linearGradient>
        <linearGradient id="ramadan-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c9726a" /><stop offset=".4" stopColor="#6e3168" /><stop offset="1" stopColor="#2a0f45" /></linearGradient>
        <pattern id="ramadan-rug" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="16" height="16" fill="#7a2140" /><rect width="8" height="8" fill="#9a3350" /><circle cx="12" cy="12" r="2" fill="#e0a85c" />
        </pattern>
        <pattern id="ramadan-rug2" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="14" height="14" fill="#4b2a72" /><rect width="7" height="7" fill="#6a3a8a" /><circle cx="10" cy="10" r="1.6" fill="#e8b46a" />
        </pattern>
      </defs>
      {/* the wall, with the three windows cut out */}
      <path fillRule="evenodd" fill="url(#ramadan-wall)" opacity=".94" d={`M-200 -200 H1640 V700 H-200 Z ${holes}`} />
      {/* carved trim around each arch */}
      {windows.map(([l, r, t, s], i) => (
        <g key={i} fill="none">
          <path d={arch(l - 14, r + 14, t - 22, s, 700)} stroke="#5d2f80" strokeWidth="10" />
          <path d={arch(l - 4, r + 4, t - 6, s, 700)} stroke="#c98a4b" strokeWidth="2" opacity=".7" />
          <path d={arch(l - 26, r + 26, t - 40, s, 700)} stroke="#43206a" strokeWidth="3" strokeDasharray="2 10" strokeLinecap="round" />
        </g>
      ))}
      {/* the ledge and the floor, drawn in perspective */}
      <rect x="-200" y="690" width="1840" height="24" fill="#4a2370" />
      <rect x="-200" y="690" width="1840" height="3" fill="#d9925a" opacity=".55" />
      <path d="M-200 714 H1640 V1100 H-200 Z" fill="url(#ramadan-floor)" />
      {/* two prayer rugs lying on the floor */}
      <g>
        <path d="M260 760 L660 760 L700 900 L200 900 Z" fill="url(#ramadan-rug)" stroke="#e0a85c" strokeWidth="5" />
        <path d="M285 772 L640 772 L672 888 L232 888 Z" fill="none" stroke="#f2c27a" strokeWidth="1.5" opacity=".8" />
        <path d="M800 770 L1160 770 L1210 900 L770 900 Z" fill="url(#ramadan-rug2)" stroke="#e8b46a" strokeWidth="5" />
        <path d="M822 782 L1140 782 L1182 888 L796 888 Z" fill="none" stroke="#f2c27a" strokeWidth="1.5" opacity=".8" />
      </g>
      {/* candles on the floor, flickering */}
      {[[1230, 790, 70], [1275, 775, 95], [1320, 795, 60], [150, 800, 55]].map(([x, y, h], i) => (
        <g key={i}>
          <ellipse cx={x} cy={y + 4} rx="34" ry="8" fill="#1b0a2e" opacity=".55" />
          <circle cx={x} cy={y - h - 8} r="46" fill="url(#ramadan-candle-glow)" className={reduced ? '' : 'ramadan-flicker'} style={{ animationDelay: `${-i * 0.37}s` }} />
          <rect x={x - 13} y={y - h} width="26" height={h} rx="4" fill="#fbe6c2" />
          <rect x={x - 13} y={y - h} width="8" height={h} rx="3" fill="#ffffff" opacity=".35" />
          <line x1={x} y1={y - h} x2={x} y2={y - h - 6} stroke="#3a2410" strokeWidth="2" />
          <path className={reduced ? '' : 'ramadan-flame'} style={{ animationDelay: `${-i * 0.23}s` }}
            d={`M${x} ${y - h - 30} C${x + 9} ${y - h - 16} ${x + 8} ${y - h - 6} ${x} ${y - h - 4} C${x - 8} ${y - h - 6} ${x - 9} ${y - h - 16} ${x} ${y - h - 30} Z`} fill="#ffd27a" />
        </g>
      ))}
      <defs>
        <radialGradient id="ramadan-candle-glow"><stop offset="0" stopColor="#ffd27a" stopOpacity=".55" /><stop offset="1" stopColor="#ffb347" stopOpacity="0" /></radialGradient>
      </defs>
    </svg>
  )
}

/** Twinkling stars and slow rising golden dust, on a canvas. Paused while the tab is hidden. */
function Sparkles({ reduced }) {
  const ref = useRef(null)
  useEffect(() => {
    const c = ref.current
    const g = c.getContext('2d')
    let w = 0, h = 0, raf = 0, stars = [], motes = []
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const mote = (bottom) => ({ x: Math.random() * w, y: bottom ? h + 10 : Math.random() * h, r: 0.6 + Math.random() * 1.8, vy: 0.15 + Math.random() * 0.35, phase: Math.random() * 6.28 })
    const resize = () => {
      w = c.clientWidth; h = c.clientHeight
      c.width = w * dpr; c.height = h * dpr
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      stars = Array.from({ length: Math.round(Math.min(220, (w * h) / 7000)) }, () => ({ x: Math.random() * w, y: Math.random() * h * 0.7, r: 0.4 + Math.random() * 1.3, phase: Math.random() * 6.28, speed: 0.6 + Math.random() * 1.6 }))
      motes = Array.from({ length: reduced ? 0 : Math.round(Math.min(60, w / 30)) }, () => mote(false))
    }
    const draw = (t) => {
      g.clearRect(0, 0, w, h)
      g.fillStyle = '#fff3d6'
      for (const s of stars) {
        g.globalAlpha = reduced ? 0.7 : 0.35 + 0.65 * Math.abs(Math.sin(t / 1000 * s.speed + s.phase))
        g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.283); g.fill()
      }
      g.fillStyle = '#ffcf6b'
      for (const m of motes) {
        g.globalAlpha = 0.25 + 0.45 * Math.abs(Math.sin(t / 900 + m.phase))
        g.beginPath(); g.arc(m.x, m.y, m.r, 0, 6.283); g.fill()
      }
    }
    const step = (t) => {
      for (const m of motes) {
        m.y -= m.vy
        m.x += Math.sin(t / 1600 + m.phase) * 0.25
        if (m.y < -10) Object.assign(m, mote(true))
      }
      draw(t)
      raf = requestAnimationFrame(step)
    }
    resize()
    if (reduced) draw(0); else raf = requestAnimationFrame(step)
    const onVis = () => { cancelAnimationFrame(raf); if (!document.hidden && !reduced) raf = requestAnimationFrame(step) }
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVis)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); document.removeEventListener('visibilitychange', onVis) }
  }, [reduced])
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />
}

/**
 * A Ramadan lantern (fanous) in real 3D: six arched glass panels around a flame, a domed cap and a base, hanging
 * on a chain, swinging and slowly turning so you see round it.
 */
export function Lantern3D({ size = 36, chain = 40, delay = 0, className = '', style }) {
  return (
    <div className={`ramadan-swing pointer-events-none absolute ${className}`} style={{ animationDelay: `${delay}s`, ...style }} aria-hidden="true">
      <div className="mx-auto w-px bg-gradient-to-b from-amber-200/20 to-amber-200/70" style={{ height: chain }} />
      <div className="ramadan-lantern" style={{ '--s': `${size}px` }}>
        <div className="ramadan-lantern-halo" />
        <div className="ramadan-lantern-ring" />
        <div className="ramadan-lantern-cap" />
        <div className="ramadan-lantern-spin" style={{ animationDelay: `${delay * 2}s` }}>
          <div className="ramadan-lantern-flame" />
          {[0, 60, 120, 180, 240, 300].map((a) => <div key={a} className="ramadan-lantern-face" style={{ '--a': `${a}deg` }} />)}
        </div>
        <div className="ramadan-lantern-base" />
      </div>
    </div>
  )
}

/** A crescent with a small star, for corners. */
export function Crescent({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <defs><linearGradient id="ramadan-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff0c2" /><stop offset="1" stopColor="#e0a347" /></linearGradient></defs>
      <path d="M30 6 a26 26 0 1 0 24 36 a20 20 0 1 1 -24 -36z" fill="url(#ramadan-gold)" stroke="#9a6526" strokeWidth="1" />
      <path d="M46 14 l1.8 5.2 5.5.1 -4.4 3.3 1.6 5.3 -4.5-3.2 -4.5 3.2 1.6-5.3 -4.4-3.3 5.5-.1z" fill="url(#ramadan-gold)" />
    </svg>
  )
}

/** A string of warm lights with little stars and crescents hanging from it, twinkling one after another. */
export function LightString({ count = 22, className = '' }) {
  return (
    <div className={`pointer-events-none relative ${className}`} aria-hidden="true">
      <svg className="absolute inset-x-0 top-0 h-6 w-full" viewBox="0 0 100 10" preserveAspectRatio="none">
        <path d="M0 1 Q 12.5 8 25 2 T 50 2 T 75 2 T 100 1" fill="none" stroke="#c98a4b" strokeWidth=".35" opacity=".8" />
      </svg>
      {Array.from({ length: count }, (_, i) => {
        const x = (i + 0.5) / count
        const y = 4 + Math.abs(Math.sin(x * Math.PI * 4)) * 12
        const kind = i % 4   // bulb, star, bulb, crescent
        return kind % 2 === 0
          ? <span key={i} className="festive-bulb absolute h-2 w-2 -translate-x-1/2 rounded-full" style={{ left: `${x * 100}%`, top: y, background: '#ffd27a', color: '#ffc95e', animationDelay: `${(i % 7) * 0.3}s` }} />
          : (
            <span key={i} className="ramadan-dangle absolute -translate-x-1/2" style={{ left: `${x * 100}%`, top: y, animationDelay: `${-i * 0.4}s` }}>
              <span className="mx-auto block h-3 w-px bg-amber-200/60" />
              {kind === 1
                ? <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 drop-shadow-[0_0_6px_rgba(255,210,120,.9)]"><path d="M10 1l2.6 6 6.4.4-5 4.1 1.6 6.3L10 14.3 4.4 17.8 6 11.5 1 7.4l6.4-.4z" fill="#ffd98a" /></svg>
                : <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 drop-shadow-[0_0_6px_rgba(255,210,120,.9)]"><path d="M9 1.5a8.5 8.5 0 1 0 8 11.5 6.5 6.5 0 1 1 -8 -11.5z" fill="#ffd98a" /></svg>}
            </span>
          )
      })}
    </div>
  )
}
