// What the festive skies of the sign-in page share: canvases that fit the window, one clock, a traveller that follows a path
// during the opening film, lights that come on as it passes, and its trail of sparks. It only watches data-intro on the
// page's root (intro.js writes it), so the film and signing in are never touched.
export const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))

/** A soft round spot of light, drawn once and stamped. */
export function spot(stops, n = 64) {
  const c = document.createElement('canvas'); c.width = c.height = n
  const g = c.getContext('2d'), r = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2)
  for (const [at, colour] of stops) r.addColorStop(at, colour)
  g.fillStyle = r; g.fillRect(0, 0, n, n)
  return c
}

/** A smooth line through points given as parts of the window. at(s): the place and direction s pixels along it. */
export function smooth(points, w, h) {
  const P = points.map(([x, y]) => [x * w, y * h]), out = [], len = [0]
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)]
    for (let k = 0; k < 40; k++) {
      const t = k / 40, q = (n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t)
      out.push([q(0), q(1)])
    }
  }
  out.push(P[P.length - 1])
  for (let i = 1; i < out.length; i++) len.push(len[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]))
  const sum = len[len.length - 1]
  return {
    sum,
    at(s) {
      let i = 1
      while (i < len.length - 1 && len[i] < s) i++
      const a = out[i - 1], b = out[i], t = clamp((s - len[i - 1]) / (len[i] - len[i - 1] || 1)), j = out[Math.min(out.length - 1, i + 8)], k = out[Math.max(0, i - 8)]
      return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, r: Math.atan2(j[1] - k[1], j[0] - k[0]) }
    },
    /** How far along it comes nearest to a place. */
    near(x, y) { let best = 0, d = 1e9; out.forEach((p, i) => { const e = Math.hypot(p[0] - x, p[1] - y); if (e < d) { d = e; best = len[i] } }); return best },
  }
}

/**
 * sky: { back, front: canvases; lights: selector of what lights up; from, to: ms of the film between which the traveller
 * flies; path(w, h): its points; setup(w, h); behind(g, t, dt, w, h): drawn all the time; travel(q, u, sparks, t, dt): each
 * frame of the flight (q: where it is, u: 0..1); left(): it is over or was cut short }
 */
export function runSky(root, calm, sky) {
  const $ = (q) => root.querySelector(q), back = $(sky.back), front = $(sky.front), g = back.getContext('2d'), f = front.getContext('2d')
  const lights = [...root.querySelectorAll(sky.lights)]
  let w = 0, h = 0, raf = 0, last = 0, start = 0, line = null, when = [], sparks = []
  const measure = () => {
    line = smooth(sky.path(w, h), w, h)
    when = lights.map((el) => { const b = el.getBoundingClientRect(); return b.width ? sky.from + (sky.to - sky.from) * line.near(b.left + b.width / 2, b.top + b.height / 2) / line.sum : 0 })
  }
  const size = () => {
    if (innerWidth === w && innerHeight === h) return
    w = innerWidth; h = innerHeight
    const d = Math.min(devicePixelRatio || 1, 1.5)
    for (const [c, x] of [[back, g], [front, f]]) { c.width = w * d; c.height = h * d; x.setTransform(d, 0, 0, d, 0, 0) }
    sky.setup(w, h); measure(); g.clearRect(0, 0, w, h); sky.behind(g, 0, 0, w, h)
  }
  const over = () => { start = 0; sparks = []; f.clearRect(0, 0, w, h); sky.left() }
  const frame = (now) => {
    if (root.dataset.rest !== undefined) { raf = 0; return }   // nobody is there: rest.js
    raf = requestAnimationFrame(frame)
    if (!start && now - last < 30) return   // after the film the sky only drifts: half the frames are enough
    const dt = Math.min(0.05, (now - last) / 1000), t = now / 1000; last = now
    g.globalAlpha = 1; g.clearRect(0, 0, w, h); sky.behind(g, t, dt, w, h)
    if (!start) return
    const ms = now - start, u = (ms - sky.from) / (sky.to - sky.from)
    lights.forEach((el, i) => { if (ms > when[i]) el.classList.add('on') })
    f.globalAlpha = 1; f.globalCompositeOperation = 'source-over'; f.clearRect(0, 0, w, h)
    if (u >= 0 && u <= 1) sky.travel({ ...line.at(u * line.sum), line, s: u * line.sum }, u, sparks, t, dt, f); else if (u > 1) sky.left()
    f.globalCompositeOperation = 'lighter'
    sparks = sparks.filter((s) => (s.l -= dt * s.d) > 0)
    for (const s of sparks) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.985; s.vy += (s.g ?? 7) * dt
      const r = s.r * (0.6 + s.l * 0.7) * 1.9
      f.globalAlpha = clamp(s.l * 1.5) * (0.55 + 0.45 * Math.sin(t * 14 + s.p)); f.drawImage(s.i, s.x - r, s.y - r, r * 2, r * 2)
    }
    if (ms > 4700 && !sparks.length) over()
  }
  const begin = () => { lights.forEach((el) => el.classList.remove('on')); sparks = []; measure(); start = performance.now() }
  const watch = new MutationObserver((changes) => {
    if (changes[0].attributeName === 'data-rest') { if (!raf && !calm && root.dataset.rest === undefined) { last = performance.now(); raf = requestAnimationFrame(frame) } return }
    const s = root.dataset.intro
    if (s === 'playing' && !calm) begin()
    if (s === 'completed' && start && performance.now() - start < 4700) over()   // skipped or stopped
  })
  size(); addEventListener('resize', size)
  watch.observe(root, { attributes: true, attributeFilter: ['data-intro', 'data-rest'] })
  if (!calm) { last = performance.now(); raf = requestAnimationFrame(frame); if (root.dataset.intro === 'playing') begin() }
  return () => { cancelAnimationFrame(raf); watch.disconnect(); removeEventListener('resize', size); over() }
}
