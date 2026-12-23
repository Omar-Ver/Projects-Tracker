// Movement in the Talent Pool: bubbles drift, bump into each other and stay inside their globe. Positions live here, by
// bubble key, not in React state: a refresh of the page's data leaves every bubble where it is.
const all = (sel, root = document) => [...root.querySelectorAll(sel)]
export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function createScene(root) {
  const bodies = new Map()
  let worlds = [], raf = 0, last = 0, mx = 0, my = 0, moved = false, held = null
  const still = calm()

  function build() {
    worlds = all('.tp .t-orb').map((o) => {
      const R = o.clientWidth / 2 || 92
      const bs = all('.t-b[data-k]', o).map((e, i, list) => {
        const k = e.dataset.k, a = (i / list.length) * 6.28 + 0.6
        const [p, c] = k.split('-').map((x) => parseInt(x, 10) || 0)
        const b = bodies.get(k) || { x: Math.cos(a) * (list.length > 1 ? R * 0.4 : 0), y: Math.sin(a) * (list.length > 1 ? R * 0.36 : 0) - R * 0.05, vx: 0, vy: 0, ph: (c * 2.39 + p * 1.71) % 6.28 }
        b.e = e; b.r = e.offsetWidth / 2 || 20; b.rej = e.classList.contains('t-rej'); b.k = k
        bodies.set(k, b)
        return b
      })
      return { o, R, bs }
    })
    for (let i = 0; i < 150; i++) step(0.03, i * 0.03)
    paint()
  }

  function step(dt, t) {
    for (const w of worlds) {
      if (w.near && t > 9) continue   // the globe under the mouse holds still, so its bubbles are easy to catch
      for (const b of w.bs) {
        if (b.k === held) continue
        b.vx += (Math.sin(t * 0.22 + b.ph) * w.R * 0.13 - b.x * 0.5) * dt
        b.vy += (b.rej ? 70 : Math.cos(t * 0.19 + b.ph * 1.7) * w.R * 0.12 - (b.y + w.R * 0.1) * 0.5) * dt   // rejected ones sink
        const d = b.rej ? 0.94 : 0.99
        b.vx *= d; b.vy *= d; b.x += b.vx * dt; b.y += b.vy * dt
      }
      for (let k = 0; k < 4; k++) {
        for (let i = 0; i < w.bs.length; i++) for (let j = i + 1; j < w.bs.length; j++) {
          const a = w.bs[i], b = w.bs[j], dx = b.x - a.x || 0.01, dy = b.y - a.y, d = Math.hypot(dx, dy), m = a.r + b.r + 8 + w.R * 0.1
          if (d >= m) continue
          const n = (m - d) / d / 2
          if (a.k !== held) { a.x -= dx * n; a.y -= dy * n; a.vx -= dx * n * 0.5; a.vy -= dy * n * 0.5 }
          if (b.k !== held) { b.x += dx * n; b.y += dy * n; b.vx += dx * n * 0.5; b.vy += dy * n * 0.5 }
        }
        for (const b of w.bs) {
          const d = Math.hypot(b.x, b.y), m = w.R - b.r - 13
          if (d > m) { b.x *= m / d; b.y *= m / d; b.vx *= -0.4; b.vy *= -0.4 }
        }
      }
    }
  }

  function paint() {
    for (const w of worlds) for (const b of w.bs) b.e.style.transform = `translate(${(w.R + b.x - b.r).toFixed(1)}px,${(w.R + b.y - b.r).toFixed(1)}px)`
  }

  // the eyes follow the mouse; the sky stays where it is
  function look() {
    const nx = mx / window.innerWidth - 0.5, ny = my / window.innerHeight - 0.5
    root.style.setProperty('--mx', nx.toFixed(3)); root.style.setProperty('--my', ny.toFixed(3))
    const rs = worlds.map((w) => w.o.getBoundingClientRect())
    worlds.forEach((w, i) => {
      if (rs[i].bottom < 0 || rs[i].top > window.innerHeight) return
      for (const b of w.bs) {
        const dx = mx - rs[i].left - w.R - b.x, dy = my - rs[i].top - w.R - b.y, d = Math.hypot(dx, dy) || 1
        b.e.style.setProperty('--ex', `${(dx / d * 24).toFixed(0)}%`); b.e.style.setProperty('--ey', `${(dy / d * 24).toFixed(0)}%`)
      }
    })
  }

  function tick(t) {
    const dt = Math.min(0.04, (t - last) / 1e3 || 0.016)
    last = t
    step(dt, t / 1e3); paint()
    if (moved) { moved = false; look() }
    raf = requestAnimationFrame(tick)
  }
  const onMove = (e) => { mx = e.clientX; my = e.clientY; moved = true }
  const onOver = (e) => { const o = e.target.closest?.('.t-orb'); for (const w of worlds) w.near = w.o === o }
  const onSize = () => build()
  if (!still) { window.addEventListener('pointermove', onMove, { passive: true }); raf = requestAnimationFrame(tick) }
  document.addEventListener('pointerover', onOver)
  window.addEventListener('resize', onSize)
  return {
    build,
    /** The bubble whose card is open stays where it is. */
    hold: (k) => { held = k },
    forget: () => bodies.clear(),
    destroy() {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onMove); document.removeEventListener('pointerover', onOver); window.removeEventListener('resize', onSize)
      worlds = []; bodies.clear()
    },
  }
}

// ---- sound: off until asked for
let ac
export function beep(on, notes, gain = 0.07, type = 'sine') {
  if (!on) return
  try {
    ac ??= new AudioContext()
    notes.forEach((f, i) => {
      const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * 0.09
      o.type = type
      o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.1)
      v.gain.setValueAtTime(gain, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.28)
      o.connect(v).connect(ac.destination); o.start(t); o.stop(t + 0.3)
    })
  } catch { /* no sound here */ }
}

/** The bubble bursts: it left that position. */
export function pop(el, color, layer) {
  const r = el.getBoundingClientRect()
  if (calm() || !layer || r.bottom < 0 || r.top > window.innerHeight) return
  for (let i = 0; i < 14; i++) {
    const s = document.createElement('i'), z = 5 + Math.random() * 9, a = (i / 14) * 6.28
    s.className = 't-pt'
    Object.assign(s.style, { left: `${r.left + r.width / 2}px`, top: `${r.top + r.height / 2}px`, width: `${z}px`, height: `${z}px`, background: color, opacity: 0.95 })
    layer.append(s)
    s.animate([{ transform: 'none' }, { transform: `translate(${Math.cos(a) * 60}px,${Math.sin(a) * 60 + 20}px) scale(.1)`, opacity: 0 }], { duration: 650, easing: 'cubic-bezier(.1,.7,.4,1)' }).onfinish = () => s.remove()
  }
}
