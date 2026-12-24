// The farewell on the joining day: whoever joined flies off with their crown and their globe bursts into bubbles.
// One after another; each counts as seen only once it has played (or was skipped).
import { useEffect, useRef, useState } from 'react'
import { fmtDate } from '../../format'
import { confetti, posId } from './model'
import { beep, calm } from './scene'

function burst(box, layer) {
  const x = box.left + box.width / 2, y = box.top + box.height / 2, n = window.innerWidth < 600 ? 34 : 54, reach = Math.min(1, window.innerWidth / 700)
  for (let i = 0; i < n; i++) {
    const e = document.createElement('i'), z = 8 + Math.random() * 30, a = (i / n) * 6.283 + Math.random() * 0.3, far = (90 + Math.random() * 230) * reach
    e.className = 't-bub'
    e.style.cssText = `--c:${confetti[i % 8]};left:${x - z / 2}px;top:${y - z / 2}px;width:${z}px;height:${z}px`
    layer.append(e)
    const px = Math.cos(a) * far, py = Math.sin(a) * far * 0.8
    e.animate([{ transform: 'scale(.2)', opacity: 1 }, { transform: `translate(${px * 0.8}px,${py * 0.8}px)`, opacity: 1, offset: 0.35, easing: 'ease-in-out' },
      { transform: `translate(${px + Math.random() * 60 - 30}px,${py - 140 - Math.random() * 160}px) scale(1.15)`, opacity: 0 }],
    { duration: 1700 + Math.random() * 900, easing: 'cubic-bezier(.1,.8,.3,1)', fill: 'forwards' }).onfinish = () => e.remove()
  }
  for (let i = 0; i < 2; i++) {
    const w = document.createElement('i')
    w.className = 't-wave'
    w.style.cssText = `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`
    layer.append(w)
    w.animate([{ scale: 0.5, opacity: 0.95 }, { scale: 2.1 + i * 0.5, opacity: 0 }], { duration: 900, delay: i * 130, easing: 'ease-out', fill: 'both' }).onfinish = () => w.remove()
  }
}

/** ids: whose turn it is, first one first. wait: the page is still arriving. stage: shown apart, as its globe isn't on the page. */
export default function Farewell({ ids, m, layer, root, stage, onStage, onGone, onSkip, wait, sound }) {
  const [all] = useState(() => ids.length)
  const now = useRef({}), id = ids[0], p = m.byPos.get(id), c = p && m.accepted(p)
  now.current = { p, c, onStage, onGone, sound, stage }
  useEffect(() => {
    if (wait) return undefined
    const L = now.current
    if (!L.p || !L.c) { L.onGone(id); return undefined }
    let off = false
    const fly = document.createElement('div'), made = [], sleep = (ms) => new Promise((r) => { setTimeout(r, ms) })
    const on = (e, frames, o) => { const a = e.animate(frames, o); made.push(a); return a }
    const find = () => root.current?.querySelector(`.t-main .t-g[data-p="${id}"]`) || layer.current?.querySelector(`.t-stage .t-g[data-p="${id}"]`)
    const run = async () => {
      let g = find()
      if (!g) { L.onStage(id); await sleep(120); g = find() }
      if (off) return
      if (!g || calm()) { await sleep(1800); if (!off) now.current.onGone(id); return }
      if (!g.closest('.t-stage')) g.scrollIntoView({ block: 'center', behavior: 'smooth' })
      await sleep(800)
      if (off) return
      const orb = g.querySelector('.t-orb'), b = orb.querySelector('.t-b')
      if (!b) { now.current.onGone(id); return }
      const r = b.getBoundingClientRect(), o = orb.getBoundingClientRect()
      beep(L.sound, [392, 523, 659, 784, 1047], 0.07, 'triangle')
      on(orb, [{ rotate: '0deg' }, { rotate: '-3deg' }, { rotate: '3.5deg' }, { rotate: '-4deg' }, { rotate: '4deg' }, { rotate: '0deg' }], { duration: 480, iterations: 3 })
      on(orb, [{ scale: 1, filter: 'brightness(1)' }, { scale: 1.16, filter: 'brightness(1.12)' }], { duration: 1450, easing: 'ease-in', fill: 'forwards' })
      const twin = b.cloneNode(true)
      twin.removeAttribute('data-k'); twin.style.transform = 'none'; twin.style.setProperty('--d', `${r.width}px`)
      fly.className = 't-fly'; fly.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.width}px`
      fly.append(twin); layer.current.append(fly); b.style.visibility = 'hidden'
      const cx = o.left + o.width / 2 - r.left - r.width / 2, cy = o.top - r.top - r.height * 0.75
      on(fly, [{ transform: 'none', easing: 'cubic-bezier(.3,1.3,.5,1)' }, { transform: `translate(${cx}px,${cy}px) scale(1.9) rotate(-10deg)`, offset: 0.3, easing: 'ease-in-out' },
        { transform: `translate(${cx}px,${cy - 8}px) scale(1.9) rotate(10deg)`, offset: 0.5, easing: 'ease-in-out' }, { transform: `translate(${cx}px,${cy}px) scale(1.9) rotate(-8deg)`, offset: 0.7, easing: 'cubic-bezier(.6,0,.9,.5)' },
        { transform: `translate(${cx + 40}px,${-r.top - 260}px) scale(1.5) rotate(14deg)` }], { duration: 3300, fill: 'forwards' })
      await sleep(1450)
      if (off) return
      burst(o, layer.current); beep(L.sound, [880, 1320], 0.05)
      on(orb, [{ scale: 1.16, opacity: 1 }, { scale: 1.4, opacity: 0 }], { duration: 230, easing: 'ease-out', fill: 'forwards' })
      for (const e of g.querySelectorAll('.t-base,.t-plq')) on(e, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(36px) scale(.8)', opacity: 0 }], { duration: 650, delay: 180, easing: 'ease-in', fill: 'forwards' })
      await sleep(1900)
      if (!off) now.current.onGone(id)
    }
    run()
    return () => { off = true; fly.remove(); made.forEach((a) => a.cancel()) }
  }, [id, wait]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!p || !c || wait) return null
  return (
    <div className="t-hello" role="status">
      <div><b>{c.fullName} joined!</b><p>{posId(p.id)} {p.title}, {p.project}. {fmtDate(p.joining.date)}{all > 1 && ` (${all - ids.length + 1} of ${all})`}</p></div>
      <button type="button" onClick={onSkip}>Skip{ids.length > 1 ? ' all' : ''}</button>
    </div>
  )
}
