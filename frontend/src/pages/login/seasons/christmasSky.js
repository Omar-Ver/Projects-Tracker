// What moves on the Christmas login, beside the opening film: snow, northern lights, the sleigh and its gold dust.
// It only watches data-intro on the page's root (intro.js writes it), so the film and signing in are not touched.
const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))

export function runChristmas(root, calm) {
  const $ = (q) => root.querySelector(q)
  const aurora = $('.xm-aurora'), snow = $('.xm-snow'), dust = $('.xm-dust'), pieces = [...root.querySelectorAll('.xm-piece')]
  const ga = aurora.getContext('2d'), gs = snow.getContext('2d'), gd = dust.getContext('2d')
  let w = 0, h = 0, flakes = [], sparks = [], raf = 0, last = 0, start = 0, path = null, tick = 0

  // soft round flake, drawn once and stamped
  const dot = document.createElement('canvas'); dot.width = dot.height = 32
  const g0 = dot.getContext('2d'), soft = g0.createRadialGradient(16, 16, 0, 16, 16, 16)
  soft.addColorStop(0, 'rgba(255,255,255,1)'); soft.addColorStop(0.35, 'rgba(240,247,255,.85)'); soft.addColorStop(1, 'rgba(220,235,255,0)'); g0.fillStyle = soft; g0.fillRect(0, 0, 32, 32)
  const glow = document.createElement('canvas'); glow.width = glow.height = 32
  const g1 = glow.getContext('2d'), gold = g1.createRadialGradient(16, 16, 0, 16, 16, 16)
  gold.addColorStop(0, '#fffbe8'); gold.addColorStop(0.22, 'rgba(255,214,120,.95)'); gold.addColorStop(0.5, 'rgba(255,170,60,.28)'); gold.addColorStop(1, 'rgba(255,150,40,0)'); g1.fillStyle = gold; g1.fillRect(0, 0, 32, 32)

  const size = () => {
    if (innerWidth === w && innerHeight === h) return
    w = innerWidth; h = innerHeight
    const d = Math.min(devicePixelRatio || 1, 1.5)
    for (const [c, g] of [[snow, gs], [dust, gd]]) { c.width = w * d; c.height = h * d; g.setTransform(d, 0, 0, d, 0, 0) }
    aurora.width = 120; aurora.height = 90
    flakes = Array.from({ length: Math.round(clamp(w / 1300, 0.35, 1.3) * 210) }, () => {
      const near = Math.random() ** 2.6
      return { x: Math.random() * w, y: Math.random() * h, r: 1 + near * 5.5, v: 14 + near * 52, a: 0.35 + Math.random() * 0.4 - near * 0.2, p: Math.random() * TAU, s: 6 + near * 20 }
    })
    path = route(); drawAurora(3); drawSnow(0, 0)
  }

  // the sleigh's way: down along the Earth's edge, under the logo, up across the moon
  function route() {
    const m = $('.xm-moon').getBoundingClientRect(), mx = (m.left + m.width / 2) / w, my = (m.top + m.height / 2) / h
    let seg = [[[-0.24, 0.12], [0.06, 0.2], [0.2, 0.74], [0.47, 0.76]], [[0.47, 0.76], [0.66, 0.775], [mx - 0.17, my + 0.3], [mx, my]], [[mx, my], [mx + 0.1, my - 0.17], [mx + 0.2, my - 0.3], [mx + 0.34, my - 0.44]]]
    // a tall screen: over the top of the logo instead, so it never climbs steeply or crosses the name
    if (h > w) seg = [[[-0.3, 0.27], [-0.05, 0.34], [0.22, 0.33], [0.47, 0.24]], [[0.47, 0.24], [0.62, 0.187], [mx - 0.14, my + 0.055], [mx, my]], [[mx, my], [mx + 0.12, my - 0.047], [mx + 0.3, my - 0.09], [mx + 0.5, my - 0.12]]]
    const pts = []
    for (const [a, b, c, d] of seg) for (let i = 0; i <= 120; i++) {
      const t = i / 120, u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
      pts.push([(a[0] * k[0] + b[0] * k[1] + c[0] * k[2] + d[0] * k[3]) * w, (a[1] * k[0] + b[1] * k[1] + c[1] * k[2] + d[1] * k[3]) * h])
    }
    let sum = 0; const len = [0]
    for (let i = 1; i < pts.length; i++) { sum += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); len.push(sum) }
    return { pts, len, sum, moon: len[241] }
  }
  const at = (s) => {
    const { pts, len } = path; let i = 1
    while (i < len.length - 1 && len[i] < s) i++
    const span = len[i] - len[i - 1] || 1, t = (s - len[i - 1]) / span, [a, b] = [pts[i - 1], pts[i]]
    const j = Math.min(pts.length - 1, i + 14), k = Math.max(0, i - 14)
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, r: Math.atan2(pts[j][1] - pts[k][1], pts[j][0] - pts[k][0]) }
  }

  function drawAurora(t) {
    const W = 120, H = 90
    ga.clearRect(0, 0, W, H); ga.globalCompositeOperation = 'lighter'
    for (const [base, amp, tone, speed, k] of [[54, 20, [52, 255, 170], 0.16, 1], [46, 18, [70, 190, 255], -0.12, 2.3], [42, 16, [150, 110, 255], 0.09, 4.1]]) {
      for (let x = 0; x < W; x++) {
        const f = x / W, y = base + Math.sin(f * 5 + t * speed + k) * amp + Math.sin(f * 11 - t * speed * 1.7 + k) * amp * 0.35
        const ray = 0.45 + 0.55 * Math.abs(Math.sin(x * 0.38 + Math.sin(f * 9 + t * 0.25 + k) * 3 + k)), on = clamp(Math.sin(f * 3.3 + t * speed * 0.6 + k * 1.3) * 0.6 + 0.5)
        const tall = 24 + ray * 24, a = 0.3 * ray * on * Math.sin(Math.PI * clamp(f * 1.05)) ** 0.6
        const g = ga.createLinearGradient(0, y - tall, 0, y + 20)
        g.addColorStop(0, `rgba(${tone},0)`); g.addColorStop(0.55, `rgba(${tone},${a * 1.1})`); g.addColorStop(0.78, `rgba(${tone},${a * 0.5})`); g.addColorStop(1, `rgba(${tone},0)`)
        ga.fillStyle = g; ga.fillRect(x, y - tall, 1, tall + 20)
      }
    }
  }
  function drawSnow(t, dt) {
    gs.clearRect(0, 0, w, h)
    const wind = Math.sin(t * 0.21) * 9 + 7
    for (const f of flakes) {
      f.y += f.v * dt; f.x += wind * dt * (0.4 + f.r / 5)
      if (f.y > h + 8) { f.y = -8; f.x = Math.random() * w } if (f.x > w + 8) f.x = -8
      gs.globalAlpha = f.a; const d = f.r * 2
      gs.drawImage(dot, f.x + Math.sin(t * 0.7 + f.p) * f.s - f.r, f.y - f.r, d, d)
    }
  }

  function drawSleigh(ms, dt, t) {
    gd.clearRect(0, 0, w, h)
    const film = start && ms < 3900, size = clamp(w * 0.105, 74, 150)
    if (film) {
      // even speed, a touch slower while it crosses the moon
      const p = clamp((ms - 60) / 3100), S = path.sum + size * 4, head = S * (p + Math.sin(p * TAU) * 0.018)
      const ends = []
      pieces.forEach((el, i) => {
        const s = head - i * size * (i === 2 ? 0.98 : 0.86), on = s > 0 && s < path.sum
        el.style.opacity = on ? 1 : 0; if (!on) return
        const q = at(s), far = s / path.sum, k = 1.06 - clamp((far - 0.35) / 0.45) * 0.42
        const bob = Math.sin(t * 9 - i * 1.4) * 2.2 * k
        el.style.transform = `translate(${q.x}px, ${q.y + bob}px) rotate(${clamp(q.r, -0.85, 0.7)}rad) scale(${(k * size) / 100})`
        ends.push([q.x, q.y + bob, k, clamp(q.r, -0.85, 0.7)])
        if (i === 2) for (let n = 0; n < 5; n++) sparks.push({ x: q.x - Math.cos(q.r) * size * k * (0.35 + Math.random() * 0.3), y: q.y + (Math.random() * 0.45) * size * k * 0.6, vx: -Math.cos(q.r) * 40 + (Math.random() - 0.5) * 46, vy: 12 + Math.random() * 34, l: 1, d: 0.42 + Math.random() * 0.7, r: (1.8 + Math.random() * 4.6) * k, p: Math.random() * TAU })
      })
      // the reins
      gd.globalCompositeOperation = 'source-over'; gd.globalAlpha = 0.85; gd.strokeStyle = '#d9a24a'; gd.lineWidth = 1
      for (let i = 1; i < ends.length; i++) { const [a, b] = [ends[i], ends[i - 1]], u = size / 100; gd.beginPath(); gd.moveTo(a[0] + Math.cos(a[3]) * 26 * u * a[2], a[1] - 3 * u * a[2]); gd.quadraticCurveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 3, b[0] - Math.cos(b[3]) * 22 * u * b[2], b[1] - 2 * u * b[2]); gd.stroke() }
    } else pieces.forEach((el) => { el.style.opacity = 0 })
    gd.globalCompositeOperation = 'lighter'
    sparks = sparks.filter((s) => (s.l -= dt * s.d) > 0)
    for (const s of sparks) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.985; s.vy += 7 * dt
      const tw = 0.55 + 0.45 * Math.sin(t * 14 + s.p), r = s.r * (0.6 + s.l * 0.7) * 1.9
      gd.globalAlpha = clamp(s.l * 1.5) * tw; gd.drawImage(glow, s.x - r, s.y - r, r * 2, r * 2)
    }
    gd.globalAlpha = 1
  }

  const frame = (now) => {
    if (root.dataset.rest !== undefined) { raf = 0; return }   // nobody is there: rest.js
    raf = requestAnimationFrame(frame)
    if (!start && now - last < 30) return   // after the film the sky only drifts: half the frames are enough
    const dt = Math.min(0.05, (now - last) / 1000); last = now
    const t = now / 1000, ms = start ? now - start : 1e9
    drawSnow(t, dt)
    if (tick++ % 6 === 0) drawAurora(t)   // it moves very slowly, and is the dearest thing to draw
    if (start) { drawSleigh(ms, dt, t); if (ms > 4600 && !sparks.length) { start = 0; gd.clearRect(0, 0, w, h) } }
  }
  const stopFilm = () => { start = 0; sparks = []; gd.clearRect(0, 0, w, h); pieces.forEach((el) => { el.style.opacity = 0 }) }
  const watch = new MutationObserver((changes) => {
    if (changes[0].attributeName === 'data-rest') { if (!raf && !calm && root.dataset.rest === undefined) { last = performance.now(); raf = requestAnimationFrame(frame) } return }
    const s = root.dataset.intro
    if (s === 'playing' && !calm) { sparks = []; start = performance.now() }
    if (s === 'completed' && start && performance.now() - start < 4700) stopFilm()   // skipped or stopped
  })
  size(); addEventListener('resize', size)
  watch.observe(root, { attributes: true, attributeFilter: ['data-intro', 'data-rest'] })
  if (!calm) { last = performance.now(); raf = requestAnimationFrame(frame); if (root.dataset.intro === 'playing') start = last }
  return () => { cancelAnimationFrame(raf); watch.disconnect(); removeEventListener('resize', size); stopFilm() }
}

/** A moon with its grey seas, drawn once. */
export function drawMoon(c) {
  const n = 320, g = c.getContext('2d'); c.width = c.height = n
  let seed = 5; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  g.beginPath(); g.arc(n / 2, n / 2, n / 2 - 1, 0, TAU); g.clip()
  const face = g.createRadialGradient(n * 0.42, n * 0.4, n * 0.06, n / 2, n / 2, n / 2)
  face.addColorStop(0, '#fffdf3'); face.addColorStop(0.6, '#f1ead8'); face.addColorStop(0.9, '#cfc8b8'); face.addColorStop(1, '#a9a69c'); g.fillStyle = face; g.fillRect(0, 0, n, n)
  g.filter = 'blur(9px)'
  for (const [x, y, r, a] of [[0.36, 0.3, 0.13, 0.3], [0.52, 0.27, 0.09, 0.26], [0.62, 0.36, 0.1, 0.28], [0.28, 0.47, 0.13, 0.26], [0.7, 0.5, 0.07, 0.2], [0.42, 0.56, 0.1, 0.2], [0.33, 0.66, 0.07, 0.16], [0.76, 0.38, 0.045, 0.24]]) for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(112,112,120,${a * 0.3})`; g.beginPath(); g.ellipse((x + (R() - 0.5) * r) * n, (y + (R() - 0.5) * r) * n, r * n * (0.4 + R() * 0.5), r * n * (0.3 + R() * 0.45), R() * 3, 0, TAU); g.fill() }
  g.filter = 'blur(1.2px)'
  for (let i = 0; i < 90; i++) { const a = R() * TAU, d = Math.sqrt(R()) * 0.47 * n, r = 1 + R() ** 4 * 11, x = n / 2 + Math.cos(a) * d, y = n / 2 + Math.sin(a) * d; g.fillStyle = 'rgba(120,118,118,.17)'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.strokeStyle = 'rgba(255,255,250,.3)'; g.lineWidth = 1; g.beginPath(); g.arc(x, y, r, 0.6, 3.4); g.stroke() }
  g.strokeStyle = 'rgba(255,255,248,.16)'; for (let i = 0; i < 22; i++) { const a = R() * TAU, l = 30 + R() * 70; g.lineWidth = 1 + R() * 2; g.beginPath(); g.moveTo(n * 0.46, n * 0.82); g.lineTo(n * 0.46 + Math.cos(a) * l, n * 0.82 + Math.sin(a) * l); g.stroke() }
}
