// The cosy Christmas decorations of the profile page: a pine wreath with berries, a bow and a lit candle around the
// picture, pine garlands with a big bow and brass bells along the card, and a sprig of holly with a long satin ribbon
// on the cover. The ribbons are drawn in holly/ribbon.js; the rest here, as SVG. Needles are gathered into a few long
// paths, and only whole layers move (transform and opacity). The room behind them is in CozyRoom.jsx.
import { useEffect, useId, useRef } from 'react'
import { runRibbon } from './holly/ribbon'
import './christmasCozy.css'

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const f1 = (n) => n.toFixed(1)

const PINE = ['#0b2219', '#143a28', '#1f5238', '#2f6b48', '#5d9468']   // back to front

/** One pine twig from (x, y) towards angle a: its needles, added to the paths of their shade. */
function twig(out, R, x, y, a, len, needle, depth) {
  const bend = (R() - 0.5) * 0.7
  const n = Math.round(len / 1.5)
  for (let i = 0; i <= n; i++) {
    const t = i / n, b = a + bend * t
    const px = x + Math.cos(b) * len * t, py = y + Math.sin(b) * len * t
    for (const side of [-1, 1]) {
      const na = b + side * (0.5 + R() * 0.45) * (1 - t * 0.55), l = needle * (0.7 + R() * 0.5) * (1 - t * 0.35)
      const shade = Math.min(4, Math.max(0, depth + (R() < 0.3 ? 1 : 0) + (R() < 0.08 ? 1 : 0) - (R() < 0.25 ? 1 : 0)))
      out[shade] += `M${f1(px)} ${f1(py)}L${f1(px + Math.cos(na) * l)} ${f1(py + Math.sin(na) * l)}`
    }
  }
}
const Needles = ({ d, w = 1.05 }) => d.map((p, i) => p && <path key={i} d={p} stroke={PINE[i]} strokeWidth={w * (i > 3 ? 0.75 : 1)} strokeLinecap="round" fill="none" />)

const Berry = ({ x, y, r = 3 }) => <g><circle cx={x} cy={y} r={r} fill="#8d0c1c" /><circle cx={x - r * 0.12} cy={y - r * 0.14} r={r * 0.84} fill="#d3162c" /><circle cx={x - r * 0.34} cy={y - r * 0.38} r={r * 0.27} fill="#ffc9c4" /></g>

/** A holly leaf pointing up from (0, 0), about 34 long. */
const Leaf = ({ x = 0, y = 0, a = 0, s = 1, tone = 0 }) => (
  <g transform={`translate(${x} ${y}) rotate(${a}) scale(${s})`}>
    <path d="M0 0C-4-3-9-3-11-7-7-8-7-11-12-15-7-16-6-19-9-24-4-24-2-28 0-35 2-28 4-24 9-24 6-19 7-16 12-15 7-11 7-8 11-7 9-3 4-3 0 0Z" fill={['#1d5a3a', '#2b7049', '#6d1a22'][tone]} stroke={['#0c2f1e', '#123f29', '#3b0a10'][tone]} strokeWidth=".8" />
    <path d="M0-1V-30M0-9L-6-12M0-9L6-12M0-17L-6-20M0-17L6-20" stroke={['#6fae83', '#8cc79c', '#c9606a'][tone]} strokeWidth=".7" fill="none" opacity=".8" />
  </g>
)

/** The red satin ribbon, in one of its arrangements (SCENES in holly/ribbon.js). */
function Ribbon({ scene, className = '' }) {
  const ref = useRef(null)
  useEffect(() => runRibbon(ref.current, scene), [scene])
  return <canvas ref={ref} className={`cz-ribbon ${className}`} aria-hidden="true" />
}

/** A four-pointed gold sparkle that comes and goes. */
const Spark = ({ x, y, s = 4, d = 0 }) => <path className="cz-spark" style={{ animationDelay: `${-d}s` }} d={`M${x} ${y - s}Q${x + s * 0.14} ${y - s * 0.14} ${x + s} ${y}Q${x + s * 0.14} ${y + s * 0.14} ${x} ${y + s}Q${x - s * 0.14} ${y + s * 0.14} ${x - s} ${y}Q${x - s * 0.14} ${y - s * 0.14} ${x} ${y - s}Z`} fill="#ffdf9a" />

// ------------------------------------------------------------------ the wreath
// The picture's edge is at radius 66 of a drawing that is 100 to each side.
let wreathArt
function wreath() {
  if (wreathArt) return wreathArt
  const R = rng(7), back = ['', '', '', '', ''], front = ['', '', '', '', ''], berries = [], stems = []
  for (let i = 0; i < 84; i++) {
    const a = (i / 84) * 6.283 + R() * 0.05, r = 67 + R() * 9
    twig(back, R, Math.cos(a) * r, Math.sin(a) * r, a + 1.571 + (R() - 0.42) * 1.25, 17 + R() * 9, 8, i % 3 ? 0 : 1)
  }
  for (let i = 0; i < 58; i++) {
    const a = (i / 58) * 6.283 + R() * 0.07, r = 66 + R() * 10
    twig(front, R, Math.cos(a) * r, Math.sin(a) * r, a + 1.571 + (R() - 0.45) * 0.95, 14 + R() * 8, 7, 2)
  }
  // berries on thin twigs, more of them at the top and the right, as if picked by hand
  for (const [deg, n] of [[-128, 4], [-100, 3], [-74, 5], [-46, 4], [-18, 5], [8, 4], [32, 5], [62, 3], [-158, 5], [176, 3]]) {
    const a = deg * 0.01745
    for (let k = 0; k < n; k++) {
      const b = a + (R() - 0.5) * 0.3, r = 74 + R() * 19, r0 = 70
      const x = Math.cos(b) * r, y = Math.sin(b) * r
      stems.push(`M${f1(Math.cos(a) * r0)} ${f1(Math.sin(a) * r0)}Q${f1(Math.cos(a) * (r0 + 6))} ${f1(Math.sin(a) * (r0 + 6))} ${f1(x)} ${f1(y)}`)
      berries.push([x, y, 2.3 + R() * 1.2, k])
    }
  }
  return (wreathArt = { back, front, berries, stems: stems.join('') })
}

/** The wreath around the profile picture, with a bow and a lit candle. */
export function Wreath() {
  const w = wreath(), id = useId()
  return (
    // three pictures on top of each other: the two of needles turn as a whole, so they are drawn only once
    <div className="cz-wreath" aria-hidden="true">
    <svg className="cz-sway" viewBox="-104 -104 208 208"><circle r="80" cy="5" fill="none" stroke="#000" strokeWidth="25" opacity=".14" /><circle r="79" cy="4" fill="none" stroke="#000" strokeWidth="16" opacity=".2" /><Needles d={w.back} w={1.25} /></svg>
    <svg className="cz-sway cz-sway-b" viewBox="-104 -104 208 208"><Needles d={w.front} />
      <path d={w.stems} stroke="#4b2a1c" strokeWidth=".9" fill="none" />
      {w.berries.map(([x, y, r], i) => <Berry key={i} x={x} y={y} r={r} />)}
    </svg>
    <svg viewBox="-104 -104 208 208">
      <defs>
        <radialGradient id={`${id}g`}><stop offset="0" stopColor="#ffd98a" stopOpacity=".85" /><stop offset=".35" stopColor="#ffb14a" stopOpacity=".38" /><stop offset="1" stopColor="#ff9a2e" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${id}w`} x1="0" x2="1"><stop offset="0" stopColor="#d9b48f" /><stop offset=".4" stopColor="#fff0d8" /><stop offset="1" stopColor="#c08d66" /></linearGradient>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff9d2e" /><stop offset=".55" stopColor="#ffd257" /><stop offset="1" stopColor="#fff6d2" /></linearGradient>
      </defs>
      {/* the candle, on a bed of holly, with the bow in front */}
      <g transform="translate(-56 44)">
        <Leaf x={-6} y={14} a={-78} s={0.95} /><Leaf x={8} y={14} a={62} s={0.9} tone={1} /><Leaf x={2} y={12} a={-22} s={0.75} tone={2} />
        <rect x="-7" y="-30" width="13" height="44" rx="2.5" fill={`url(#${id}w)`} />
        <path d="M-7-27C-7-31 6-31 6-27 6-22 4-23 3.500-18 2.500-15 1.500-22-1-22-3-22-3-12-5-13-7-14-7-20-7-27Z" fill="#fff8e8" />
        <path d="M-.5-30V-35" stroke="#3a2418" strokeWidth="1.2" strokeLinecap="round" />
        <circle className="cz-glow" cx="-.5" cy="-41" r="34" fill={`url(#${id}g)`} />
        <g className="cz-flame"><path d="M-.5-54C4-47 5.500-43 4.500-38 3.500-34-4.500-34-5.500-38-6.500-43-3.500-46-.5-54Z" fill={`url(#${id}f)`} /><path d="M-.5-44C1.500-41 2-39 1.500-37-.5-35-2-36-2.500-37-3-40-1.500-41-.5-44Z" fill="#fffdf2" /></g>
      </g>
      <Berry x={-73} y={56} r={3.4} /><Berry x={-67} y={51} r={2.9} /><Berry x={-28} y={74} r={3} />
      <Spark x={68} y={-62} s={7} /><Spark x={-30} y={-84} s={5} d={1.3} /><Spark x={86} y={24} s={6} d={2.1} /><Spark x={26} y={84} s={5} d={3} /><Spark x={-88} y={-14} s={5} d={2.6} />
    </svg>
    <Ribbon scene="wreath" />
    </div>
  )
}

// ------------------------------------------------------------------ the garlands
const TILE_W = 260, TILE_H = 60
/** A piece of garland that joins up with itself, as a picture the browser repeats to any width. */
function garlandTile(seed, depth, berries) {
  const R = rng(seed), d = ['', '', '', '', ''], extra = []
  const mid = (x) => 28 + Math.sin((x / TILE_W) * 6.283) * 3
  for (let x = 0; x < TILE_W; x += 5.5) {
    for (const up of [-1, 1]) {
      const a = (R() < 0.5 ? 0 : 3.1416) + (R() - 0.5) * 0.5 + up * (0.25 + R() * 0.5) * (R() < 0.5 ? 1 : -1)
      const len = 15 + R() * 9, y = mid(x) + up * R() * 5, needle = 8, keep = R
      // drawn again one tile away on each side, so the ends meet
      const once = ['', '', '', '', '']
      twig(once, keep, 0, 0, a, len, needle, depth)
      once.forEach((p, i) => { if (p) for (const o of [-TILE_W, 0, TILE_W]) d[i] += `<path transform='translate(${f1(x + o)} ${f1(y)})' d='${p}' stroke='${PINE[i]}'/>` })
    }
  }
  if (berries) for (const [x, y, n] of [[22, 22, 3], [66, 34, 4], [118, 20, 3], [160, 35, 3], [205, 23, 4], [240, 36, 2]]) for (let k = 0; k < n; k++) {
    const bx = x + (R() - 0.5) * 18, by = y + (R() - 0.5) * 14, r = 2.3 + R()
    extra.push(`<circle cx='${f1(bx)}' cy='${f1(by)}' r='${f1(r)}' fill='#8d0c1c'/><circle cx='${f1(bx - 0.4)}' cy='${f1(by - 0.4)}' r='${f1(r * 0.82)}' fill='#d3162c'/><circle cx='${f1(bx - r * 0.35)}' cy='${f1(by - r * 0.4)}' r='${f1(r * 0.27)}' fill='#ffc9c4'/>`)
  }
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${TILE_W}' height='${TILE_H}' viewBox='0 0 ${TILE_W} ${TILE_H}'><g fill='none' stroke-width='1.15' stroke-linecap='round'>${d.join('')}</g>${extra.join('')}</svg>`)}")`
}
let tiles
const getTiles = () => (tiles ||= [garlandTile(3, 0, false), garlandTile(11, 2, true)])

const LIGHTS = [4, 11, 17, 24, 31, 38, 62, 69, 76, 83, 90, 96]

function Pine({ lights, className = '' }) {
  const [back, front] = getTiles()
  return (
    <div className={`cz-pine ${className}`}>
      <i style={{ backgroundImage: back }} /><i className="cz-pine-f" style={{ backgroundImage: front }} />
      {lights && LIGHTS.map((x, i) => <b key={x} className="cz-light" style={{ left: `${x}%`, top: `${38 + (i % 3) * 13}%`, animationDelay: `${-i * 0.73}s` }} />)}
    </div>
  )
}

/** A brass bell on a loop of ribbon, with its clapper swinging a little late. */
function Bell({ className, delay = 0 }) {
  const id = useId()
  return (
    <svg className={`cz-bell ${className}`} viewBox="-26 -6 52 96" style={{ animationDelay: `${delay}s` }} aria-hidden="true">
      <defs><linearGradient id={id} x1="0" x2="1"><stop offset="0" stopColor="#8a5a14" /><stop offset=".3" stopColor="#ffe6a0" /><stop offset=".55" stopColor="#dca03a" /><stop offset="1" stopColor="#7a4a0c" /></linearGradient></defs>
      <path d="M0-4V14" stroke="#a81225" strokeWidth="3" />
      <Leaf x={-2} y={18} a={-68} s={0.62} /><Leaf x={2} y={18} a={68} s={0.62} tone={1} />
      <g className="cz-clap" style={{ animationDelay: `${delay - 0.35}s` }}><path d="M0 40V63" stroke="#6b420b" strokeWidth="1.600" /><circle cx="0" cy="65" r="4.300" fill="#c98a24" stroke="#6b420b" strokeWidth=".7" /></g>
      <path d="M0 17C10 17 13 27 14 40 15 50 18 54 21 58H-21C-18 54-15 50-14 40-13 27-10 17 0 17Z" fill={`url(#${id})`} stroke="#6b420b" strokeWidth=".8" />
      <path d="M-20.500 57C-10 61 10 61 20.500 57L21 60C10 64-10 64-21 60Z" fill="#f3c768" stroke="#6b420b" strokeWidth=".6" />
      <path d="M-7 24C-9 33-10 43-13 51" stroke="#fff6d4" strokeWidth="2" strokeLinecap="round" fill="none" opacity=".75" />
      <Berry x={-4} y={17} r={3.4} /><Berry x={4} y={17.500} r={3.2} /><Berry x={0} y={12.500} r={3} />
    </svg>
  )
}

/**
 * The laces of the garland's bow: a satin band wound round the pine to both sides, and two short ends lying on it.
 * Tied on, so nothing here moves. A few needles lie over the edges, where the band goes behind the pine.
 */
const BANDS = [[70, 1], [122, 0.96], [174, 0.9]]
let laceNeedles
function overNeedles() {
  if (laceNeedles) return laceNeedles
  const R = rng(23), d = ['', '', '', '', '']
  for (const [x] of BANDS) for (const [dx, y, a] of [[-19, 15, 0.5], [-10, 17, -0.25], [-24, 10, 0.2], [18, -15, 3.5], [10, -17, 3], [25, -11, 3.3]]) twig(d, R, x + dx - Math.cos(a) * 9, y - Math.sin(a) * 6, a, 13 + R() * 5, 7, 2)
  return (laceNeedles = d)
}
function Laces({ className }) {
  const id = useId()
  const half = (
    <>
      {/* the short ends, from under the knot */}
      <path d="M4 2C16 8 22 17 37 19 44 20 49 24 55 31L44 31 41 40C35 32 29 30 22 27 12 22 6 14 0 8Z" fill={`url(#${id}e)`} />
      <path d="M6 5C17 11 24 19 37 22 44 24 48 27 51 30" stroke="#ff8d92" strokeWidth=".8" fill="none" opacity=".5" />
      {BANDS.map(([x, s]) => (
        <g key={x} transform={`translate(${x} 0) scale(${s})`}>
          <path d="M-24 13C-13 9-8-3-3-11 1-17 6-19 12-19L25-13C16-12 12-7 7 1 1 11-4 19-13 20-18 20-21 17-24 13Z" fill={`url(#${id}b)`} />
          <path d="M-21 13C-10 9-5-3 0-11 4-16 8-18 13-18" stroke="#ff9aa0" strokeWidth=".9" fill="none" opacity=".55" />
          <path d="M-14 19C-5 18 0 10 6 0 11-8 16-12 24-13" stroke="#5d0a14" strokeWidth=".9" fill="none" opacity=".7" />
        </g>
      ))}
      <Needles d={overNeedles()} w={1.05} />
    </>
  )
  return (
    <svg className={`cz-laces ${className}`} viewBox="-210 -36 420 84" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}b`} x1=".1" y1="1" x2=".85" y2="0"><stop offset="0" stopColor="#5a0b14" /><stop offset=".26" stopColor="#b3162a" /><stop offset=".47" stopColor="#f03a50" /><stop offset=".62" stopColor="#cf1b33" /><stop offset=".85" stopColor="#94101f" /><stop offset="1" stopColor="#4d0810" /></linearGradient>
        <linearGradient id={`${id}e`} x1="0" y1="0" x2="1" y2=".7"><stop offset="0" stopColor="#5a0b14" /><stop offset=".35" stopColor="#b3162a" /><stop offset=".6" stopColor="#ea3049" /><stop offset="1" stopColor="#a11223" /></linearGradient>
      </defs>
      <g>{half}</g><g transform="scale(-1 1)">{half}</g>
    </svg>
  )
}

/** Gold dust drifting down from the garland. */
const DUST = [7, 14, 22, 29, 36, 44, 51, 57, 64, 71, 79, 86, 93]
const Dust = () => <div className="cz-dust">{DUST.map((x, i) => <i key={x} style={{ left: `${x}%`, width: 2 + (i % 3), height: 2 + (i % 3), '--x': `${i % 2 ? 14 : -14}px`, animationDuration: `${6 + (i % 4) * 1.3}s`, animationDelay: `${-i * 1.1}s` }} />)}</div>

/** Around the whole card: garland, bow and bells on top, garland and holly below. Goes outside the card's edges. */
export function CozyFrame() {
  return (
    <div className="cz-frame" aria-hidden="true">
      <Pine className="cz-top" lights />
      <Laces className="cz-laces-top" /><Ribbon scene="garland" className="cz-swag" />
      <Bell className="cz-bell-l" /><Bell className="cz-bell-r" delay={-1.7} />
      <Dust />
      <Pine className="cz-bottom" />
      {['l', 'r'].map((k) => (
        <svg key={k} className={`cz-corner cz-corner-${k}`} viewBox="-46 -46 92 70">
          <Leaf a={-82} s={1.1} /><Leaf a={-34} s={1.150} tone={1} /><Leaf a={24} s={1.1} /><Leaf a={78} s={1.1} tone={1} /><Leaf x={4} a={-8} s={0.7} tone={2} />
          <Berry x={-6} y={-1} r={5.200} /><Berry x={5} y={0} r={5.400} /><Berry x={-1} y={-8} r={4.800} />
        </svg>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ the cover
/** A sprig of holly with a red bow; its two long ribbons stream across the cover, among gold sparkles. */
export const CozyCover = () => <div className="cz-cover" aria-hidden="true"><Ribbon scene="cover" /></div>

/** The other cards: a thinner garland along the top, with a small bow in the middle. */
export function CozyPlate() {
  return (
    <div className="cz-plate" aria-hidden="true"><Pine />
      <Laces className="cz-laces-plate" /><Ribbon scene="garland" className="cz-platebow" />
    </div>
  )
}
