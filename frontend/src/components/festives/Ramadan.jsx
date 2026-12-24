// The Ramadan look of the profile page: an evening in a majlis. Low sofas and cushions, brass lanterns, a tray with tea
// and dates, and windows onto a mosque and the night. The page opens in moonlight; the lanterns come on one after
// another, each lighting the wall around it, and then keep flickering while the tea steams and the brass glints.
//
// The room is a real 3D model whose light was worked out beforehand (path traced), so nothing heavy runs here. It is
// one view in three lights (majlis/*.webp): dark, lit, and the lanterns' glow. A mask opens the lit picture round each
// lantern as it comes on; one small canvas draws the flames, steam and sparks. The window panes are see-through, with
// the sky behind the picture. People who ask for less motion get the lit room, still. Styles: ramadan.css.
import { useEffect, useId, useRef, useState } from 'react'
import { useReducedMotion } from '../Festive'
import dark from './majlis/dark.webp'
import lit from './majlis/lit.webp'
import glow from './majlis/glow.webp'
import './ramadan.css'

// places in the picture, as parts of its width and height
const LAMPS = [[.022, .199, 1, 0], [.3385, .17, .72, .55], [.364, .386, .8, .95], [.6614, .38, .9, 1.35], [.7285, .185, .95, 1.8], [.988, .215, 1.05, 2.25], [.702, .833, 1.05, 2.75], [.945, .79, 1.9, 3.35], [.97, .915, .95, 3.8]]   // x, y, size, when it comes on
const CUPS = [[.7713, .785, 1], [.802, .822, 1], [.8752, .815, 1.1], [.8322, .712, .8]]   // the glasses of tea and the spout of the pot, and how much each steams
const GLINTS = [[.863, .772], [.703, .748], [.945, .655], [.76, .826], [.9, .842], [.859, .69]]   // brass that catches the light
const CANDLE = [.8974, .798]
const START = 1   // seconds of moonlight before the first lantern

const loaded = (src) => new Promise((done) => { const i = new Image(); i.onload = i.onerror = done; i.src = src })

/** Behind the page: the room, and its lights. */
export function MajlisScene() {
  const reduced = useReducedMotion()
  const [ready, setReady] = useState(false)   // the pictures are here (or late: then it starts without waiting)
  const stage = useRef(null), room = useRef(null), shine = useRef(null), sky = useRef(null), canvas = useRef(null)
  useEffect(() => {
    let gone = false
    const go = () => { if (!gone) setReady(true) }
    Promise.all([loaded(dark), loaded(lit)]).then(go)
    const late = setTimeout(go, 4000)
    return () => { gone = true; clearTimeout(late) }
  }, [])
  useEffect(() => {
    if (!ready) return undefined
    return runLights({ stage: stage.current, room: room.current, glow: shine.current, sky: sky.current, canvas: canvas.current }, reduced)
  }, [ready, reduced])
  return (
    <div className={`festive-scene rk-scene ${ready ? '' : 'rk-wait'}`} aria-hidden="true">
      <div ref={stage} className="rk-stage">
        <div ref={sky} className="rk-out"><i className="rk-stars" /><i className="rk-crescent" /><i className="rk-city" /><i className="rk-shoot" /></div>
        <img src={dark} alt="" />
        <img src={lit} alt="" ref={room} className="rk-lit" />
        <img src={glow} alt="" ref={shine} className="rk-glow" />
        <canvas ref={canvas} />
      </div>
      <div className="rk-shade" />
      <div className="rk-motes">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ left: `${(i * 37 + 9) % 100}%`, top: `${30 + (i * 23) % 62}%`, animationDelay: `${-i * 1.7}s`, animationDuration: `${13 + (i % 5) * 2}s` }} />)}</div>
      <div className="rk-edges" />
    </div>
  )
}

/** A soft round spot of light, drawn once and used again and again. */
function spot(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [at, colour] of stops) r.addColorStop(at, colour)
  g.fillStyle = r; g.fillRect(0, 0, 128, 128)
  return c
}

/** Lights the lanterns and keeps them alive: one clock, 30 pictures a second. Returns how to stop it. */
function runLights({ stage, room, glow: shine, sky, canvas }, reduced) {
  const mask = (m) => { room.style.webkitMaskImage = room.style.maskImage = m }
  const allLit = () => { mask('none'); room.style.opacity = 1; sky.style.filter = 'none' }
  const g = canvas.getContext('2d')
  if (reduced) { allLit(); shine.style.opacity = 0.4; g.clearRect(0, 0, canvas.width, canvas.height); return undefined }

  const warm = spot([[0, 'rgba(255,214,140,.95)'], [.12, 'rgba(255,190,100,.5)'], [.4, 'rgba(255,150,60,.16)'], [1, 'rgba(255,140,50,0)']])
  const hot = spot([[0, '#fff'], [.1, '#ffe2a0'], [.35, 'rgba(255,190,90,.4)'], [1, 'rgba(255,170,70,0)']])
  const mist = spot([[0, 'rgba(255,238,214,.5)'], [.5, 'rgba(255,232,204,.18)'], [1, 'rgba(255,232,204,0)']])
  let W = 0, H = 0, raf = 0, last = 0, t0 = 0, open = false, burst = false, nextPuff = 0, puffs = [], sparks = []
  const fit = () => { const k = Math.min(1, 1920 / stage.clientWidth); W = canvas.width = Math.round(stage.clientWidth * k); H = canvas.height = Math.round(stage.clientHeight * k) }
  fit()
  const watch = new ResizeObserver(fit); watch.observe(stage)
  const draw = (img, x, y, rx, ry = rx) => g.drawImage(img, x - rx, y - ry, rx * 2, ry * 2)

  /** While they come on: the lit picture shows through a growing circle round each lantern. */
  const reveal = (t) => {
    if (t > START + 6) { allLit(); open = true; return }
    mask(LAMPS.map(([x, y, size, at]) => {
      const q = Math.max(0, Math.min(1, (t - START - at) / 2.1)), k = 1 - (1 - q) ** 3
      const r = k * (15 + 15 * size) + (q > .55 ? ((q - .55) / .45) ** 2 * 45 : 0)
      return `radial-gradient(circle at ${x * 100}% ${y * 100}%,rgba(0,0,0,${Math.min(1, k * 1.6).toFixed(3)}) 0,rgba(0,0,0,${(.75 * k).toFixed(3)}) ${(r * .45).toFixed(2)}%,transparent ${(r + .01).toFixed(2)}%)`
    }).join(','))
    room.style.opacity = t > START ? 1 : 0
    sky.style.filter = `brightness(${(.45 + .55 * Math.max(0, Math.min(1, (t - .2) / 4))).toFixed(3)})`
  }
  const flames = (t) => {
    LAMPS.forEach(([x, y, size, at], i) => {
      const since = t - START - at
      if (since < 0) return
      const flicker = .62 + .16 * Math.sin(t * (1.9 + i * .23) + i * 2) + .1 * Math.sin(t * (5.1 + i * .4) + i) + (Math.sin(t * .7 + i * 1.7) > .97 ? -.25 : 0)
      const catching = since >= .9 ? 1 : since < .16 ? since / .16 : since < .3 ? .35 : 1.5 - .5 * since / .9
      g.globalAlpha = Math.max(0, Math.min(1, flicker * catching * .7)); draw(warm, x * W, y * H, W * .062 * size)
      if (since < .7) { g.globalAlpha = 1 - since / .7; draw(hot, x * W, y * H, W * .035 * size * (1 + since)) }
    })
    if (t > START + 3) { const z = W * .012 * (1 + .12 * Math.sin(t * 11) + .08 * Math.sin(t * 17)); g.globalAlpha = .8; draw(hot, (CANDLE[0] + .0004 * Math.sin(t * 7)) * W, CANDLE[1] * H, z, z * 1.25) }
  }
  const fly = (t, dt) => {
    if (!burst && t > START + 3.5) {   // the big lantern catches
      burst = true
      for (let i = 0; i < 46; i++) { const a = i * 2.399, v = (.02 + (i * .7549 % 1) ** .8 * .1) * W; sparks.push({ x: .945 * W, y: .66 * H, vx: Math.cos(a) * v, vy: Math.sin(a) * v - .05 * W, life: 1.3 + (i * .37 % 1) * 1.4, age: 0, size: 2 + i % 4, fall: .08 * W }) }
    }
    if (open && Math.random() < dt * 2.2) { const [x, y] = LAMPS[Math.random() < .6 ? 7 : 6]; sparks.push({ x: (x + (Math.random() - .5) * .05) * W, y: (y - .04 * Math.random()) * H, vx: 0, vy: -(12 + Math.random() * 18), life: 4 + Math.random() * 3, age: 0, size: 1.3 + Math.random(), fall: 0, drift: Math.random() * 6 }) }
    sparks = sparks.filter((s) => (s.age += dt) < s.life)
    for (const s of sparks) {
      s.vy += s.fall * dt
      if (s.fall) s.vx *= 1 - dt
      s.x += (s.vx + (s.drift ? Math.sin(s.age * 1.5 + s.drift) * 8 : 0)) * dt; s.y += s.vy * dt
      g.globalAlpha = Math.sin(Math.PI * Math.min(1, s.age / s.life + .04)) * .85; draw(hot, s.x, s.y, s.size * 3.6)
    }
  }
  const glint = (t) => {
    const k = t * .32, q = k - Math.floor(k)
    if (q >= .35) return
    const e = Math.sin(q / .35 * Math.PI), L = W * .011 * e, [x, y] = GLINTS[Math.floor(k) % GLINTS.length]
    g.save(); g.translate(x * W, y * H); g.rotate(q); g.globalAlpha = e; g.fillStyle = '#fff2cc'
    for (let j = 0; j < 2; j++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(-L, 0); g.lineTo(0, L * .09); g.lineTo(L, 0); g.lineTo(0, -L * .09); g.fill() }
    g.restore()
  }
  const steam = (t, dt) => {
    if (t > nextPuff) { nextPuff = t + .16; const [x, y, size] = CUPS[Math.floor(Math.random() * CUPS.length)]; puffs.push({ x: x * W, y: y * H, age: 0, life: 2.6 + Math.random() * 1.6, size, sway: Math.random() * 6.3 }) }
    puffs = puffs.filter((p) => (p.age += dt) < p.life)
    for (const p of puffs) { const k = p.age / p.life, z = W * (.0035 + .0125 * k) * p.size; g.globalAlpha = .44 * Math.sin(Math.PI * k ** .6); draw(mist, p.x + Math.sin(p.age * 2.1 + p.sway) * W * .0081 * k, p.y - H * .1 * k * p.size, z, z * 1.7) }
  }

  const frame = (now) => {
    raf = requestAnimationFrame(frame)
    t0 ||= now
    if (document.hidden || now - last < 30) return
    const dt = Math.min(.1, (now - last) / 1000), t = (now - t0) / 1000
    last = now
    if (!open) reveal(t)
    shine.style.opacity = t < START + 5 ? 0 : (Math.min(1, (t - START - 5) / 2) * (.42 + .16 * Math.sin(t * 1.7) + .1 * Math.sin(t * 4.3 + 1) + .06 * Math.sin(t * 9.1))).toFixed(3)
    g.globalAlpha = 1; g.clearRect(0, 0, W, H)
    g.globalCompositeOperation = 'lighter'
    flames(t); fly(t, dt)
    if (t > START + 3) glint(t)
    g.globalCompositeOperation = 'screen'
    if (t > START + 2.8) steam(t, dt)
  }
  raf = requestAnimationFrame(frame)
  return () => { cancelAnimationFrame(raf); watch.disconnect() }
}

// ------------------------------------------------------------------ the decorations
const f1 = (n) => n.toFixed(1)
/** An eight-pointed star. */
const star = (cx, cy, R, r = R * .765) => 'M' + Array.from({ length: 16 }, (_, i) => { const a = i * Math.PI / 8, q = i % 2 ? r : R; return `${f1(cx + q * Math.cos(a))} ${f1(cy + q * Math.sin(a))}` }).join('L') + 'Z'
const CRESCENT = 'M150 22A98 98 0 1 0 150 178A80 80 0 1 1 150 22Z'
const Brass = ({ id, a = 0 }) => <linearGradient id={id} gradientTransform={`rotate(${a} .5 .5)`}><stop offset="0" stopColor="#8a5a22" /><stop offset=".25" stopColor="#e9bd6c" /><stop offset=".42" stopColor="#fff0c4" /><stop offset=".6" stopColor="#cf9846" /><stop offset="1" stopColor="#7a4c1a" /></linearGradient>

/** A lantern, one of three. `at`: seconds until it comes on; `sway`: hanging, and how far into its swing. */
const Lamp = ({ kind, at, sway }) => <i className={`rk-lamp rk-lamp-${kind} ${sway == null ? '' : 'rk-swing'}`} style={{ '--at': `${at}s`, '--sway': `${sway || 0}s` }} />

/** A four-pointed gold sparkle that comes and goes. */
const Spark = ({ x, y, s, d }) => <path className="rk-spark" style={{ animationDelay: `${-d}s` }} fill="#ffdf9a" d={`M${x} ${y - s}Q${x + s * .14} ${y - s * .14} ${x + s} ${y}Q${x + s * .14} ${y + s * .14} ${x} ${y + s}Q${x - s * .14} ${y + s * .14} ${x - s} ${y}Q${x - s * .14} ${y - s * .14} ${x} ${y - s}Z`} />

/** Around the first card: a border of sewn tent fabric with a medal, a brass strip below, and two lanterns. */
export function MajlisFrame() {
  const id = useId()
  return (
    <div className="rk-frame" aria-hidden="true">
      <div className="rk-top" /><div className="rk-bottom" />
      <svg className="rk-medal" viewBox="0 0 120 120">
        <defs><Brass id={`${id}a`} a={60} /><Brass id={`${id}b`} a={240} /><radialGradient id={`${id}c`}><stop offset="0" stopColor="#2a7a54" /><stop offset="1" stopColor="#0f3322" /></radialGradient></defs>
        <path d={star(60, 60, 57)} fill={`url(#${id}a)`} /><path d={star(60, 60, 50)} fill="#5a1019" /><path d={star(60, 60, 47)} fill="#a01628" /><path d={star(60, 60, 40)} fill={`url(#${id}b)`} />
        <circle cx="60" cy="60" r="29" fill={`url(#${id}a)`} /><circle cx="60" cy="60" r="26" fill={`url(#${id}c)`} />
        <path transform="translate(39 41) scale(.19)" d={CRESCENT} fill={`url(#${id}b)`} /><path d={star(68, 60, 6)} fill="#ffe3a0" />
        {Array.from({ length: 8 }, (_, i) => <circle key={i} cx={f1(60 + 44 * Math.cos(i * Math.PI / 4))} cy={f1(60 + 44 * Math.sin(i * Math.PI / 4))} r="2.6" fill="#ffe3a0" />)}
      </svg>
      <Lamp kind={3} at={1.6} sway={0} /><Lamp kind={1} at={2.1} sway={-2} />
    </div>
  )
}

/** On the cover: a brass crescent, stars and a lantern. Over someone's own picture only the lantern hangs. */
export function MajlisCover({ picture }) {
  const id = useId()
  return (
    <div className="rk-art" aria-hidden="true">
      {!picture && (
        <svg viewBox="0 0 740 281" preserveAspectRatio="xMaxYMid slice">
          <defs>
            <Brass id={`${id}a`} a={40} />
            <radialGradient id={`${id}b`}><stop offset="0" stopColor="#ffcf7a" stopOpacity=".5" /><stop offset="1" stopColor="#ffcf7a" stopOpacity="0" /></radialGradient>
            <clipPath id={`${id}c`}><path d={CRESCENT} /></clipPath>
            <pattern id={`${id}d`} width="30" height="30" patternUnits="userSpaceOnUse"><path d={star(15, 15, 15) + star(15, 15, 7)} fill="none" stroke="#7a4c1a" strokeWidth="1.1" strokeOpacity=".75" /></pattern>
          </defs>
          <circle cx="500" cy="140" r="215" fill={`url(#${id}b)`} />
          <g transform="translate(398 40) rotate(-14 100 100)">
            <path d={CRESCENT} fill="#3a2008" opacity=".5" transform="translate(4 6)" /><path d={CRESCENT} fill={`url(#${id}a)`} />
            <g clipPath={`url(#${id}c)`}><path d={CRESCENT} fill={`url(#${id}d)`} /><rect className="rk-shine" x="-60" y="-20" width="46" height="260" fill="#fff6dc" opacity=".55" /></g>
            <path d={CRESCENT} fill="none" stroke="#fff0c4" strokeWidth="1.6" />
          </g>
          <path d="M652 0V54M694 0V112" stroke="#e2b25f" />
          <g className="rk-dangle"><path d={star(652, 66, 13)} fill={`url(#${id}a)`} /><path d={star(652, 66, 6)} fill="#a01628" /></g>
          <g className="rk-dangle" style={{ animationDelay: '-1.5s' }}><path d={star(694, 128, 17)} fill={`url(#${id}a)`} /><path d={star(694, 128, 8)} fill="#1c5a3c" /></g>
          <Spark x={366} y={74} s={12} d={0} /><Spark x={338} y={128} s={7} d={1.4} /><Spark x={378} y={206} s={9} d={2.6} /><Spark x={720} y={60} s={8} d={.8} /><Spark x={520} y={262} s={6} d={3.4} />
        </svg>
      )}
      <Lamp kind={1} at={2.6} sway={0} />
    </div>
  )
}

/** Around the picture (its edge is at radius 66 of 100): a brass star with green enamel and red stones, and a lantern. */
export function MajlisRing() {
  const id = useId()
  return (
    <div className="rk-ring" aria-hidden="true">
      <svg viewBox="-100 -100 200 200">
        <defs><Brass id={`${id}a`} a={50} /><Brass id={`${id}b`} a={230} /></defs>
        <path fillRule="evenodd" d={`${star(0, 0, 97, 84)}M66 0A66 66 0 1 0-66 0A66 66 0 1 0 66 0Z`} fill={`url(#${id}a)`} /><path fillRule="evenodd" d={`${star(0, 0, 91, 79.5)}M70 0A70 70 0 1 0-70 0A70 70 0 1 0 70 0Z`} fill="#12402b" />
        <path d={star(0, 0, 91, 79.5)} fill="none" stroke="#ffe0a0" /><circle r="70.5" fill="none" stroke={`url(#${id}b)`} strokeWidth="4.5" /><circle r="66.5" fill="none" stroke="#ffeec0" />
        {Array.from({ length: 8 }, (_, i) => {
          const a = i * Math.PI / 4, b = a + Math.PI / 8, x = 82 * Math.cos(a), y = 82 * Math.sin(a)
          return <g key={i}><path d={star(x, y, 5.6)} fill={`url(#${id}b)`} /><circle cx={f1(x)} cy={f1(y)} r="3.2" fill="#b8162c" /><circle cx={f1(x - 1)} cy={f1(y - 1)} r="1" fill="#ffc9c4" /><circle cx={f1(76.3 * Math.cos(b))} cy={f1(76.3 * Math.sin(b))} r="1.7" fill="#ffe3a0" /></g>
        })}
      </svg>
      <Lamp kind={2} at={3.2} />
    </div>
  )
}
