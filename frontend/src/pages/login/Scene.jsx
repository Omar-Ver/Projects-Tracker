import { memo, useEffect, useRef } from 'react'
import earth from '../../assets/login-earth.webp'

/** The night behind the sign-in card: stars, thin engineering lines, the Earth with Egypt's lights, flowing light. Decoration only. */
export default memo(function Scene({ logo }) {
  return (
    <>
      <div className="lgn-scene" aria-hidden="true">
        <Stars />
        <svg className="lgn-panels" viewBox="0 0 1600 900" preserveAspectRatio="xMaxYMid slice" fill="none">
          <defs>
            <linearGradient id="lgn-pane" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#0EA5E9" stopOpacity=".16" /><stop offset="1" stopColor="#0EA5E9" stopOpacity="0" /></linearGradient>
            <pattern id="lgn-dots" width="17" height="17" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#38BDF8" fillOpacity=".3" /></pattern>
            <linearGradient id="lgn-fade" x1="1" y1="0" x2="0" y2="1"><stop stopColor="#fff" /><stop offset=".7" stopColor="#fff" stopOpacity="0" /></linearGradient>
            <mask id="lgn-corner"><rect x="1330" y="60" width="270" height="250" fill="url(#lgn-fade)" /></mask>
          </defs>
          <path d="M1330-20 1222 168v150l-40 66v70L1600 60V-20Z" fill="url(#lgn-pane)" />
          <path d="M1620 250 1300 640v110l330-330Z" fill="url(#lgn-pane)" />
          <rect x="1330" y="60" width="270" height="250" fill="url(#lgn-dots)" mask="url(#lgn-corner)" />
          <g stroke="#38BDF8" strokeWidth="1.1">
            {LINES.map(([d, opacity]) => <path key={d} data-i="line" pathLength="1" d={d} opacity={opacity} />)}
          </g>
          <g fill="#7DE7FF">{NODES.map(([x, y, r]) => <circle key={x} data-i="node" cx={x} cy={y} r={r} />)}</g>
        </svg>
        {logo && <img className="lgn-ghost" data-i="ghost" src={logo} alt="" />}
        <img className="lgn-earth" data-i="earth" src={earth} alt="" width="1240" height="900" draggable="false" />
        <svg className="lgn-waves" data-i="waves" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" fill="none">
          <defs><linearGradient id="lgn-wave"><stop stopColor="#087FEA" stopOpacity="0" /><stop offset=".6" stopColor="#0EA5E9" /><stop offset="1" stopColor="#22D3EE" /></linearGradient></defs>
          <g stroke="url(#lgn-wave)">
            <path d={WAVE_A} opacity=".55" strokeWidth="1.3" />
            <path d="M560 900C980 890 1240 760 1620 600" opacity=".25" />
            <path d="M700 910C1050 880 1300 850 1620 700" opacity=".3" />
            <path d={WAVE_B} opacity=".45" strokeWidth="1.6" />
          </g>
          <g stroke="#A5F3FC">
            <path className="lgn-streak" pathLength="1" d={WAVE_A} strokeWidth="2.2" />
            <path className="lgn-streak" pathLength="1" d={WAVE_B} strokeWidth="2" style={{ animationDuration: '15s', animationDelay: '-6s' }} />
          </g>
        </svg>
        <span style={{ inset: 0 }}>
          {MOTES.map((style) => <i key={style.left} className="lgn-mote" style={style} />)}
        </span>
        <div className="lgn-vig" />
      </div>
      <div className="lgn-veil" data-i="veil" aria-hidden="true" />
    </>
  )
})

const LINES = [['M1345-20 1236 170v152l-44 72v90', 0.4], ['M1440-20 1290 240v120', 0.18], ['M1620 236 1290 636v130l-60 70', 0.34], ['M1620 330 1370 634v90', 0.16]]
const NODES = [[1192, 484, 2.6], [1290, 360, 2.2], [1230, 836, 2.6]]
const WAVE_A = 'M620 880C960 860 1180 760 1620 540', WAVE_B = 'M900 920C1200 880 1400 850 1620 800'
const MOTES = Array.from({ length: typeof window !== 'undefined' && window.innerWidth < 641 ? 5 : 12 }, (_, i) => (
  { position: 'absolute', left: `${(i * 37 + 9) % 97}%`, top: `${(i * 53 + 18) % 88}%`, animationDelay: `${-i * 1.7}s` }))

/** Drawn once (and again when the window changes size), never animated. */
function Stars() {
  const ref = useRef(null)
  useEffect(() => {
    const draw = () => {
      const c = ref.current, dpr = Math.min(window.devicePixelRatio || 1, 2), w = c.clientWidth, h = c.clientHeight, ctx = c.getContext('2d')
      c.width = w * dpr; c.height = h * dpr
      ctx.scale(dpr, dpr)
      let seed = 11
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647   // the same sky every time
      for (let i = 0, n = Math.min(230, (w * h) / 6000); i < n; i++) {
        ctx.fillStyle = `rgba(${random() < 0.3 ? '125,211,252' : '226,240,255'},${0.12 + random() * 0.5})`
        ctx.beginPath(); ctx.arc(random() * w, random() * h, 0.35 + random() * 0.8, 0, Math.PI * 2); ctx.fill()
      }
    }
    draw()
    window.addEventListener('resize', draw)
    return () => window.removeEventListener('resize', draw)
  }, [])
  return <canvas ref={ref} className="lgn-stars" data-i="stars" />
}
