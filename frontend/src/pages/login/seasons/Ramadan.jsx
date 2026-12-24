// The Ramadan sign-in page: a gold light flies past brass lanterns during the opening film and lights each of them, then the
// crescent; behind the logo a star pattern draws itself. The logo sits in the brass star of the Ramadan profile, under a row of
// mosque crenellations with little crescents and stars hanging from the card's edge. Decoration only.
import { MajlisRing } from '../../../components/festives/Ramadan'
import one from '../../../components/festives/majlis/lantern-1.webp'
import two from '../../../components/festives/majlis/lantern-2.webp'
import three from '../../../components/festives/majlis/lantern-3.webp'
import { TAU, clamp, runSky, spot } from './skyKit'
import './ramadan.css'

const n1 = (n) => n.toFixed(1)
const star = (cx, cy, R, r = R * 0.765, k = 8) => 'M' + Array.from({ length: k * 2 }, (_, i) => { const a = i * Math.PI / k - Math.PI / 2, q = i % 2 ? r : R; return `${n1(cx + q * Math.cos(a))} ${n1(cy + q * Math.sin(a))}` }).join('L') + 'Z'
const CRESCENT = 'M150 22A98 98 0 1 0 150 178A80 80 0 1 1 150 22Z'
const Gold = ({ id, a = 60 }) => <linearGradient id={id} gradientTransform={`rotate(${a} .5 .5)`}><stop stopColor="#8a5a22" /><stop offset=".25" stopColor="#e9bd6c" /><stop offset=".45" stopColor="#fff3cf" /><stop offset=".65" stopColor="#d9a651" /><stop offset="1" stopColor="#8a5a22" /></linearGradient>

// left, how far it hangs, height (parts of the window's height), which lantern, on a phone too
const LANTERNS = [[4.5, 20, 27, three, 1], [14.5, 4, 21, one, 1], [24.5, 13, 16, two, 0], [73, 7, 17, one, 0], [95.5, 27, 24, two, 0]]

// the rosette behind the logo: chords of a sixteen-sided figure, which make eight- and sixteen-pointed stars
const ring = (R, k, step) => Array.from({ length: k }, (_, i) => { const p = (j) => { const a = j * TAU / k + TAU / k / 2; return `${n1(R * Math.cos(a))} ${n1(R * Math.sin(a))}` }; return `M${p(i)}L${p(i + step)}` }).join('')
const Rosette = () => (
  <div className="rm-rose" aria-hidden="true">
    <svg className="rm-turn" viewBox="-320 -320 640 640" fill="none" stroke="#f0c674"><path pathLength="1" d={ring(300, 16, 6)} /><path pathLength="1" d={ring(300, 16, 5)} opacity=".6" /><circle r="304" pathLength="1" /><circle r="311" pathLength="1" opacity=".5" /></svg>
    <svg className="rm-turn rm-back" viewBox="-320 -320 640 640" fill="none" stroke="#f0c674"><path pathLength="1" d={ring(212, 16, 6)} opacity=".8" /></svg>
  </div>
)

const Sky = () => (
  <div className="rm-sky" aria-hidden="true">
    <Rosette />
    <canvas className="rm-back-c" />
    <svg className="rm-moon rm-light" viewBox="0 0 200 200">
      <defs><radialGradient id="rm-m" cx=".3" cy=".4" r=".8"><stop stopColor="#fffdf0" /><stop offset=".5" stopColor="#ffe9b8" /><stop offset="1" stopColor="#e0a750" /></radialGradient></defs>
      <g transform="rotate(-24 100 100)"><path d={CRESCENT} fill="url(#rm-m)" /><path d={star(143, 100, 23, 9, 5)} fill="#fff3cf" /></g>
    </svg>
    {LANTERNS.map(([x, drop, size, src, phone]) => (
      <span key={x} className={`rm-hang ${phone ? '' : 'rm-wide'}`} style={{ '--x': `${x}%`, '--drop': drop, '--size': size, '--sway': `${-x / 9}s` }}>
        <span className="rm-lantern rm-light"><img src={src} alt="" draggable="false" /></span>
      </span>
    ))}
    <canvas className="rm-front-c" />
  </div>
)

// the row along the top of the card, left of the badge and right of it, and what hangs below
const MERLON = 'M0 0V-5C0-8 3-8 3-11 3-13 1-13.5 1-15.5 1-18 4-18.5 5-22 6-18.5 9-18 9-15.5 9-13.5 7-13 7-11 7-8 10-8 10-5V0Z'
const SPOTS = [...Array.from({ length: 13 }, (_, i) => 24 + i * 11), ...Array.from({ length: 13 }, (_, i) => 301 + i * 11)]
const HANG = [[30, 24, 0], [62, 34, 1], [94, 26, 2], [126, 36, 0], [342, 36, 0], [374, 26, 2], [406, 34, 1], [438, 24, 0]]
const CardTop = () => (
  <svg className="rm-top" viewBox="0 -24 468 84" preserveAspectRatio="xMidYMin meet" aria-hidden="true">
    <defs><Gold id="rm-g" /><Gold id="rm-h" a={90} /></defs>
    <g className="rm-row" fill="url(#rm-h)">{SPOTS.map((x) => <path key={x} d={MERLON} transform={`translate(${x} 0)`} />)}<path d="M22-1H446V2H22Z" /></g>
    {HANG.map(([x, y, kind], i) => (
      <g key={x} className="rm-drop" style={{ '--d': `${Math.min(i, 7 - i) * 130 + 80}ms`, '--t': `${-i * 0.7}s` }}>
        <path d={`M${x} 2V${y - 6}`} stroke="#d9a651" strokeWidth=".8" />
        {kind === 0 && <path d={star(x, y, 6.5, 4.6)} fill="url(#rm-g)" />}
        {kind === 1 && <g transform={`translate(${x - 8.5} ${y - 7}) scale(.085)`}><path d={CRESCENT} fill="#ffe3a0" /></g>}
        {kind === 2 && <g transform={`translate(${x} ${y})`}><path d="M-3-4C-3-7 3-7 3-4Z" fill="#c98f3e" /><path d="M-4-3.5H4L5.5 2 3 9H-3L-5.5 2Z" fill={i < 4 ? '#ff8a5c' : '#74e0a4'} stroke="#d9a651" strokeWidth=".9" /><path d="M-2 9.5H2" stroke="#d9a651" strokeWidth="1.5" /></g>}
      </g>
    ))}
  </svg>
)
const Greeting = () => <p className="rm-wish" aria-hidden="true"><b lang="ar" dir="rtl">رمضان كريم</b>Ramadan Kareem</p>

function run(root, calm) {
  const gold = spot([[0, '#fffbe8'], [0.2, 'rgba(255,220,140,.95)'], [0.5, 'rgba(255,175,70,.28)'], [1, 'rgba(255,150,40,0)']]), big = spot([[0, '#fff'], [0.08, '#fff3cf'], [0.25, 'rgba(255,205,110,.55)'], [1, 'rgba(255,160,60,0)']], 128)
  const moon = root.querySelector('.rm-moon')
  let motes = [], burst = false
  const dust = (sparks, x, y, speed, n, r = 4.2) => { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, v = speed * Math.random(); sparks.push({ i: gold, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 1, d: 0.45 + Math.random() * 0.8, r: 1.3 + Math.random() * r, p: Math.random() * TAU, g: 12 }) } }
  return runSky(root, calm, {
    back: '.rm-back-c', front: '.rm-front-c', lights: '.rm-light', from: 150, to: 2050,
    path(w, h) {
      const m = moon.getBoundingClientRect(), end = [(m.left + m.width / 2) / w, (m.top + m.height / 2) / h]
      return h > w ? [[-0.15, 0.3], [0.1, 0.16], [0.3, 0.13], [0.5, 0.24], [0.72, 0.22], end]
        : [[-0.08, 0.7], [0.045, 0.42], [0.145, 0.2], [0.245, 0.26], [0.34, 0.6], [0.5, 0.79], [0.65, 0.58], [0.73, 0.22], [0.79, 0.12], end]
    },
    setup(w, h) { motes = Array.from({ length: Math.round(clamp(w / 1300, 0.4, 1.2) * 60) }, () => ({ x: Math.random() * w, y: Math.random() * h, v: 6 + Math.random() * 16, r: 1.6 + Math.random() ** 3 * 5, p: Math.random() * TAU })) },
    behind(g, t, dt, w, h) {
      g.globalCompositeOperation = 'lighter'
      for (const m of motes) { m.y -= m.v * dt; if (m.y < -8) { m.y = h + 8; m.x = Math.random() * w } g.globalAlpha = 0.16 + 0.3 * (0.5 + 0.5 * Math.sin(t * 0.9 + m.p)); g.drawImage(gold, m.x + Math.sin(t * 0.4 + m.p) * 16 - m.r, m.y - m.r, m.r * 2, m.r * 2) }
      g.globalCompositeOperation = 'source-over'
    },
    travel(q, u, sparks, t, dt, f) {
      if (u < 0.05) burst = false
      f.globalCompositeOperation = 'lighter'
      const r = 34 + 7 * Math.sin(t * 22); f.globalAlpha = 1; f.drawImage(big, q.x - r, q.y - r, r * 2, r * 2)
      dust(sparks, q.x, q.y, 42, 5)
      if (u > 0.985 && !burst) { burst = true; dust(sparks, q.x, q.y, 260, 70, 5) }
    },
    left() {},
  })
}

export default { className: 'rm', Sky, CardTop, Badge: MajlisRing, Greeting, run }
