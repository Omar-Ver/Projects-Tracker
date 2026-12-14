// Ice-crystal snowflakes, drawn as SVG pictures (data: addresses) so the 3D flakes in the scene and the flakes in
// the falling snow are the same crystals. Each arm is a faceted spine (a lit half and a shaded half meeting on a
// bright ridge) with faceted branches, fern-like barbs on some, a faceted hexagonal heart that glows, a star glint,
// and a thin rainbow edge where light splits in the ice.
const f1 = (n) => Math.round(n * 10) / 10
const pts = (a) => a.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' ')
const rot = ([x, y], deg) => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r)
  return [x * c - y * s, x * s + y * c]
}

/** A faceted blade from b along the unit direction d. */
function blade([bx, by], [dx, dy], len, w0, w1) {
  const nx = -dy, ny = dx
  const t = [bx + dx * len, by + dy * len]
  const m = [bx + dx * len * 0.8, by + dy * len * 0.8]
  const lit = [[bx, by], [bx + nx * w0, by + ny * w0], [m[0] + nx * w1, m[1] + ny * w1], t]
  const shade = [[bx, by], [bx - nx * w0, by - ny * w0], [m[0] - nx * w1, m[1] - ny * w1], t]
  return `<polygon points="${pts(lit)}" fill="url(#l)" stroke="#eefbff" stroke-opacity=".85" stroke-width=".6"/>`
    + `<polygon points="${pts(shade)}" fill="url(#s)" stroke="#eefbff" stroke-opacity=".6" stroke-width=".6"/>`
    + `<path d="M${f1(bx)} ${f1(by)}L${f1(t[0])} ${f1(t[1])}" stroke="#fff" stroke-width=".7" stroke-opacity=".95"/>`
}

/** A faceted hexagon: six triangles, lit and shaded in turn, with a bright inner outline. */
function hexPlate([cx, cy], r, inner) {
  const v = (rr, i) => { const [x, y] = rot([0, -rr], i * 60); return [cx + x, cy + y] }
  let s = ''
  for (let i = 0; i < 6; i++) s += `<polygon points="${pts([[cx, cy], v(r, i), v(r, i + 1)])}" fill="url(#${i % 2 ? 's' : 'l'})" stroke="#eefbff" stroke-opacity=".8" stroke-width=".6"/>`
  return s + `<polygon points="${pts([0, 1, 2, 3, 4, 5].map((i) => v(inner, i)))}" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width=".8"/>`
}

function arm(v, index) {
  const up = [0, -1]
  let s = blade([0, -v.hub * 0.7], up, v.len - v.hub * 0.7, v.spine, v.spine * 0.55)
  for (const [d, len] of v.branches) {
    const b = [0, -d]
    for (const side of [-60, 60]) {
      const dir = rot(up, side)
      s += blade(b, dir, len, v.bw, v.bw * 0.5)
      if (v.barbs) {
        for (const f of [0.38, 0.68]) {
          const bb = [b[0] + dir[0] * len * f, b[1] + dir[1] * len * f]
          for (const s2 of [-60, 60]) s += blade(bb, rot(dir, s2), len * 0.34 * (1.15 - f), 1.7, 0.6)
        }
      }
    }
  }
  if (v.tipPlate) s += hexPlate([0, -v.len * 0.8], v.tipPlate, v.tipPlate * 0.5)
  // where the light splits: a thin rainbow along the spine's edge
  if (v.prism.includes(index)) s += `<path d="M${-v.spine - 0.6} ${-v.hub - 4}L-1.4 ${-v.len + 6}" stroke="url(#p)" stroke-width="1.5" stroke-linecap="round" opacity=".85"/>`
  return s
}

const VARIANTS = {
  fern: { len: 92, hub: 12, spine: 6, branches: [[24, 24], [39, 28], [54, 23], [68, 15], [79, 8]], bw: 3.6, barbs: true, prism: [1, 4] },
  plate: { len: 88, hub: 27, hubInner: 17, spine: 7.5, branches: [[44, 20], [60, 17], [74, 10]], bw: 5.6, barbs: false, prism: [0, 3] },
  stellar: { len: 90, hub: 14, spine: 6.8, branches: [[34, 20], [55, 23], [71, 12]], bw: 4.6, barbs: false, tipPlate: 7, prism: [2, 5] },
}

function svg(v, soft) {
  const defs = `<defs>
<radialGradient id="l" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="100"><stop offset="0" stop-color="#ffffff" stop-opacity=".97"/><stop offset=".45" stop-color="#e2fbff" stop-opacity=".8"/><stop offset="1" stop-color="#9fe9ff" stop-opacity=".55"/></radialGradient>
<radialGradient id="s" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="100"><stop offset="0" stop-color="#a8ecff" stop-opacity=".75"/><stop offset=".5" stop-color="#3cc0f0" stop-opacity=".5"/><stop offset="1" stop-color="#1667c0" stop-opacity=".4"/></radialGradient>
<linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff7a7a"/><stop offset=".25" stop-color="#ffd86b"/><stop offset=".5" stop-color="#7dffb0"/><stop offset=".75" stop-color="#6fd0ff"/><stop offset="1" stop-color="#c08bff"/></linearGradient>
<radialGradient id="c"><stop offset="0" stop-color="#ffffff"/><stop offset=".3" stop-color="#d6ffff" stop-opacity=".75"/><stop offset="1" stop-color="#7fe0ff" stop-opacity="0"/></radialGradient>
<filter id="g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter>
<filter id="h" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="4"/></filter>
<filter id="b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3.5"/></filter>
</defs>`
  const arms = [0, 1, 2, 3, 4, 5].map((i) => `<g transform="rotate(${i * 60})">${arm(v, i)}</g>`).join('')
  const star = (x, y, r) => `<path d="M${x} ${y - r}L${x + r * 0.08} ${y - r * 0.08}L${x + r} ${y}L${x + r * 0.08} ${y + r * 0.08}L${x} ${y + r}L${x - r * 0.08} ${y + r * 0.08}L${x - r} ${y}L${x - r * 0.08} ${y - r * 0.08}Z" fill="#fff"/>`
  const [tx, ty] = rot([0, -v.len * 0.9], 60), [ux, uy] = rot([0, -v.len * 0.55], 240)
  const glints = `<circle r="${v.hub + 16}" fill="url(#c)"/>`
    + `<g filter="url(#g)" opacity=".9">${star(0, 0, 30)}</g>${star(0, 0, 22)}`
    + `<g opacity=".85">${star(f1(tx), f1(ty), 9)}${star(f1(ux), f1(uy), 6)}</g>`
  // the crystal once, then used twice: blurred underneath as its cold glow, and sharp on top (all of it blurred when soft)
  const body = `<g id="f">${arms}${hexPlate([0, 0], v.hub, v.hubInner || v.hub * 0.55)}</g>`
  const picture = `<use href="#f" filter="url(#h)" opacity=".75"/><use href="#f"/>${glints}`
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="-100 -100 200 200">${defs.replace("</defs>", body + "</defs>")}${soft ? `<g filter="url(#b)">${picture}</g>` : picture}</svg>`
}

/** The crystal pictures by kind: fern (branches with barbs), plate (broad heart) and stellar (plates at the tips). */
const url = (soft) => Object.fromEntries(Object.entries(VARIANTS).map(([k, v]) => [k, `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg(v, soft))}`]))
export const CRYSTALS = url(false)
/** The same crystals out of focus, for near and far flakes (blurred once here, not on every frame). */
export const CRYSTALS_SOFT = url(true)
