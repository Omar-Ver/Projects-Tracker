// The red satin ribbon of the Christmas look, drawn on a canvas: a bow with two long tails that stream away, turn over
// and come back, a sprig of holly behind it and gold sparkles around it.
// The tails are shapes, not pictures. Each has two edges, and every point of an edge follows its own sum of eight waves
// (motion.json), so the movement is one loop of 3.75 seconds without a seam. Two more lines per tail say where the
// cloth turns over and shows its dark back. The bow, the leaves and the berries are SVG drawings in this folder; they
// are drawn once for the size they are needed in, and only copied after that.
import MOTION from './motion.json'

const files = import.meta.glob('./*.svg', { query: '?raw', import: 'default', eager: true })
const ART = Object.fromEntries(Object.entries(files).map(([path, svg]) => [path.slice(2, -4), { svg, box: svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number) }]))

const { T, KH, NU, NL, C, F, LIGHT, STARS, born } = MOTION
export const LOOP = 3750            // one round, in milliseconds
const STILL = 25.4                  // the moment to show when nothing may move

// ------------------------------------------------------------------ the two tails
const WAVES = Float64Array.from(C.flat()), NB = 2 * KH + 1, basis = new Float64Array(NB), P = new Float64Array(C.length)
/** Puts every edge point where it belongs at moment t. */
function pose(t) {
  const w = (2 * Math.PI * t) / T
  basis[0] = 1
  for (let k = 1; k <= KH; k++) { basis[2 * k - 1] = Math.cos(k * w); basis[2 * k] = Math.sin(k * w) }
  for (let q = 0, i = 0; q < P.length; q++) { let s = 0; for (let n = 0; n < NB; n++) s += WAVES[i++] * basis[n]; P[q] = s }
}

const A = 0, B = 2                  // the two edges
const TAILS = [
  { o: 0, N: NU, first: [2.15, 3.05, 4.3, 5.45], fade: (a) => 1 - (1 - Math.min(1, a / 3.6)) ** 2 },
  { o: NU * 4, N: NL, first: [2.3, 3.3, 4.95, 6.05], fade: (a) => Math.min(1, a / 4.5) ** 1.3 },
].map((tail, k) => ({ ...tail, M: tail.N, E: tail.N - 1, F: F[k], born: born[k], light: LIGHT[k] }))

// point and direction of an edge at place s, counted in sections from the knot: [x, y, dx, dy]
const node = (T0, e, i, c) => { const { o, M: N } = T0; return i < 0 ? 2 * P[o + e + c] - P[o + 4 + e + c] : i > N - 1 ? 2 * P[o + (N - 1) * 4 + e + c] - P[o + (N - 2) * 4 + e + c] : P[o + i * 4 + e + c] }
function at(T0, e, s) {
  const i = Math.max(0, Math.min(T0.M - 2, Math.floor(s))), t = Math.min(1, s - i), over = s - i - t, t2 = t * t, t3 = t2 * t, r = [0, 0, 0, 0]
  for (let c = 0; c < 2; c++) {
    const p1 = node(T0, e, i, c), p2 = node(T0, e, i + 1, c), m1 = (p2 - node(T0, e, i - 1, c)) / 2, m2 = (node(T0, e, i + 2, c) - p1) / 2
    r[c + 2] = (6 * t2 - 6 * t) * p1 + (3 * t2 - 4 * t + 1) * m1 + (6 * t - 6 * t2) * p2 + (3 * t2 - 2 * t) * m2
    r[c] = (2 * t3 - 3 * t2 + 1) * p1 + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * p2 + (t3 - t2) * m2 + over * r[c + 2]
  }
  return r
}
const middle = (T0, s) => { const a = at(T0, A, s), b = at(T0, B, s); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }
/** Walks along an edge from place s0 to s1. */
function along(x, T0, e, s0, s1) {
  const up = s1 > s0
  let u = s0, a = at(T0, e, u)
  while (up ? u < s1 - 1e-6 : u > s1 + 1e-6) {
    const v = up ? Math.min(s1, Math.floor(u + 1e-6) + 1) : Math.max(s1, Math.ceil(u - 1e-6) - 1), z = at(T0, e, v), h = (v - u) / 3
    x.bezierCurveTo(a[0] + a[2] * h, a[1] + a[3] * h, z[0] - z[2] * h, z[1] - z[3] * h, z[0], z[1])
    a = z; u = v
  }
}
/** A stretch of ribbon from s0 to s1; one that reaches the tip ends in its fork. */
function stretch(x, T0, s0, s1) {
  const e = Math.min(s1, T0.E), a = at(T0, A, s0)
  x.beginPath()
  if (s0 === 0) { x.moveTo(HEART[0], HEART[1]); x.lineTo(a[0], a[1]) } else x.moveTo(a[0], a[1])   // it comes out from under the knot
  along(x, T0, A, s0, e)
  if (e === T0.E) { const n = middle(T0, T0.E - 1.25); x.lineTo(n[0], n[1]) }
  const b = at(T0, B, e)
  x.lineTo(b[0], b[1]); along(x, T0, B, e, s0); x.closePath()
}
/** The line where the cloth turns over, from edge B at sb to edge A at sa: it leaves and arrives along the edges. */
function fold(x, T0, sa, sb, back) {
  const a = at(T0, A, sa), b = at(T0, B, sb), dx = a[0] - b[0], dy = a[1] - b[1], d = Math.hypot(dx, dy)
  const na = Math.hypot(a[2], a[3]) || 1, nb = Math.hypot(b[2], b[3]) || 1, slant = Math.min(1, Math.abs(sa - sb) / 0.6), k = d * 0.9 * slant * (sa >= sb ? 1 : -1), q = 1 - slant
  const bx = b[0] + (k * b[2] / nb + q * dx) / 3, by = b[1] + (k * b[3] / nb + q * dy) / 3, ax = a[0] - (k * a[2] / na + q * dx) / 3, ay = a[1] - (k * a[3] / na + q * dy) / 3
  if (back) x.bezierCurveTo(ax, ay, bx, by, b[0], b[1]); else x.bezierCurveTo(bx, by, ax, ay, a[0], a[1])
}

const RED = [177, 27, 30], SHINE = [238, 28, 54], WORN = [140, 26, 28], BACK = '#691918'
const mix = (a, b, q) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * q)).join(',')})`
const EASE = [0, 0.2, 0.4, 0.6, 0.8, 1], ease = (u) => u * u * (3 - 2 * u)
/** A colour that runs along the ribbon from place s0 to s1, straight across the cloth. */
function run(x, T0, s0, s1, from, to) {
  const sm = (s0 + s1) / 2, a = at(T0, A, sm), b = at(T0, B, sm), p0 = middle(T0, s0), p1 = middle(T0, s1), px = (a[0] + b[0]) / 2, py = (a[1] + b[1]) / 2
  let nx = b[1] - a[1], ny = a[0] - b[0], n = Math.hypot(nx, ny)
  if (n < 2) { nx = p1[0] - p0[0]; ny = p1[1] - p0[1]; n = Math.hypot(nx, ny) || 1 }
  if (nx * (p1[0] - p0[0]) + ny * (p1[1] - p0[1]) < 0) n = -n
  nx /= n; ny /= n
  const d0 = Math.min(-0.5, (p0[0] - px) * nx + (p0[1] - py) * ny), d1 = Math.max(0.5, (p1[0] - px) * nx + (p1[1] - py) * ny)
  const g = x.createLinearGradient(px + nx * d0, py + ny * d0, px + nx * d1, py + ny * d1)
  for (const u of EASE) g.addColorStop(u, mix(from, to, ease(u)))
  return g
}
/** Satin light: the cloth brightens from s0 to s1, stays bright to s2 and is itself again at s3. */
function shine(x, T0, [s0, s1, s2, s3], q, worn = 0) {
  const bright = RED.map((v, i) => v + (SHINE[i] - v) * q), after = RED.map((v, i) => v + (WORN[i] - v) * worn), mid = (s1 + s2) / 2
  if (q > 0) { x.fillStyle = run(x, T0, s0, s1, RED, bright); stretch(x, T0, s0, Math.min(T0.E, mid + 0.1)); x.fill() }
  if (mid < T0.E) { x.fillStyle = run(x, T0, s2, s3, bright, after); stretch(x, T0, mid, worn ? T0.E : s3); x.fill() }
}

/** Value of a table [[moment, …numbers]] at moment t, or nothing outside it. */
function table(rows, t) {
  if (t < rows[0][0] || t > rows[rows.length - 1][0]) return null
  let i = 0; while (i < rows.length - 2 && t > rows[i + 1][0]) i++
  const a = rows[i], b = rows[i + 1], u = (t - a[0]) / (b[0] - a[0])
  return a.slice(1).map((v, k) => v + (b[k + 1] - v) * u)
}
/** Where the cloth turns over at this moment: [a1, b1, a2, b2], and how long ago the fold came out of the knot. */
function folds(T0, t) {
  const age = (t - T0.born + T) % T, i = Math.min(T0.F[0].length - 2, Math.floor(age / 2)), u = age / 2 - i
  return [T0.F.map((v) => { const p0 = v[Math.max(0, i - 1)], p1 = v[i], p2 = v[i + 1], p3 = v[Math.min(v.length - 1, i + 2)]; return p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0))) }), age]
}

/** One tail, in the colours of full light. */
function tail(x, whole, t, upto) {
  const T0 = upto ? { ...whole, N: upto + 1, E: upto } : whole, { E } = T0, [[a1, b1, a2, b2], age] = folds(T0, t), light = table(T0.light, t)
  x.fillStyle = mix(RED, RED, 0); stretch(x, T0, 0, E); x.fill()
  shine(x, T0, T0.first, 1)
  // what lies past the bottom of the fork may only colour the two points, not the gap between them
  const inFork = (s) => s > E - 1.6
  if (light && !upto && (light[4] > 0 || light[5] > 0)) {
    x.save(); stretch(x, T0, 0, E); x.clip(); shine(x, T0, light, light[4], light[5]); x.restore()
  }
  if (a1 >= E && b1 >= E) return
  const out = a2 >= E || b2 >= E, clip = !out && (inFork(a2) || inFork(b2)) || inFork(a1) || inFork(b1), ea = Math.min(a1, E), eb = Math.min(b1, E)
  if (clip) { x.save(); stretch(x, T0, 0, E); x.clip() }
  const s = at(T0, B, eb)
  x.beginPath(); x.moveTo(s[0], s[1]); fold(x, T0, ea, eb)
  if (out) { along(x, T0, A, ea, E); const n = middle(T0, E - 1.25), b = at(T0, B, E); x.lineTo(n[0], n[1]); x.lineTo(b[0], b[1]); along(x, T0, B, E, eb) }
  else { along(x, T0, A, ea, Math.max(ea, a2)); fold(x, T0, a2, b2, true); along(x, T0, B, b2, Math.min(eb, b2)) }
  x.closePath(); x.globalAlpha = T0.fade(age); x.fillStyle = BACK; x.fill()
  x.globalAlpha = 1
  if (clip) x.restore()
}

// ------------------------------------------------------------------ the holly and the sparkles
const HEART = [442, 108], START = [436, 117]   // the middle of the knot, and where the tails come out of it
// how far each leaf rocks around its stem: [moment, degrees]
const ROCK = {
  'leaf-1': [456, 66, [0, 0, 9, -1.9, 16, -3, 28, -3.5, 34, -2.7, 40, -2.4, 44, -0.9]],
  'leaf-2': [466, 66, [0, 0, 7, 0.5, 16, 0.6, 21, 1.2, 30, -0.7, 37, -0.75, 43, 0]],
  'leaf-3': [498, 48, [0, -0.3, 9, -1, 12, -1.2, 18, -2.2, 30, -2.5, 36, -1.1, 41, -1.3]],
  'leaf-4': [478, 72, [0, 0.2, 9, 2.25, 14, 0.2, 21, -1.5, 32, -1.75, 34, -1.7, 40, -0.5]],
  'leaf-5': [450, 98, [0, 0, 11, 0.6, 24, -0.6, 35, 0.5]],
  'leaf-6': [454, 100, [0, 0, 9, 0.7, 14, 0.5, 24, 2.1, 28, 2.4, 34, 1.5, 42, 0.3]],
  'leaf-7': [500, 112, [0, 0, 7, 3.2, 14, 5.6, 17, 5.8, 26, 5.2, 34, 3, 43, -0.7]],
}
ROCK['leaf-2-edge'] = ROCK['leaf-2']   // the lit edge of leaf 2 that lies over a berry
/** A smooth closed curve through [moment, value, moment, value, …]. */
function round(keys, t) {
  const n = keys.length / 2, X = (i) => keys[((i + n) % n) * 2] + Math.floor(i / n) * T, Y = (i) => keys[((i + n) % n) * 2 + 1]
  let i = n - 1; while (i > 0 && keys[i * 2] > t) i--
  const h = X(i + 1) - X(i), u = (t - X(i)) / h, m1 = (Y(i + 1) - Y(i - 1)) / (X(i + 1) - X(i - 1)) * h, m2 = (Y(i + 2) - Y(i)) / (X(i + 2) - X(i)) * h, u2 = u * u, u3 = u2 * u
  return (2 * u3 - 3 * u2 + 1) * Y(i) + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * Y(i + 1) + (u3 - u2) * m2
}
// sparkles (STARS in motion.json): x, y and its twinkles, each a row of moment and half height
const GOLD = [[0, 104, 97, 69], [92, 122, 113, 77], [176, 158, 141, 96], [228, 188, 163, 108], [300, 212, 182, 120], [383, 236, 202, 137], [586, 246, 209, 141]]
const STAR_COLOURS = STARS.map(([x]) => mix(table(GOLD, x), [0, 0, 0], 0))
const diamond = (x, cx, cy, w, h, k) => { x.moveTo(cx, cy - h); for (const [a, b] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const px = a ? a : b > 0 ? 1 : -1, py = b ? b : a > 0 ? -1 : 1; x.quadraticCurveTo(cx + px * w * k, cy + py * h * k, cx + a * w, cy + b * h) } }
function stars(x, t) {
  STARS.forEach(([cx, cy, twinkles], i) => {
    let h = 0
    for (const row of twinkles) for (const m of [t, t - T]) if (m > row[0] && m < row[row.length - 2]) { let n = 0; while (m > row[n + 2]) n += 2; h = row[n + 1] + (row[n + 3] - row[n + 1]) * ease((m - row[n]) / (row[n + 2] - row[n])) }
    if (h < 0.4) return
    // a small diamond; a big one also has four long thin points
    const w = h * 0.8, body = Math.min(1, 4.7 / h)
    x.globalAlpha = Math.min(1, 0.25 + h / 6); x.fillStyle = STAR_COLOURS[i]; x.beginPath()
    diamond(x, cx, cy, h * body, h * body * 1.12, 0.42)
    if (body < 1) diamond(x, cx, cy, w, h, 0.12)
    x.fill()
  })
  x.globalAlpha = 1
}
/** The picture gets darker towards the left: one veil over both tails. */
function veil(x) {
  const g = x.createLinearGradient(100, 0, 420, 0)
  for (const [at0, q] of [[100, 0.45], [155, 0.35], [200, 0.235], [240, 0.185], [280, 0.135], [320, 0.088], [360, 0.045], [412, 0]]) g.addColorStop((at0 - 100) / 320, `rgba(22,28,25,${q})`)
  x.globalCompositeOperation = 'source-atop'; x.fillStyle = g; x.fillRect(-200, -200, 612, 700); x.globalCompositeOperation = 'source-over'
}

/** Warm light behind the holly, and a little of it at the lower right leaves. */
function glow(x) {
  for (const [cx, cy, r, sx, sy, steps] of [[464, 56, 98, 0.86, 0.8, [[0, 0.2], [0.5, 0.135], [0.78, 0.075], [1, 0]]], [510, 91, 22, 1, 1, [[0, 0.08], [1, 0]]]]) {
    x.save(); x.translate(cx, cy); x.scale(sx, sy)
    const g = x.createRadialGradient(0, 0, 0, 0, 0, r)
    for (const [u, q] of steps) g.addColorStop(u, `rgba(255,184,112,${q})`)
    x.fillStyle = g; x.fillRect(-r, -r, 2 * r, 2 * r); x.restore()
  }
}

// ------------------------------------------------------------------ the arrangements
const holly = (names) => names.map((art) => ({ art }))
const upright = (names) => names.map((art) => ({ art, turn: -32 }))
export const SCENES = {
  // the whole picture, at the right of a cover of any size
  cover: {
    place: (w, h) => { const k = (h * 0.82) / 174; return [k, w - 563 * k, h * 0.08] },
    parts: [{ glow: true }, ...holly(['leaf-3', 'leaf-2', 'leaf-4', 'leaf-1', 'berries']), { tail: 0 }, { tail: 1 }, { veil: true }, { stars: true }, ...holly(['leaf-7', 'twigs', 'bow', 'leaf-6', 'leaf-5', 'leaf-2-edge', 'berry-front', 'knot'])],
  },
  // the bow alone, upright: on the garlands, where its laces are tied into the pine (Laces in ChristmasCozy.jsx)
  garland: {
    still: true,
    place: (w, h) => { const k = w / 560; return [k, w / 2 - HEART[0] * k, h * 0.62 - HEART[1] * k] },
    shadow: 1,
    parts: upright(['bow', 'knot']),
  },
  // and with two short tails that hang down: on the wreath
  wreath: {
    still: true,
    place: (w, h) => { const k = w / 170; return [k, w / 2 - HEART[0] * k, h * 0.36 - HEART[1] * k] },
    shadow: 1,
    parts: [{ tail: 0, upto: 7, hangs: true, lean: -52 }, { tail: 0, upto: 7, hangs: true, lean: -46, mirror: true, later: 17 }, ...upright(['bow', 'knot'])],
  },
}

// ------------------------------------------------------------------ on the page
const DATA = (name, w, h) => `data:image/svg+xml,${encodeURIComponent(ART[name].svg.replace('<svg ', `<svg width="${w}" height="${h}" `))}`
const picture = async (name, w, h) => { const i = new Image(); i.src = DATA(name, w, h); await i.decode(); return i }
const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c }

/** Draws the SVG pieces of an arrangement for this size. Pieces that do not move are put together, exactly on the screen's pixels. */
async function bake(scene, [k, ox, oy], sharp) {
  const out = []
  for (const part of scene.parts) {
    if (!part.art) { out.push(part); continue }
    if (!ART[part.art]) continue
    const [bx, by, bw, bh] = ART[part.art].box, moves = ROCK[part.art] && !part.turn
    const zoom = k * (moves ? sharp : 1), w = Math.ceil(bw * zoom), h = Math.ceil(bh * zoom), img = await picture(part.art, w, h).catch(() => null)
    if (!img) continue                // better a ribbon without one leaf than none
    if (moves) { const c = sheet(w, h); c.getContext('2d').drawImage(img, 0, 0, w, h); out.push({ leaf: ROCK[part.art], c, box: [bx, by, w / zoom, h / zoom] }); continue }
    let last = out[out.length - 1]
    if (!last || !last.still) out.push(last = { still: [] })
    last.still.push({ img, box: [bx, by, w / zoom, h / zoom], turn: part.turn || 0 })
  }
  for (const p of out) if (p.still) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    const spots = p.still.map(({ img, box: [bx, by, bw, bh], turn }) => { const m = new DOMMatrix().translate(ox, oy).scale(k).translate(HEART[0], HEART[1]).rotate(turn).translate(-HEART[0], -HEART[1]); for (const [cx, cy] of [[bx, by], [bx + bw, by], [bx, by + bh], [bx + bw, by + bh]]) { const q = m.transformPoint({ x: cx, y: cy }); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y) } return [img, m, bx, by, bw, bh] })
    const rim = scene.shadow ? Math.ceil(12 * k) : 0; x0 -= rim; y0 -= rim; x1 += rim; y1 += rim
    p.x = Math.floor(x0); p.y = Math.floor(y0); p.c = sheet(Math.ceil(x1) - p.x, Math.ceil(y1) - p.y)
    const c = p.c.getContext('2d')
    if (scene.shadow) { c.shadowColor = 'rgba(0,0,0,.5)'; c.shadowBlur = 7 * k; c.shadowOffsetY = 3 * k }
    for (const [img, m, ...box] of spots) { c.setTransform(new DOMMatrix().translate(-p.x, -p.y).multiply(m)); c.drawImage(img, ...box) }
    delete p.still
  }
  return out
}

/** One moment of an arrangement. */
function paint(x, parts, [k, ox, oy], t) {
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, x.canvas.width, x.canvas.height)
  for (const p of parts) {
    if (p.c && !p.leaf) { x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(p.c, p.x, p.y); continue }
    x.setTransform(k, 0, 0, k, ox, oy)
    if (p.leaf) { const [cx, cy, keys] = p.leaf; x.translate(cx, cy); x.rotate((round(keys, t) * Math.PI) / 180); x.translate(-cx, -cy); x.drawImage(p.c, ...p.box) }
    else if (p.stars) stars(x, t)
    else if (p.veil) veil(x)
    else if (p.glow) glow(x)
    else {
      if (p.mirror) { x.translate(HEART[0], 0); x.scale(-1, 1); x.translate(-HEART[0], 0) }
      if (p.lean) { const [sx, sy] = p.hangs ? START : HEART; x.translate(HEART[0], HEART[1]); x.rotate((p.lean * Math.PI) / 180); x.translate(-sx, -sy) }
      const m = (t + (p.later || 0)) % T
      pose(m); tail(x, TAILS[p.tail], m, p.upto)
    }
  }
}

// one clock for every ribbon on the page
const live = new Set()
let ticking = 0, last = 0
const tick = (now) => {
  ticking = live.size ? requestAnimationFrame(tick) : 0
  if (now - last < 12) return       // 60 pictures a second are enough, also on a faster screen
  last = now
  const t = ((now % LOOP) / LOOP) * T
  for (const draw of live) draw(t)
}

/** Keeps a ribbon on this canvas: moving while it can be seen, still for people who asked for less movement. Gives back how to stop it. */
export function runRibbon(canvas, name) {
  const scene = SCENES[name], x = canvas.getContext('2d'), calm = window.matchMedia('(prefers-reduced-motion: reduce)')
  const rests = () => scene.still || calm.matches   // only the big ribbon on the cover moves
  let parts = null, where = null, seen = false, gone = false, wait = 0, round0 = 0
  const draw = (t) => parts && paint(x, parts, where, t)
  const mode = () => { if (seen && !rests() && parts) { live.add(draw); if (!ticking) ticking = requestAnimationFrame(tick) } else { live.delete(draw); if (rests()) draw(STILL) } }
  const fit = async () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = canvas.offsetWidth, h = canvas.offsetHeight, mine = ++round0
    if (!w || !h) return
    const W = Math.round(w * dpr), H = Math.round(h * dpr)
    if (parts && canvas.width === W && canvas.height === H) return
    const next = scene.place(W, H), made = await bake(scene, next, dpr < 1.5 ? 2 : 1)
    if (gone || mine !== round0) return
    canvas.width = W; canvas.height = H; parts = made; where = next; draw(rests() ? STILL : ((performance.now() % LOOP) / LOOP) * T); mode()
  }
  const again = () => { clearTimeout(wait); wait = setTimeout(fit, parts ? 150 : 0) }
  const size = new ResizeObserver(again), view = new IntersectionObserver(([e]) => { seen = e.isIntersecting; mode() }, { rootMargin: '80px' })
  window.addEventListener('resize', again)   // zooming changes the sharpness, not the size
  size.observe(canvas); view.observe(canvas); calm.addEventListener('change', mode)
  return () => { gone = true; clearTimeout(wait); live.delete(draw); window.removeEventListener('resize', again); size.disconnect(); view.disconnect(); calm.removeEventListener('change', mode) }
}

/** For checking: one moment at any size. */
export async function stillRibbon(canvas, name, t, where) { const parts = await bake(SCENES[name], where, 2); paint(canvas.getContext('2d'), parts, where, t) }
