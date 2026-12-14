// The Christmas scene's tree, bottom right of wide screens: a real-looking fir tree in 3D with hundreds of warm
// white lights inside its branches, white and silver baubles, glass balls and paper stars, a glowing star on top
// that slowly turns, and gifts in white, blue and silver. On the widest screens a stag and a grazing fawn made of
// fairy lights and two frosted trees stand beside it. Generic art drawn on canvas.
//
// When the page opens the lights come on like a ceremony: the star ignites with a lens flare, the tree lights up
// from top to bottom, then the reindeer flicker on. After that every bulb twinkles on its own, a spiral of light
// turns round the tree, a cascade runs down it, a spark circles the tree and bursts at the star, and golden dust
// rises. People who ask for less motion get the lit picture, still.
//
// Kept light on purpose: everything that does not move (the ~700 branches with their needles, the lights at the
// back, the ornaments, gifts and reindeer) is painted once into three canvases; each frame only redraws the lights
// on the front of the tree, the star and a few sparks, all copied from small pre-drawn sprites. The lighting-up and
// the reindeer switching on are CSS animations of those still canvases (a moving mask and opacity).
import { useEffect, useRef } from 'react'

// Drawing space: 580 x 720 with the reindeer, or its right-hand part (the tree alone) on narrower screens.
const W = 580, H = 720, TREE_ONLY_X = 228
const TREE = { x: 404, top: 82, base: 648, R: 166 }
const EYE = 440
const STAR = { x: TREE.x, y: 66, R: 27, r: 11 }
const MULTI = ['#ff4040', '#ffc22e', '#3dff86', '#4aa8ff', '#ff66d4']
const LIGHTS = 'warm'   // 'warm' (warm white, as in the reference photo), 'multi' (colours) or 'auto' (one, then the other)

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const sq = (v) => v * v
const unit = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l] }
// a cone, scalloped into tiers like a real fir: each tier starts narrow and spreads out at its foot
const TIER = 52
const radiusAt = (y) => 1.5 + TREE.R * clamp((y - TREE.top) / (TREE.base - TREE.top), 0, 1)
const tierAt = (y) => 0.8 + 0.2 * Math.pow(((y - TREE.top) / TIER) % 1, 0.7)
// a little perspective: seen from mid height, rings below the eye curve down towards the viewer, rings above curve up
const proj = (x, y, z) => [TREE.x + x, y - z * 0.0009 * (EYE - y)]

// ---------------------------------------------------------------- the tree model (built once, the first time it is shown)
function makeBranch(R, y0, th, L, rad) {
  const fx = Math.sin(th), fz = Math.cos(th), px = fz, pz = -fx
  const droop = 0.16 + R() * 0.26
  const at = (s) => [fx * s * L, y0 + L * (droop * s - 0.12 * s * s), fz * s * L]   // dips, then the tip lifts a little
  const hue = 136 + R() * 16, segs = new Map()
  // needles: darker towards the back and the trunk, lighter and yellower at the tips; grouped by colour to draw fast
  const needle = (q, d, len, tip) => {
    const e = [q[0] + d[0] * len, q[1] + d[1] * len, q[2] + d[2] * len]
    const df = clamp((e[2] / (rad + 3) + 1) / 2, 0, 1), rf = clamp(Math.hypot(e[0], e[2]) / (rad + 3), 0, 1)
    const l = Math.round(2 + 21 * (0.2 + 0.8 * df) * (0.22 + 0.78 * rf) + (tip ? 3 : 0))
    const key = tip ? `hsl(${Math.round(hue - 24)},36%,${l}%)` : `hsl(${Math.round(hue)},40%,${l}%)`
    let list = segs.get(key); if (!list) segs.set(key, list = [])
    const a = proj(q[0], q[1], q[2]), b = proj(e[0], e[1], e[2])
    list.push(a[0], a[1], b[0], b[1])
  }
  const twig = (b, d, tl) => {
    for (let u = 0; u <= tl; u += 2.5) {
      const q = [b[0] + d[0] * u, b[1] + d[1] * u, b[2] + d[2] * u], tip = u > tl - 4.5
      for (const ns of [-1, 1]) needle(q, unit(-d[2] * ns * 0.85 + d[0] * 0.5, -0.15 + (R() - 0.5) * 0.9, d[0] * ns * 0.85 + d[2] * 0.5), 3 + R() * 3.4, tip)
    }
  }
  const step = Math.max(0.06, 5.5 / L)
  for (let s = 0.1; s < 0.97; s += step) {
    const b = at(s)
    for (const side of [-1, 1]) {
      const tl = (2.5 + 0.22 * L * (1 - 0.6 * s)) * (0.65 + 0.7 * R())
      twig(b, unit(px * side * 0.8 + fx * 0.6, 0.12 + (R() - 0.5) * 0.6, pz * side * 0.8 + fz * 0.6), tl)
    }
  }
  twig(at(0.94), unit(fx, 0.05, fz), Math.max(5, L * 0.1))

  const lights = [], ornaments = []
  const nL = L < 12 ? (R() < 0.25 ? 1 : 0) : Math.floor(L / 42 + R() * 1.05)
  for (let i = 0; i < nL; i++) {
    const s = 0.45 + R() * 0.55, b = at(s), o = (R() - 0.5) * 0.22 * L
    const q = [b[0] + px * o, b[1] - 1 - R() * 3, b[2] + pz * o]
    const [x, y] = proj(q[0], q[1], q[2]), zn = q[2] / (rad + 3)
    lights.push({ x, y, zn, df: (zn + 1) / 2, ang: Math.atan2(q[0], q[2]), front: zn > 0.3, ph: R() * 6.28, sp: 1.2 + R() * 2.8,
      next: 0, spike: -9, c: MULTI[Math.floor(R() * MULTI.length)], size: 0.85 + R() * 0.35 })
  }
  if (L > 20 && R() < 0.2) {
    const s = 0.86 + R() * 0.12, b = at(s), q = [b[0], b[1] + 3 + R() * 3, b[2]]
    const [x, y] = proj(q[0], q[1], q[2]), zn = q[2] / (rad + 3)
    const kinds = ['white', 'white', 'silver', 'silver', 'glass', 'star', 'star', 'glitter']
    ornaments.push({ x, y, zn, r: 4.4 + R() * 3.2 + (y / H) * 2.6, kind: kinds[Math.floor(R() * kinds.length)], rot: (R() - 0.5) * 0.6,
      front: zn > 0.1, glint: 3 + R() * 6, ph: R() * 6 })
  }
  return { segs, lights, ornaments, z: fz * L * 0.55 }
}

function buildTree() {
  const R = rng(1225), branches = []
  for (let y = TREE.top + 3; y < TREE.base - 4; y += 6.5 + R() * 3.5) {
    const rad = radiusAt(y), tt = (y - TREE.top) / (TREE.base - TREE.top)
    const n = Math.round(5 + tt * 10), off = R() * 6.283
    for (let k = 0; k < n; k++) {
      const th = off + (k + (R() - 0.5) * 0.7) / n * 6.283
      if (R() < 0.06) continue   // a few gaps, so it is not too perfect
      branches.push(makeBranch(R, y + (R() - 0.5) * 3, th, Math.max(4, rad * tierAt(y) * (0.62 + R() * 0.5)), rad))
    }
  }
  branches.sort((a, b) => a.z - b.z)   // drawn back to front
  const frontLights = [], frontOrn = []
  for (const b of branches) {
    for (const l of b.lights) if (l.front) frontLights.push(l)
    for (const o of b.ornaments) if (o.front) frontOrn.push(o)
  }
  return { branches, frontLights, frontOrn }
}

// ---------------------------------------------------------------- the reindeer: shapes, then fairy lights placed over them
const STAG = { ground: 128,
  ell: [[44, 70, 30, 14, -0.04], [20, 68, 13, 14, 0], [67, 66, 12, 14, 0.2], [10, 60, 2.6, 5, -0.4]],
  polys: [[[58, 60], [72, 70], [88, 36], [77, 30]], [[76, 30], [84, 24], [99, 35], [100, 40], [86, 41], [79, 37]], [[79, 28], [71, 19], [82, 25]]],
  lines: [[5, [[17, 76], [13, 100], [19, 127]]], [4.5, [[27, 79], [29, 103], [30, 127]]], [5, [[63, 76], [65, 103], [64, 127]]], [4.5, [[71, 76], [75, 102], [77, 127]]],
    [2.4, [[80, 27], [75, 8], [66, -12], [60, -30]]], [2, [[75, 8], [85, -5]]], [2, [[69, -6], [77, -21]]], [2, [[63, -20], [67, -34]]],
    [2.4, [[85, 26], [89, 6], [86, -14], [89, -31]]], [2, [[89, 6], [97, -3]]], [2, [[87, -10], [95, -21]]]] }
const FAWN = { ground: 124,
  ell: [[40, 70, 26, 12.5, 0.03], [18, 68, 11, 12, 0], [59, 70, 10, 11, 0.3], [8, 61, 2.2, 4.5, -0.4]],
  polys: [[[53, 63], [66, 66], [86, 100], [76, 104]], [[75, 100], [86, 97], [93, 114], [88, 118], [79, 110]], [[78, 99], [68, 92], [80, 96]]],
  lines: [[4.2, [[15, 76], [11, 97], [16, 123]]], [4, [[24, 78], [26, 100], [27, 123]]], [4.2, [[56, 77], [58, 100], [57, 123]]], [4, [[63, 77], [66, 100], [68, 123]]]] }
const DEER = [{ shape: STAG, x: 78, ground: 666, s: 1.45, seed: 11 }, { shape: FAWN, x: 214, ground: 672, s: 1.05, seed: 12 }]

function deerShape(g, sh, wire) {
  const run = (pts) => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)) }
  for (const [x, y, rx, ry, rot] of sh.ell) { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, 6.283); wire ? g.stroke() : g.fill() }
  for (const p of sh.polys) { run(p); g.closePath(); wire ? g.stroke() : g.fill() }
  g.lineCap = 'round'; g.lineJoin = 'round'
  for (const [w, p] of sh.lines) { if (!wire) g.lineWidth = w; run(p); g.stroke() }
}
const placeDeer = (g, d, ppu, ox) => g.setTransform(ppu * d.s, 0, 0, ppu * d.s, ppu * (d.x - ox), ppu * (d.ground - d.shape.ground * d.s))

/** Fairy lights over a reindeer: dense along its outline, sparser inside, and in a row along the antlers. */
function deerLights(d) {
  const S = 3, ox = 10, oy = 40, cw = 120 * S, ch = 180 * S
  const c = document.createElement('canvas'); c.width = cw; c.height = ch
  const g = c.getContext('2d', { willReadFrequently: true }); g.setTransform(S, 0, 0, S, ox * S, oy * S); g.fillStyle = g.strokeStyle = '#fff'
  deerShape(g, d.shape, false)
  const data = g.getImageData(0, 0, cw, ch).data
  const inside = (x, y) => { const px = Math.round((x + ox) * S), py = Math.round((y + oy) * S); return px >= 0 && py >= 0 && px < cw && py < ch && data[(py * cw + px) * 4 + 3] > 120 }
  const R = rng(d.seed), pts = []
  const put = (x, y, edge) => pts.push({ x: d.x + x * d.s, y: d.ground - (d.shape.ground - y) * d.s, edge, next: 0, spike: -9 })
  for (let i = 0; i < 26000; i++) {
    const x = -ox + R() * 120, y = -oy + R() * 180
    if (!inside(x, y)) continue
    const edge = !inside(x + 1.8, y) || !inside(x - 1.8, y) || !inside(x, y + 1.8) || !inside(x, y - 1.8)
    if (R() > (edge ? 0.38 : 0.12)) continue
    put(x, y, edge)
  }
  for (const [w, line] of d.shape.lines) if (w < 3) for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i], n = Math.ceil(Math.hypot(bx - ax, by - ay) / 2.6)
    for (let k = 0; k <= n; k++) put(ax + (bx - ax) * k / n, ay + (by - ay) * k / n, true)
  }
  return pts
}

// ---------------------------------------------------------------- sprites
function sprite(size, draw) { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size); return c }
const radial = (stops) => sprite(64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); for (const [o, c] of stops) r.addColorStop(o, c); g.fillStyle = r; g.fillRect(0, 0, 64, 64) })

let ART = null
/** The model and the sprites, made the first time the tree is shown (not when the page merely loads). */
function art() {
  if (ART) return ART
  const model = buildTree()
  for (const d of DEER) d.pts = deerLights(d)
  const R = rng(5), all = DEER.flatMap((d) => d.pts), sparks = []
  for (let i = 0; i < 80; i++) sparks.push(all[Math.floor(R() * all.length)])
  const BULB_C = {}
  for (const c of MULTI) BULB_C[c] = radial([[0, '#ffffff'], [0.13, c], [0.32, c + '88'], [1, c + '00']])
  ART = { ...model, sparks, BULB_C,
    BULB: radial([[0, 'rgba(255,255,255,1)'], [0.13, 'rgba(255,242,205,1)'], [0.3, 'rgba(255,205,125,.55)'], [1, 'rgba(255,170,80,0)']]),
    HALO: radial([[0, 'rgba(255,190,110,.9)'], [0.4, 'rgba(255,170,90,.3)'], [1, 'rgba(255,150,70,0)']]),
    RAYS: sprite(512, (g, s) => {
      g.translate(s / 2, s / 2); g.globalCompositeOperation = 'lighter'
      for (let i = 0; i < 18; i++) {
        g.rotate(Math.PI * 2 / 18)
        const len = i % 3 === 0 ? 250 : i % 2 ? 160 : 200, wd = i % 3 === 0 ? 9 : 5
        const lg = g.createLinearGradient(0, 0, 0, -len); lg.addColorStop(0, 'rgba(255,246,220,.55)'); lg.addColorStop(1, 'rgba(255,220,160,0)')
        g.fillStyle = lg; g.beginPath(); g.moveTo(-wd, 0); g.lineTo(0, -len); g.lineTo(wd, 0); g.closePath(); g.fill()
      }
    }) }
  return ART
}

// ---------------------------------------------------------------- still pieces
function drawOrnament(g, o, lit) {
  const { x, y, r } = o
  g.strokeStyle = 'rgba(205,210,220,.55)'; g.lineWidth = 0.4; g.beginPath(); g.moveTo(x, y - r - 4); g.lineTo(x, y - r); g.stroke()
  if (o.kind === 'star') { paperStar(g, x, y, r * 1.35, o.rot); return }
  if (o.kind === 'glass') {
    g.fillStyle = 'rgba(200,225,255,.12)'; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill()
    g.strokeStyle = 'rgba(235,245,255,.6)'; g.lineWidth = 0.6; g.stroke()
    if (lit) { g.fillStyle = 'rgba(255,205,130,.85)'; g.beginPath(); g.arc(x + r * 0.25, y + r * 0.3, r * 0.18, 0, 6.283); g.fill() }
  } else {
    const C = { white: ['#ffffff', '#ece8e1', '#8a857c'], silver: ['#ffffff', '#c2c8d1', '#2f3744'], glitter: ['#ffffff', '#d5d9df', '#5d6470'] }[o.kind]
    let gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r); gr.addColorStop(0, C[0]); gr.addColorStop(0.5, C[1]); gr.addColorStop(1, C[2])
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill()
    if (o.kind === 'silver') { g.fillStyle = 'rgba(20,30,50,.4)'; g.beginPath(); g.ellipse(x, y + r * 0.22, r * 0.97, r * 0.26, 0, 0, 6.283); g.fill() }
    if (o.kind === 'glitter') { const R = rng(Math.round(x * 7 + y)); for (let i = 0; i < 26; i++) { const a = R() * 6.28, rr = Math.sqrt(R()) * r * 0.92; g.fillStyle = `rgba(255,255,255,${0.3 + R() * 0.6})`; g.fillRect(x + Math.cos(a) * rr, y + Math.sin(a) * rr, 0.5, 0.5) } }
    if (lit) { gr = g.createRadialGradient(x + r * 0.2, y + r * 0.8, 0, x + r * 0.2, y + r * 0.8, r * 0.8); gr.addColorStop(0, 'rgba(255,190,110,.6)'); gr.addColorStop(1, 'rgba(255,190,110,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill() }
    g.fillStyle = '#b9bec6'; g.fillRect(x - r * 0.25, y - r - 1.3, r * 0.5, 1.6)
  }
  g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.ellipse(x - r * 0.36, y - r * 0.4, r * 0.22, r * 0.13, -0.6, 0, 6.283); g.fill()
}
function paperStar(g, x, y, R, rot) {
  const p = (k) => { const a = rot - Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? R * 0.45 : R; return [x + Math.cos(a) * rr, y + Math.sin(a) * rr] }
  for (let k = 0; k < 10; k++) { const [ax, ay] = p(k), [bx, by] = p(k + 1); g.fillStyle = k % 2 ? '#ffffff' : '#cdc9c2'; g.beginPath(); g.moveTo(x, y); g.lineTo(ax, ay); g.lineTo(bx, by); g.closePath(); g.fill() }
}

const WHITE = { light: '#fbfaf7', dark: '#cfcac1', side: '#a9a399', top: '#ffffff', ribbon: '#c9d2dc', ribbonDark: '#7f8a97' }
const BLUE = { light: '#dbe8f3', dark: '#9fb4c7', side: '#7d93a8', top: '#eef5fb', ribbon: '#ffffff', ribbonDark: '#b8c2cc' }
const SILVER = { light: '#d4d9df', dark: '#8d95a0', side: '#6c7480', top: '#e9edf1', ribbon: '#ffffff', ribbonDark: '#aab3bd' }
const SLATE = { light: '#8ea4bd', dark: '#4d6179', side: '#3b4c60', top: '#a9bdd2', ribbon: '#eef2f6', ribbonDark: '#9aa4b0' }
// [left, ground line, width, height, colours]; the last one stands by the frosted trees (wide screens only)
const GIFTS = [[300, 656, 52, 40, SLATE], [452, 654, 60, 46, WHITE], [360, 668, 64, 34, SILVER], [507, 664, 44, 54, BLUE],
  [336, 688, 46, 30, WHITE], [418, 694, 58, 26, BLUE], [488, 692, 42, 24, SILVER], [36, 698, 34, 24, WHITE]]

/** One gift: a box seen a little from above (front, darker side, lit top) with a ribbon and a bow. */
function drawGift(g, x, gy, w, h, o) {
  const y = gy - h, d = 12, dy = -7
  g.save()
  g.fillStyle = 'rgba(0,8,24,.35)'; g.beginPath(); g.ellipse(x + w / 2 + 4, gy + 1, w * 0.62, 4, 0, 0, 6.283); g.fill()
  let lg = g.createLinearGradient(x, y, x, gy); lg.addColorStop(0, o.light); lg.addColorStop(1, o.dark); g.fillStyle = lg; g.fillRect(x, y, w, h)
  lg = g.createLinearGradient(x + w, y, x + w + d, y); lg.addColorStop(0, o.dark); lg.addColorStop(1, o.side); g.fillStyle = lg
  g.beginPath(); g.moveTo(x + w, y); g.lineTo(x + w + d, y + dy); g.lineTo(x + w + d, gy + dy); g.lineTo(x + w, gy); g.closePath(); g.fill()
  g.fillStyle = o.top; g.beginPath(); g.moveTo(x, y); g.lineTo(x + d, y + dy); g.lineTo(x + w + d, y + dy); g.lineTo(x + w, y); g.closePath(); g.fill()
  const rw = Math.max(4, w * 0.11), rx = x + w / 2 - rw / 2
  lg = g.createLinearGradient(rx, 0, rx + rw, 0); lg.addColorStop(0, o.ribbonDark); lg.addColorStop(0.5, o.ribbon); lg.addColorStop(1, o.ribbonDark)
  g.fillStyle = lg; g.fillRect(rx, y, rw, h); g.fillRect(x, y + h * 0.45, w, rw)
  g.fillStyle = o.ribbon; g.beginPath(); g.moveTo(rx, y); g.lineTo(rx + d, y + dy); g.lineTo(rx + rw + d, y + dy); g.lineTo(rx + rw, y); g.closePath(); g.fill()
  g.fillStyle = o.ribbonDark; g.beginPath(); g.moveTo(x + w, y + h * 0.45); g.lineTo(x + w + d, y + h * 0.45 + dy); g.lineTo(x + w + d, y + h * 0.45 + dy + rw); g.lineTo(x + w, y + h * 0.45 + rw); g.closePath(); g.fill()
  const bs = Math.min(1, w / 55)
  g.translate(x + w / 2 + d * 0.5, y + dy * 0.5); g.scale(bs, bs)
  for (const m of [-1, 1]) {
    lg = g.createLinearGradient(0, -13, 0, 2); lg.addColorStop(0, o.ribbon); lg.addColorStop(1, o.ribbonDark); g.fillStyle = lg
    g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(m * 6, -15, m * 19, -14, m * 16, -3); g.bezierCurveTo(m * 14, 3, m * 6, 2, 0, 0); g.closePath(); g.fill()
  }
  g.fillStyle = o.ribbonDark; g.beginPath(); g.arc(0, -1, 3, 0, 6.283); g.fill()
  g.restore()
}

/** A small frosted white tree on a stand: short white strokes in tiers, lighter towards the viewer. */
function frostTree(g, cx, ground, h, seed) {
  const R = rng(seed), top = ground - h - 10, Rb = h * 0.3
  g.strokeStyle = '#8e97a3'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx, ground - 14); g.lineTo(cx, ground); g.stroke()
  g.fillStyle = '#5d6672'; g.beginPath(); g.ellipse(cx, ground, 9, 2.5, 0, 0, 6.283); g.fill()
  const strokes = []
  for (let i = 0; i < 1500; i++) {
    const t = Math.pow(R(), 0.75), y = top + t * h, tier = (t * 5) % 1, env = Rb * t * (0.68 + 0.32 * tier) + 1.5
    const th = R() * 6.283, rr = env * (0.55 + 0.45 * R()), x = cx + rr * Math.sin(th), z = rr * Math.cos(th)
    const l = Math.round(48 + 44 * ((Math.cos(th) + 1) / 2) * (0.5 + 0.5 * rr / env))
    strokes.push([z, x, y - z * 0.12, Math.sin(th) * 0.8, 0.5, 2.5 + R() * 2.5, l])
  }
  strokes.sort((a, b) => a[0] - b[0])
  g.lineWidth = 1.1; g.lineCap = 'round'
  for (const [, x, y, dx, dy, len, l] of strokes) { g.strokeStyle = `hsl(212,22%,${l}%)`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx * len, y + dy * len); g.stroke() }
}

/** One painting of everything that stands still: unlit (moonlight) or lit (lights on, warm). */
function paintStill(g, A, ppu, ox, wide, lit) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height)
  g.setTransform(ppu, 0, 0, ppu, -ox * ppu, 0)
  // trunk, then a dark core so the branches never show sky through the middle
  g.fillStyle = '#1d140e'; g.fillRect(TREE.x - 7, TREE.base - 26, 14, 40)
  let gr = g.createLinearGradient(TREE.x - TREE.R, 0, TREE.x + TREE.R, 0); gr.addColorStop(0, '#010604'); gr.addColorStop(0.5, '#04110a'); gr.addColorStop(1, '#010604')
  g.fillStyle = gr; g.beginPath(); g.moveTo(TREE.x, TREE.top + 12)
  g.lineTo(TREE.x + TREE.R * 0.72, TREE.base - 16); g.quadraticCurveTo(TREE.x, TREE.base + 6, TREE.x - TREE.R * 0.72, TREE.base - 16); g.closePath(); g.fill()
  // branches back to front; each one's ornaments and (when lit) lights go in with it, so nearer branches cover them
  for (const b of A.branches) {
    g.lineWidth = 0.85; g.lineCap = 'butt'
    for (const [c, l] of b.segs) { g.strokeStyle = c; g.beginPath(); for (let i = 0; i < l.length; i += 4) { g.moveTo(l[i], l[i + 1]); g.lineTo(l[i + 2], l[i + 3]) } g.stroke() }
    for (const o of b.ornaments) if (!o.front) drawOrnament(g, o, lit)
    if (lit) for (const l of b.lights) {
      // every light warms the needles round it; the bulbs at the back are drawn here, the front ones move each frame
      g.globalCompositeOperation = 'lighter'
      g.globalAlpha = 0.06 + 0.08 * l.df; g.drawImage(A.HALO, l.x - 18, l.y - 18, 36, 36)
      if (!l.front) { g.globalAlpha = 0.45 + 0.5 * l.df; g.drawImage(A.BULB, l.x - 4, l.y - 4, 8, 8) }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'
    }
  }
  // baubles on the outside of the tree hang over the needles
  for (const o of A.frontOrn) drawOrnament(g, o, lit)
  if (lit) {
    g.globalCompositeOperation = 'source-atop'
    gr = g.createRadialGradient(TREE.x, 380, 10, TREE.x, 380, 300); gr.addColorStop(0, 'rgba(255,170,80,.12)'); gr.addColorStop(1, 'rgba(255,170,80,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H)
    g.globalCompositeOperation = 'source-over'
  }
  // beside the tree: frosted trees, gifts, the reindeer's wire frames
  if (wide) { frostTree(g, 26, 680, 112, 31); frostTree(g, 62, 684, 86, 32) }
  for (const [x, gy, w, h, o] of [...GIFTS].sort((a, b) => a[1] - b[1])) if (wide || x > TREE_ONLY_X) drawGift(g, x, gy, w, h, o)
  if (wide) {
    g.strokeStyle = 'rgba(215,222,235,.32)'
    for (const d of DEER) { placeDeer(g, d, ppu, ox); g.lineWidth = 0.7 / d.s; deerShape(g, d.shape, true) }
    g.setTransform(ppu, 0, 0, ppu, -ox * ppu, 0)
  }
  g.globalCompositeOperation = 'source-atop'
  if (lit) { gr = g.createRadialGradient(TREE.x, 680, 10, TREE.x, 680, 220); gr.addColorStop(0, 'rgba(255,180,100,.28)'); gr.addColorStop(1, 'rgba(255,180,100,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, H) }
  else { g.fillStyle = 'rgba(3,9,26,.58)'; g.fillRect(0, 0, W, H) }
  g.globalCompositeOperation = 'source-over'
}

/** The reindeer lit: a soft glow of their shape, the fairy lights, and pools of light on the snow under them. */
function paintDeer(g, A, ppu, ox) {
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, g.canvas.width, g.canvas.height)
  g.setTransform(ppu, 0, 0, ppu, -ox * ppu, 0)
  g.globalCompositeOperation = 'lighter'
  for (const [cx, cy, rx] of [[150, 668, 120], [268, 674, 90]]) {
    const gr = g.createRadialGradient(cx, cy, 2, cx, cy, rx); gr.addColorStop(0, 'rgba(255,190,110,.35)'); gr.addColorStop(1, 'rgba(255,190,110,0)')
    g.save(); g.translate(cx, cy); g.scale(1, 0.2); g.translate(-cx, -cy); g.fillStyle = gr; g.fillRect(cx - rx, cy - rx, rx * 2, rx * 2); g.restore()
  }
  g.globalCompositeOperation = 'source-over'
  for (const d of DEER) {
    g.save(); placeDeer(g, d, ppu, ox); g.filter = `blur(${Math.round(5 * ppu)}px)`; g.globalAlpha = 0.4; g.fillStyle = g.strokeStyle = '#ffb45e'; deerShape(g, d.shape, false); g.restore()
  }
  g.setTransform(ppu, 0, 0, ppu, -ox * ppu, 0); g.globalCompositeOperation = 'lighter'
  for (const d of DEER) for (const p of d.pts) { g.globalAlpha = p.edge ? 0.85 : 0.5; g.drawImage(A.BULB, p.x - 3.6, p.y - 3.6, 7.2, 7.2) }
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'
}

/** The star on top: gold facets, slowly turning, the lit side changing as it turns. */
function starBody(g, T, glow) {
  const turn = Math.cos(T * 0.6), lightLeft = Math.sin(T * 0.6) > 0
  g.save(); g.translate(STAR.x, STAR.y); g.scale(0.35 + 0.65 * Math.abs(turn), 1)
  const pt = (k) => { const a = (-90 + k * 36) * Math.PI / 180, rr = k % 2 ? STAR.r : STAR.R; return [Math.cos(a) * rr, Math.sin(a) * rr] }
  for (let k = 0; k < 10; k++) {
    const [ax, ay] = pt(k), [bx, by] = pt(k + 1), bright = (k % 2 === 0) === lightLeft
    const lg = g.createLinearGradient(0, 0, (ax + bx) / 2, (ay + by) / 2)
    if (bright) { lg.addColorStop(0, '#fffdf5'); lg.addColorStop(1, '#f6dc9a') } else { lg.addColorStop(0, '#e2c27a'); lg.addColorStop(1, '#8f6a28') }
    g.fillStyle = lg; g.beginPath(); g.moveTo(0, 0); g.lineTo(ax, ay); g.lineTo(bx, by); g.closePath(); g.fill()
  }
  g.strokeStyle = `rgba(255,248,220,${0.5 + 0.5 * Math.min(glow, 1)})`; g.lineWidth = 1; g.lineJoin = 'round'
  g.beginPath(); for (let k = 0; k <= 10; k++) { const [x, y] = pt(k); k ? g.lineTo(x, y) : g.moveTo(x, y) } g.stroke()
  g.restore()
}

// ---------------------------------------------------------------- the scene: paints the still canvases, then runs the light
function startScene(el, reduced) {
  const [cDark, cLit, cDeer, cFront] = el.querySelectorAll('canvas')
  const g = cFront.getContext('2d')
  const R = rng(77), dust = []
  let A = null, ppu = 0, ox = 0, wide = false, t0 = 0, started = false, comet = null, nextComet = 7, burst = -9, raf = 0, timer = 0, painted = '', tick = 0, lastT = 0

  function paint() {
    const cw = el.clientWidth, ch = el.clientHeight, dpr = Math.min(1.5, devicePixelRatio || 1)
    if (!cw || !ch || painted === `${cw}x${ch}@${dpr}`) return   // hidden on this screen size, or already painted at this size
    painted = `${cw}x${ch}@${dpr}`
    A = A || art()
    wide = cw / ch > 0.6
    ox = wide ? 0 : TREE_ONLY_X
    ppu = (cw * dpr) / (wide ? W : W - TREE_ONLY_X)
    for (const c of [cDark, cLit, cDeer, cFront]) { c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr) }
    paintStill(cDark.getContext('2d'), A, ppu, ox, wide, false)
    paintStill(cLit.getContext('2d'), A, ppu, ox, wide, true)
    const gd = cDeer.getContext('2d')
    if (wide) paintDeer(gd, A, ppu, ox); else { gd.setTransform(1, 0, 0, 1, 0, 0); gd.clearRect(0, 0, cDeer.width, cDeer.height) }
    if (!started) {
      // the lighting ceremony starts once the tree is there to light
      started = true; t0 = performance.now()
      for (const l of A.frontLights) { l.next = 5 + R() * 8; l.spike = -9 }
      for (const p of A.sparks) { p.next = 5 + R() * 6; p.spike = -9 }
      el.classList.add(reduced ? 'still' : 'on')
      if (!reduced) raf = requestAnimationFrame(loop); else frame(0)
    } else if (reduced) frame(0)
  }

  function frame(now) {
    const T = reduced ? 30 : (now - t0) / 1000, dt = clamp(T - lastT, 0, 0.1)
    lastT = T
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cFront.width, cFront.height)
    g.setTransform(ppu, 0, 0, ppu, -ox * ppu, 0)
    const cyc = T % 20
    const m = LIGHTS === 'warm' ? 0 : LIGHTS === 'multi' ? 1 : smooth(10, 12, T % 30) - smooth(22, 24, T % 30)
    const spiral = smooth(5, 6, cyc) - smooth(10, 11, cyc)
    const cascade = smooth(13, 13.5, cyc) - smooth(16, 16.5, cyc), cy = TREE.top - 60 + (cyc - 13) / 3 * (TREE.base - TREE.top + 120)
    const treeOn = smooth(1, 4, T), deerOn = wide ? smooth(4.2, 5.6, T) : 0, starOn = smooth(0.3, 1, T)
    const starGlow = starOn * (0.85 + 0.15 * Math.sin(T * 1.7)) + Math.exp(-(T - burst) * 2.5) * 1.2 + Math.exp(-Math.abs(T - 0.75) * 4) * starOn * 0.8
    const { BULB, HALO, RAYS, BULB_C } = A

    g.globalCompositeOperation = 'lighter'
    // a warm pool of light on the snow
    let gr = g.createRadialGradient(TREE.x, 668, 4, TREE.x, 668, 230); gr.addColorStop(0, `rgba(255,195,115,${0.3 * treeOn})`); gr.addColorStop(1, 'rgba(255,195,115,0)')
    g.save(); g.translate(0, 668); g.scale(1, 0.2); g.fillStyle = gr; g.fillRect(TREE.x - 230, -230, 460, 460); g.restore()

    // star rays behind the star
    g.save(); g.translate(STAR.x, STAR.y)
    g.globalAlpha = clamp(0.3 * starGlow, 0, 1); g.rotate(T * 0.12); g.drawImage(RAYS, -150, -150, 300, 300)
    g.rotate(-T * 0.27); g.globalAlpha = clamp(0.2 * starGlow, 0, 1); g.drawImage(RAYS, -105, -105, 210, 210)
    g.restore()
    g.globalAlpha = clamp(0.7 * starGlow, 0, 1); g.drawImage(HALO, STAR.x - 70, STAR.y - 70, 140, 140)

    // the lights on the front of the tree: each comes on as the light-up passes it, then twinkles on its own
    for (const l of A.frontLights) {
      const on = 1 + 2 * (l.y / H + 0.125) + l.ph * 0.015
      if (T < on) continue
      if (T > l.next) { l.spike = T; l.next = T + 2 + R() * 9 }
      const flick = 0.75 + 0.25 * Math.sin(T * l.sp + l.ph) + Math.exp(-(T - l.spike) * 7) * 1.2
      const sp = spiral * Math.pow(Math.max(0, Math.cos(l.ang + l.y * 0.045 - T * 2.6)), 6) * 1.6
      const cs = cascade * Math.exp(-sq((l.y - cy) / 40)) * 1.4
      const I = (1 + 1.3 * Math.exp(-(T - on) * 6)) * (flick + sp + cs) * (0.55 + 0.45 * l.df)
      const s = (4.5 + 4.5 * Math.min(I, 1.8)) * l.size
      if (m < 1) { g.globalAlpha = clamp(0.85 * I * (1 - m), 0, 1); g.drawImage(BULB, l.x - s / 2, l.y - s / 2, s, s) }
      if (m > 0) { g.globalAlpha = clamp(0.85 * I * m, 0, 1); g.drawImage(BULB_C[l.c], l.x - s / 2, l.y - s / 2, s, s) }
    }

    // the star itself and its cinematic horizontal flare
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.35 + 0.65 * starOn; starBody(g, T, starGlow); g.globalCompositeOperation = 'lighter'
    const fl = clamp(starGlow, 0, 1.6)
    gr = g.createLinearGradient(STAR.x - 180, 0, STAR.x + 180, 0)
    gr.addColorStop(0, 'rgba(120,180,255,0)'); gr.addColorStop(0.35, `rgba(170,210,255,${0.25 * fl})`); gr.addColorStop(0.5, `rgba(255,248,225,${0.85 * fl})`); gr.addColorStop(0.65, `rgba(170,210,255,${0.25 * fl})`); gr.addColorStop(1, 'rgba(120,180,255,0)')
    g.globalAlpha = 1; g.fillStyle = gr; g.fillRect(STAR.x - 180, STAR.y - 1.2, 360, 2.4)
    g.globalAlpha = clamp(0.6 * fl, 0, 1); g.drawImage(BULB, STAR.x - 18, STAR.y - 18, 36, 36)

    // glints running over the baubles
    for (const o of A.frontOrn) {
      if (T < 1 + 2 * (o.y / H + 0.125)) continue
      const gp = ((T + o.ph) % o.glint) - 0.2, gl = Math.exp(-gp * gp * 40) * treeOn
      if (gl < 0.02) continue
      const gs = o.r * 2.4, gx = o.x - o.r * 0.36, gy = o.y - o.r * 0.4
      g.globalAlpha = gl; g.fillStyle = '#fff'; g.fillRect(gx - gs, gy - 0.3, gs * 2, 0.6); g.fillRect(gx - 0.3, gy - gs, 0.6, gs * 2); g.drawImage(BULB, gx - 5, gy - 5, 10, 10)
    }

    // the reindeer twinkle
    if (deerOn > 0) for (const p of A.sparks) {
      if (T > p.next) { p.spike = T; p.next = T + 1.5 + R() * 6 }
      const k = Math.exp(-(T - p.spike) * 5)
      if (k < 0.03) continue
      g.globalAlpha = clamp(deerOn * k, 0, 1); g.drawImage(BULB, p.x - 6, p.y - 6, 12, 12)
    }

    if (!reduced) {
      // golden dust rising from the tree
      if (T > 3 && dust.length < 55) { const y = 100 + R() * 530, hw = radiusAt(y) * 0.95; dust.push({ x: TREE.x + (R() * 2 - 1) * hw, y, vy: 8 + R() * 16, life: 0, max: 3 + R() * 4, s: 2 + R() * 3, ph: R() * 6 }) }
      for (let i = dust.length - 1; i >= 0; i--) {
        const p = dust[i]; p.life += dt; p.y -= p.vy * dt; p.x += Math.sin(T * 1.3 + p.ph) * 9 * dt
        if (p.life > p.max) { dust.splice(i, 1); continue }
        g.globalAlpha = Math.sin(Math.PI * p.life / p.max) * (0.5 + 0.5 * Math.sin(T * 6 + p.ph)); g.drawImage(BULB, p.x - p.s / 2, p.y - p.s / 2, p.s, p.s)
      }
      // the comet: spirals round the tree from the gifts to the star, behind it and in front, then bursts there
      if (!comet && T > nextComet) comet = { start: T, trail: [] }
      if (comet) {
        const s = (T - comet.start) / 3.6
        if (s >= 1) { comet = null; burst = T; nextComet = T + 10 + R() * 5 }
        else {
          const y = 640 - smooth(0, 1, s) * (640 - STAR.y), ang = s * Math.PI * 8, hw = radiusAt(y) * 1.08 + 6
          const [x, yy] = proj(Math.sin(ang) * hw, y, Math.cos(ang) * hw), depth = Math.cos(ang)
          comet.trail.push({ x, y: yy, t: T, depth }); comet.trail = comet.trail.filter((p) => T - p.t < 0.8)
          for (const p of comet.trail) { const k = 1 - (T - p.t) / 0.8, sz = (4 + 12 * k) * (p.depth > 0 ? 1 : 0.6); g.globalAlpha = k * (p.depth > 0 ? 0.8 : 0.25); g.drawImage(BULB, p.x - sz / 2, p.y - sz / 2, sz, sz) }
          const hs = depth > 0 ? 36 : 18; g.globalAlpha = depth > 0 ? 1 : 0.3; g.drawImage(BULB, x - hs / 2, yy - hs / 2, hs, hs)
        }
      }
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'
  }

  // twinkling needs no more than 30 pictures a second: full speed only for the lighting-up and the comet
  function loop(now) {
    if (ppu && !document.hidden && (++tick % 2 === 0 || comet || now - t0 < 6000)) frame(now)
    raf = requestAnimationFrame(loop)
  }

  // paint once the page itself is on screen, and again when the size changes (after resizing settles: painting the
  // tree takes a moment). The observer also reports the first size, which starts it all.
  const observer = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(paint, 180) })
  observer.observe(el)
  return () => { cancelAnimationFrame(raf); clearTimeout(timer); observer.disconnect(); el.classList.remove('on', 'still') }
}

export function ChristmasTree({ reduced }) {
  const ref = useRef(null)
  useEffect(() => startScene(ref.current, reduced), [reduced])
  return (
    <div ref={ref} className="festive-tree" aria-hidden="true">
      <canvas className="festive-tree-dark" />
      <canvas className="festive-tree-lit" />
      <canvas className="festive-tree-deer" />
      <canvas />
    </div>
  )
}
