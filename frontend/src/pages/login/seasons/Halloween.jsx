// The Halloween sign-in page: the castle road at night, a rendered picture in two lights. During the opening film a witch flies
// over it with bats behind her, and the lamps, candles, pumpkins and castle windows come on as she passes; mist drifts along the
// foot. On the card stand carved pumpkins, a cobweb hangs in its corner, and the logo wears a hat. Decoration only.
import p1 from './halloween/pumpkin-1.webp'
import p2 from './halloween/pumpkin-2.webp'
import p3 from './halloween/pumpkin-3.webp'
import p4 from './halloween/pumpkin-4.webp'
import dark from '../../../components/festives/halloween/road/dark.webp'
import lit from '../../../components/festives/halloween/road/lit.webp'
import { TAU, clamp, runSky, spot } from './skyKit'
import './halloween.css'

const Witch = () => (
  <svg className="hl-witch" viewBox="-66 -64 132 100" width="132" height="100" aria-hidden="true">
    <defs><filter id="hl-rim" x="-20%" y="-20%" width="140%" height="140%"><feMorphology in="SourceAlpha" operator="dilate" radius=".7" result="a" /><feGaussianBlur in="a" stdDeviation=".8" result="b" /><feFlood floodColor="#ffb45e" floodOpacity=".95" /><feComposite in2="b" operator="in" result="c" /><feOffset in="c" dy="-.7" result="d" /><feMerge><feMergeNode in="d" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
    <g filter="url(#hl-rim)" fill="#120a1c">
      <path d="M-30 14.5L50 1.5" stroke="#3a2216" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M-27 11.5C-36 7-48 8-61 11L-54 15-64 17-55 20-63 24-54 25-58 30C-46 28-35 23-26 17Z" fill="#4a2c18" /><path d="M-29 11L-27 17.5M-32 10.5L-30 18.5" stroke="#c98f3e" strokeWidth="1.2" />
      <g className="hl-cloak"><path d="M3-25C-12-25-24-17-46-20-38-14-42-10-55-8-42-4-46 1-52 5-36 5-22 9-8 9L10 6Z" /></g>
      <path d="M-12 10C-13-6-6-22 4-26L10-25C15-17 16-6 14 7L2 12Z" />
      <path d="M-3 4L13 6C17 7 17 10 16 13L14 21C17 21 22 21 23 23.5V25H8L9 14-4 13Z" />
      <path d="M6-22C10-22 12-19 14-16L22-6 32 2.5C32 5 29 6 27 5.5L15-1 4-11Z" />
      <path d="M4-33C-3-31-7-26-15-26-9-22 0-20 7-25Z" fill="#7a3a1c" /><circle cx="9.5" cy="-31" r="5.4" /><path d="M13.5-33.5L19-30 13.5-28.5Z" />
      <path d="M-6-34.5C2-33 14-35 23-39 18-41 15-41 13.5-40.5 11-48 4-55-9-57-3-53-1-48-.5-39-3-38-5-36.5-6-34.5Z" /><path d="M-.3-40C4-39 9-40 13.2-41.5L14-39C9-37-3-36.5-.4-37.5Z" fill="#8b4fd0" />
    </g>
  </svg>
)

// The lit picture opens behind the witch as she flies past.
// The brightest lights of the picture, which then flicker: left, top, size (parts of its width and height)
const GLOWS = [[41.9, 14, 8], [56.3, 34.5, 5], [61.8, 42, 3.6], [98.2, 20, 7], [86.6, 36.2, 4.6], [20.8, 94, 17], [3, 87, 13], [39.9, 82, 7], [49.9, 73.4, 7], [92.8, 88, 11], [94.8, 77.5, 6], [60.6, 26.5, 3.4], [50, 47.5, 3], [30, 46.5, 3], [68.8, 41, 3.4], [92.6, 34, 4.5]]
const Sky = () => (
  <div className="hl-sky" aria-hidden="true">
    <div className="hr-stage">
      <img src={dark} alt="" draggable="false" /><img className="hr-lit" src={lit} alt="" draggable="false" />
      {GLOWS.map(([x, y, s]) => <i key={x} className="hr-glow" style={{ left: `${x}%`, top: `${y}%`, width: `${s}%`, '--t': `${-x / 7}s` }} />)}
      <b className="hr-moon" />
    </div>
    <i className="hr-shade" />
    <canvas className="hl-back-c" /><canvas className="hl-front-c" /><Witch />
  </div>
)

// carved pumpkins from the 3D model, standing on the card: left, width (parts of the card's width)
const PUMPKINS = [[p1, 4.5, 15.5], [p3, 20.5, 9.6], [p4, 71, 9], [p2, 81.5, 12.2]]
const CardTop = () => (
  <div className="hl-top" aria-hidden="true">
    <svg className="hl-web" viewBox="0 0 468 92" fill="none" stroke="#c9c2ea" strokeWidth=".8">
      <path d="M466 3L378 6M466 3L392 34M466 3L420 62M466 3L450 84M466 3L466 92" />
      <path d="M446 3.6Q446 8 449 10.2 450 14 455.5 15.7 457.5 19 461.7 18.7 463 21 466 21M426 4.3Q427 14 433 16.8 435.5 25 445.5 29.3 449 35 457.5 37.5 461 41 466 41M405 5Q407 20 417 23.5 421 38 435.5 42.5 442 52 454 56 460 61 466 61M388 5.7Q391 26 402 29.8 408 50 427 54 436 68 451.5 74 459 81 466 81" opacity=".85" />
      <g className="hl-spider"><path d="M420 40V68" /><ellipse cx="420" cy="72" rx="3.2" ry="4" fill="#1a1026" /><circle cx="420" cy="76.5" r="1.9" fill="#1a1026" /><path d="M417 70L411 67 409 72M417 72L410 72 408 77M417 74L412 77 411 82M423 70L429 67 431 72M423 72L430 72 432 77M423 74L428 77 429 82" /></g>
    </svg>
    {PUMPKINS.map(([src, x, w], i) => <span key={x} className="hl-pumpkin" style={{ left: `${x}%`, width: `${w}%`, '--d': `${i * 240 + 200}ms`, '--t': `${-i * 1.3}s` }}><i /><img src={src} alt="" draggable="false" /></span>)}
  </div>
)
const Badge = () => (
  <svg className="hl-badge" viewBox="-100 -130 200 230" aria-hidden="true">
    <defs>
      <linearGradient id="hl-b" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#5a3416" /><stop offset=".3" stopColor="#e7b264" /><stop offset=".45" stopColor="#ffeec4" /><stop offset=".65" stopColor="#b87a34" /><stop offset="1" stopColor="#4a2810" /></linearGradient>
      <linearGradient id="hl-hat" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#4b3070" /><stop offset=".55" stopColor="#241338" /><stop offset="1" stopColor="#130a20" /></linearGradient>
    </defs>
    <circle r="78" fill="none" stroke="url(#hl-b)" strokeWidth="11" /><circle r="71.5" fill="none" stroke="#ffe3a8" strokeWidth="1.2" /><circle r="84.5" fill="none" stroke="#ffe3a8" strokeWidth="1" opacity=".7" />
    {Array.from({ length: 12 }, (_, i) => { const a = i * 30 * Math.PI / 180, x = 78 * Math.cos(a), y = 78 * Math.sin(a); return i % 3 ? <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r="2.4" fill="#3a1d52" /> : <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r="4.6" fill="#8b4fd0" stroke="#ffe3a8" strokeWidth="1.2" /> })}
    <g className="hl-hat" transform="rotate(-13 0 -66)">
      <path d="M-66-56C-40-46 40-46 66-56 60-67 44-71 32-72L10-118C6-126 18-128 26-124 14-137-8-134-14-122L-32-72C-46-71-60-66-66-56Z" fill="url(#hl-hat)" stroke="#8f6bc4" strokeWidth="1.3" />
      <path d="M-34.5-72C-16-65 16-65 34-72L30-83C14-77-14-77-30.5-83Z" fill="#e2701c" /><rect x="-8" y="-80" width="16" height="13" rx="2" fill="none" stroke="#ffe3a8" strokeWidth="2.8" />
      <path d="M-60-57C-36-49 36-49 60-57" fill="none" stroke="#b795e6" strokeWidth="1.1" opacity=".6" />
    </g>
  </svg>
)
const Greeting = () => <p className="hl-wish" aria-hidden="true">Happy Halloween</p>

function run(root, calm) {
  const ember = spot([[0, '#fffbe8'], [0.2, 'rgba(255,200,110,.95)'], [0.5, 'rgba(255,130,40,.28)'], [1, 'rgba(255,110,30,0)']]), violet = spot([[0, '#fff'], [0.2, 'rgba(205,160,255,.95)'], [0.5, 'rgba(140,80,230,.3)'], [1, 'rgba(120,60,220,0)']]), mist = spot([[0, 'rgba(205,170,150,.42)'], [0.5, 'rgba(180,140,125,.16)'], [1, 'rgba(150,130,160,0)']], 128)
  const witch = root.querySelector('.hl-witch'), moon = root.querySelector('.hr-moon'), stage = root.querySelector('.hr-stage')
  let fog = [], bats = [], free = [], nextBats = 6
  const bat = (g, x, y, s, up, r = 0) => {
    g.save(); g.translate(x, y); g.rotate(r); g.fillStyle = '#0d0716'; g.beginPath()
    for (const d of [-1, 1]) { g.moveTo(0, -s * 0.16); g.quadraticCurveTo(d * s * 0.35, -s * (0.2 + 0.55 * up), d * s, -s * (0.1 + 0.5 * up)); g.quadraticCurveTo(d * s * 0.82, s * 0.05 - s * 0.12 * up, d * s * 0.7, s * (0.16 - 0.1 * up)); g.quadraticCurveTo(d * s * 0.52, -s * 0.02, d * s * 0.38, s * 0.2); g.quadraticCurveTo(d * s * 0.2, s * 0.04, 0, s * 0.3) }
    g.fill(); g.beginPath(); g.ellipse(0, 0, s * 0.11, s * 0.24, 0, 0, TAU); g.fill(); g.beginPath(); g.moveTo(-s * 0.1, -s * 0.18); g.lineTo(-s * 0.08, -s * 0.36); g.lineTo(0, -s * 0.22); g.lineTo(s * 0.08, -s * 0.36); g.lineTo(s * 0.1, -s * 0.18); g.fill(); g.restore()
  }
  return runSky(root, calm, {
    back: '.hl-back-c', front: '.hl-front-c', lights: '.hr-none', from: 60, to: 2500,
    path(w, h) {
      const m = moon.getBoundingClientRect(), x = (m.left + m.width / 2) / w, y = (m.top + m.height / 2) / h
      return h > w ? [[-0.25, 0.28], [0.06, 0.31], [0.34, 0.27], [0.6, 0.17], [x, y], [x + 0.5, y - 0.1]] : [[-0.12, 0.2], [0.07, 0.42], [0.24, 0.68], [0.46, 0.78], [0.65, 0.62], [x, y + 0.02], [1.16, -0.14]]
    },
    setup(w, h) { fog = Array.from({ length: w < 700 ? 16 : 30 }, () => ({ x: Math.random() * w * 1.3, y: h * (0.86 + Math.random() * 0.2), r: (0.13 + Math.random() * 0.17) * Math.max(w, h) * 0.8, v: 6 + Math.random() * 13, a: 0.12 + Math.random() * 0.16 })) },
    behind(g, t, dt, w, h) {
      for (const p of fog) { p.x += p.v * dt; if (p.x - p.r > w) p.x = -p.r; g.globalAlpha = p.a; g.drawImage(mist, p.x - p.r, p.y - p.r * 0.42 + Math.sin(t * 0.3 + p.r) * 8, p.r * 2, p.r * 0.84) }
      // now and then a few bats cross the moon
      if (dt && t > nextBats) { const b = moon.getBoundingClientRect(); nextBats = t + 11 + Math.random() * 6; free = Array.from({ length: 5 }, (_, i) => ({ x: b.right + 60 + i * 34, y: b.top + b.height * (0.25 + Math.random() * 0.6), s: b.width * (0.07 + Math.random() * 0.06), v: 90 + Math.random() * 40, p: Math.random() * TAU, a: 0 })) }
      free = free.filter((b) => b.x > w * 0.62 || b.a > 0.02)
      for (const b of free) { b.x -= b.v * dt; b.y += Math.sin(t * 2 + b.p) * 14 * dt; b.a = clamp(b.a + (b.x > w * 0.66 ? 1.5 : -1.2) * dt); g.globalAlpha = b.a; bat(g, b.x, b.y, b.s, Math.sin(t * 13 + b.p)) }
      g.globalAlpha = 1
    },
    travel(q, u, sparks, t, dt, f) {
      const size = clamp(innerWidth * 0.125, 84, 178), k = (1.06 - clamp((u - 0.4) / 0.4) * 0.34) * size / 132, r = clamp(q.r, -0.75, 0.6), y = q.y + Math.sin(t * 5) * 3
      const b = stage.getBoundingClientRect()
      stage.style.setProperty('--p', `${((q.x - b.left) / b.width * 100 + 9).toFixed(1)}%`)   // how far the lights are on
      witch.style.opacity = 1; witch.style.transform = `translate(${q.x}px, ${y}px) rotate(${r}rad) scale(${k})`
      if (u < 0.03 || !bats.length) bats = Array.from({ length: 9 }, (_, i) => ({ back: 0.75 + i * 0.27, side: Math.sin(i * 2.4) * 0.42, s: 0.085 + (i % 3) * 0.022, p: i * 1.7 }))
      f.globalCompositeOperation = 'source-over'; f.globalAlpha = 0.95
      for (const b of bats) { const s = q.s - b.back * size; if (s < 0) continue; const p = q.line.at(s); bat(f, p.x, p.y + b.side * size * k * 1.4 + Math.sin(t * 6 + b.p) * 6, size * b.s * 1.5, Math.sin(t * 17 + b.p), clamp(p.r, -0.5, 0.5) * 0.5) }
      // sparks from the broom, gold and violet
      for (let n = 0; n < 5; n++) sparks.push({ i: Math.random() < 0.5 ? ember : violet, x: q.x - Math.cos(r) * size * k * 0.44, y: y - Math.sin(r) * size * k * 0.44 + 12 * k + (Math.random() - 0.5) * 10, vx: -Math.cos(r) * 45 + (Math.random() - 0.5) * 46, vy: 6 + (Math.random() - 0.3) * 34, l: 1, d: 0.45 + Math.random() * 0.75, r: 1.6 + Math.random() * 4.4, p: Math.random() * TAU })
    },
    left() { witch.style.opacity = 0; if (root.dataset.intro === 'playing') stage.style.setProperty('--p', '130%'); else stage.style.removeProperty('--p') },
  })
}

/** Both pictures are here, or took too long: the film starts only then, so the road doesn't appear halfway through it. */
export const pictures = Promise.race([Promise.all([dark, lit].map((src) => { const i = new Image(); i.src = src; return i.decode().catch(() => {}) })), new Promise((done) => setTimeout(done, 1800))])

export default { className: 'hl', Sky, CardTop, Badge, Greeting, run }
