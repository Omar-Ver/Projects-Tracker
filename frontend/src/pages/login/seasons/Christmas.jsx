// The Christmas sign-in page: a sleigh that crosses the sky during the opening film, snow, northern lights and a moon behind
// the card, snow and lights along its top, and the logo inside the wreath of the Christmas profile. Decoration only.
import { useEffect, useRef } from 'react'
import { Wreath } from '../../../components/festives/ChristmasCozy'
import './christmas.css'
import { drawMoon, runChristmas } from './christmasSky'

/* ---- the sleigh: a silhouette with a thin gold rim, in three pieces that follow the path one after another */
const Deer = ({ x = 0, y = 0, s = 1, far, pose }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`} color={far ? "#4a2f22" : undefined} fill="currentColor">
    <path d="M-29 1C-28-8-17-10-6-9 4-8 11-9 16-14L23-27C25-31 29-33 32-31L42-26.5C45-25 44-21.5 40-21.5L32-20.5C29-13 28-5 21 1 15 5.5 1 4-9 4.5-19 5.5-29 7-29 1Z" />
    <path d="M-28-3L-34-8-31 0Z" /><path d="M27-30L20-34 25-26Z" />
    <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
      <g strokeWidth="1.7"><path d="M28-31C25-38 18-40 15-49M22-39.5L14-41M17-44.5L10-48M30-32C30-39 26-43 28-52M28.5-41L35-46M27.5-46L22-52" /></g>
      <g strokeWidth="3.6">
        <g className="xm-legs-a"><path d="M18 0L31 5 41 0" /><path d="M13 3L25 12 36 13" /><path d="M-25 3L-36 11-47 10" /><path d="M-20 4L-29 15-39 19" /></g>
        <g className="xm-legs-b"><path d="M17 1L21 12 14 20" /><path d="M12 3L10 14 2 18" /><path d="M-24 3L-19 13-10 17" /><path d="M-20 4L-24 15-17 21" /></g>
      </g>
    </g>
    {pose}
  </g>
)
const Rim = ({ id }) => <defs><filter id={id} x="-20%" y="-30%" width="140%" height="160%"><feMorphology in="SourceAlpha" operator="dilate" radius=".7" result="a" /><feGaussianBlur in="a" stdDeviation=".7" result="b" /><feFlood floodColor="#ffcf7a" floodOpacity=".95" /><feComposite in2="b" operator="in" result="c" /><feOffset in="c" dy="-.8" result="d" /><feMerge><feMergeNode in="d" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
const Pair = ({ i }) => (
  <svg className="xm-piece" viewBox="-60 -60 120 90" width="120" height="90" aria-hidden="true"><Rim id={`xr${i}`} />
    <g filter={`url(#xr${i})`} fill="currentColor"><Deer x={7} y={-6} s={0.86} far /><Deer x={-3} y={3} s={0.92} />{i === 0 && <circle cx="37" cy="-19" r="2.6" fill="#ff4a3d" />}</g>
  </svg>
)
const Sleigh = () => (
  <svg className="xm-piece" viewBox="-60 -60 120 90" width="120" height="90" aria-hidden="true"><Rim id="xrs" />
    <g filter="url(#xrs)" fill="currentColor">
      {/* the sack, then the driver: hat, beard, coat and an arm to the reins */}
      <path d="M-40-8C-49-20-42-31-29-35L-27-39-34-46-25-44-19-47-20-39-18-35C-6-31-3-18-9-8Z" />
      <path d="M-4-6C-8-20-3-31 6-32 16-31 20-20 17-6Z" /><circle cx="8" cy="-36" r="6.5" /><path d="M.5-38C2-47 9-50 14-47 7-46 13-41 15.5-37Z" /><circle cx="14.5" cy="-47" r="2.2" /><path d="M10-24L27-20 27-16 9-17Z" />
      {/* the body, with a high back and a curled front, on its runner */}
      <path d="M-46-26C-50-27-51-21-46-19-45-6-40 8-24 10L22 10C36 10 42 0 43-10 44-18 38-21 35-17 34-14 38-13 37-10 33-4 25-6 16-6L-20-6C-29-6-33-12-36-20-38-26-42-28-46-26Z" />
      <path d="M-40 21L34 21C46 21 52 12 48 5M-24 10L-27 21M16 10L20 21" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </g>
  </svg>
)

const Moon = () => { const ref = useRef(null); useEffect(() => drawMoon(ref.current), []); return <div className="xm-moon"><canvas ref={ref} /></div> }

/* ---- on the card: snow along its top edge, and two strings of lights from the wreath to the corners */
const COLOURS = ['#ffcf6b', '#ff5a4f', '#5fe08a', '#9fdcff']
const swag = (x0, y0, x1, y1, dip, n, first) => Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n, u = 1 - t; return [u * u * x0 + 2 * u * t * ((x0 + x1) / 2) + t * t * x1, u * u * y0 + 2 * u * t * ((y0 + y1) / 2 + dip * 2) + t * t * y1, first + i] })
const RUNS = [[172, 12, 88, 7, 15, 4, 0], [88, 7, 9, 20, 13, 4, 4], [296, 12, 380, 7, 15, 4, 0], [380, 7, 459, 20, 13, 4, 4]]
const CAP = 'M3 25C2 9 12-3 30-5 44-12 60-7 74-9 92-14 108-8 124-9 142-14 158-9 176-8 196-13 214-10 234-10 254-13 270-7 290-9 308-14 326-8 344-9 362-14 380-7 398-8 414-12 430-9 440-5 458-3 467 9 465 25 462 14 454 7 443 5 432 9 424 3 412 5 400 11 390 4 376 5 362 9 352 2 338 4 322 10 312 4 298 4 280 8 262 3 246 4 230 8 214 3 198 4 184 9 172 3 158 4 142 10 132 4 116 4 102 9 92 3 78 5 64 11 54 4 42 5 30 9 24 3 18 9 10 13 6 17 3 25Z'
const Cap = () => (
  <svg className="xm-cap" viewBox="0 -20 468 80" preserveAspectRatio="xMidYMin meet" aria-hidden="true">
    <defs><linearGradient id="xm-s" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff" /><stop offset=".5" stopColor="#eaf3ff" /><stop offset="1" stopColor="#a9c6ea" /></linearGradient></defs>
    <g className="xm-snowcap"><path d={CAP} fill="#02060d" opacity=".35" transform="translate(0 2.5)" /><path d={CAP} fill="url(#xm-s)" /><path d="M14 4C22-2 34-2 46-6M66-5C84-9 100-6 118-6M150-7C162-9 172-5 186-7M284-6C304-10 320-6 336-6M352-7C368-10 384-4 402-5" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity=".9" /></g>
    {RUNS.map(([x0, y0, x1, y1, dip]) => <path key={x0 + '-' + x1} d={`M${x0} ${y0}Q${(x0 + x1) / 2} ${(y0 + y1) / 2 + dip * 2} ${x1} ${y1}`} fill="none" stroke="#1d3b2c" strokeWidth="1.5" />)}
  </svg>
)
const Bulbs = ({ colour }) => (
  <svg className="xm-cap xm-lights" viewBox="0 -20 468 80" preserveAspectRatio="xMidYMin meet" aria-hidden="true" style={{ '--t': `${-colour * 1.3}s` }}>
    {RUNS.flatMap((r) => swag(...r).filter(([, , i]) => i % 4 === colour).map(([x, y, i]) => (
      <g key={`${r[0]}${i}`} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} className="xm-bulb" style={{ '--c': COLOURS[i % 4], '--d': `${i * 110}ms` }}>
        <rect x="-1.6" y="-.5" width="3.2" height="3" rx=".8" fill="#24452f" /><path d="M0 11C-4 8-3.6 2.5 0 2 3.6 2.5 4 8 0 11Z" />
      </g>)))}
  </svg>
)

const CardTop = () => <><Cap />{COLOURS.map((c, i) => <Bulbs key={c} colour={i} />)}</>

const Sky = () => (
  <div className="xm-sky" aria-hidden="true">
    <canvas className="xm-aurora" /><Moon /><canvas className="xm-snow" /><canvas className="xm-dust" />
    <Pair i={0} /><Pair i={1} /><Sleigh />
  </div>
)
const Greeting = () => <p className="xm-wish" aria-hidden="true">Season&rsquo;s greetings</p>

export default { className: 'xm', Sky, CardTop, Badge: Wreath, Greeting, run: runChristmas }
