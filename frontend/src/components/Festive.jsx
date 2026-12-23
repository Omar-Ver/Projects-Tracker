// Shared by the festive designs of the profile page (components/festives): whether the person asked for less motion,
// and the 3D tilt of the first card.
import { useEffect, useRef, useState } from 'react'

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const m = matchMedia('(prefers-reduced-motion: reduce)')
    const on = () => setReduced(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return reduced
}

/**
 * Tilts its content in 3D towards the pointer while it is over it, with a soft sheen of light where the pointer is.
 * Children may use translate-z classes (festive-depth-*) to float in front. Styles are written straight to the
 * element (once a frame), so moving the pointer never re-renders the page.
 */
export function Tilt({ children, className = '', max = 6, disabled }) {
  const ref = useRef(null)
  const sheen = useRef(null)
  const raf = useRef(0)
  const reduced = useReducedMotion()
  const off = disabled || reduced
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  useEffect(() => { if (off && ref.current) ref.current.style.transform = '' }, [off])
  const move = (e) => {
    if (off || e.pointerType === 'touch') return
    const { clientX, clientY } = e
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(() => {
      const el = ref.current
      if (!el) return
      const b = el.getBoundingClientRect()
      const px = (clientX - b.left) / b.width, py = (clientY - b.top) / b.height
      el.style.transform = `rotateX(${((0.5 - py) * max).toFixed(2)}deg) rotateY(${((px - 0.5) * max).toFixed(2)}deg)`
      if (sheen.current) {
        sheen.current.style.opacity = '1'
        sheen.current.style.background = `radial-gradient(circle at ${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%, rgba(255,240,210,.16), transparent 45%)`
      }
    })
  }
  const leave = () => {
    cancelAnimationFrame(raf.current)
    if (ref.current) ref.current.style.transform = ''
    if (sheen.current) sheen.current.style.opacity = '0'
  }
  return (
    <div className={`[perspective:1400px] ${className}`} onPointerMove={move} onPointerLeave={leave}>
      <div ref={ref} className="relative transition-transform duration-300 ease-out [transform-style:preserve-3d]">
        {children}
        {!off && <div ref={sheen} className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300" />}
      </div>
    </div>
  )
}
