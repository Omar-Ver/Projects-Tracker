// Behind the Christmas profile page: an evening in a log cabin. A field-stone fireplace with stockings and candles, red
// curtains, windows onto a snowy night, a wooden floor with a rug, and in front of it the Christmas tree with its lights.
//
// The room is a real 3D model whose light was worked out beforehand (path traced), so nothing heavy runs here. It is
// one view in three lights (room/*.webp): dim, with the tree lit, and with the fire flaring up. The first fades to the
// second when the tree lights up, and the third comes and goes with the flames. The window panes are see-through: the
// snow, the stars and the shooting stars are outside, behind the picture. People who ask for less motion get it still.
import { useEffect, useRef } from 'react'
import { useReducedMotion } from '../Festive'
import { ChristmasTree } from './ChristmasTree'
import dim from './room/dim.webp'
import lit from './room/lit.webp'
import fire from './room/fire.webp'
import outside from './room/outside.webp'
import './cozyRoom.css'

// places in the picture, in % of its width and height
const WINDOWS = [[21.9, 14, '4%'], [46.8, 14, '27%'], [85.6, 14, '58%']]   // left, top, which part of the view
const BULBS = [[21.43, 14.51], [23.15, 13.92], [24.86, 14.13], [26.57, 13.73], [28.29, 13.78], [30.00, 13.81], [31.71, 14.10], [33.43, 14.11], [35.14, 14.46], [46.81, 14.08], [48.53, 14.40], [50.24, 13.68], [51.95, 13.83], [53.67, 13.34], [55.38, 13.80], [57.10, 14.14], [58.81, 14.47], [60.52, 14.77], [86.15, 14.06], [87.81, 13.84], [89.47, 13.95], [91.13, 13.48], [92.79, 13.20], [94.46, 13.27], [96.12, 13.68], [97.78, 13.87], [99.44, 14.69], [64.33, 42.89], [65.47, 42.40], [66.60, 42.85], [67.73, 43.39], [68.87, 45.42], [70.00, 44.00], [71.13, 44.73], [72.27, 43.77], [73.40, 43.01], [74.53, 42.38], [75.67, 42.50], [76.80, 42.50], [77.93, 44.16], [79.07, 44.30], [80.20, 45.16], [81.33, 44.45], [82.47, 44.86], [83.60, 43.73], [84.73, 43.58], [85.87, 42.90], [87.00, 41.64], [78.96, 25.42], [76.02, 21.31], [72.83, 24.80], [73.54, 31.88], [77.76, 32.20], [78.54, 25.61], [76.02, 21.14], [73.01, 24.92], [73.65, 31.64], [77.80, 32.31], [79.09, 25.36], [76.02, 21.12], [72.39, 24.49], [73.95, 30.97], [77.70, 32.03]]
const CANDLES = [[28.71, 47.12], [53.82, 47.12], [92.51, 47.12], [65.65, 34.98], [67.14, 36.99], [68.29, 38.29], [85.42, 35.84], [84.05, 37.86], [82.72, 34.40], [65.44, 73.56]]

export function CozyRoom() {
  const reduced = useReducedMotion()
  const flare = useRef(null)
  return (
    <div className="festive-scene cr-scene" aria-hidden="true">
      <div className="cr-stage">
        {WINDOWS.map(([x, y, part], i) => (
          <div key={i} className="cr-view" style={{ left: `${x}%`, top: `${y}%` }}>
            {!reduced && <span className="cr-shoot" style={{ animationDelay: `${2 + i * 5.3}s` }} />}
            <i style={{ backgroundImage: `url(${outside})`, backgroundPositionX: part }} />
          </div>
        ))}
        <Snowfall reduced={reduced} />
        <img src={dim} alt="" className="cr-room" />
        <img src={lit} alt="" className={`cr-room ${reduced ? '' : 'cr-lit'}`} />
        <img src={fire} alt="" ref={flare} className="cr-room" style={{ opacity: 0.5 }} />
        <Flames reduced={reduced} flare={flare} />
        {BULBS.map(([x, y], i) => i % 2 === 0 && <b key={i} className="cr-bulb" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${-(i * 1.37) % 5}s`, animationDuration: `${3.2 + (i % 5) * 0.6}s` }} />)}
        {CANDLES.map(([x, y], i) => <b key={i} className="cr-candle" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${-i * 0.83}s`, animationDuration: `${2.1 + (i % 4) * 0.35}s` }} />)}
      </div>
      <div className="cr-shade" />
      <div className="cr-under-tree" />
      <ChristmasTree reduced={reduced} />
      {!reduced && <div className="cr-motes">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ left: `${(i * 37 + 9) % 100}%`, top: `${35 + (i * 23) % 60}%`, animationDelay: `${-i * 1.7}s`, animationDuration: `${13 + (i % 5) * 2}s` }} />)}</div>}
      <div className="cr-edges" />
    </div>
  )
}

/** Snow outside the windows: seen through the panes only, near flakes larger and faster. 30 pictures a second. */
function Snowfall({ reduced }) {
  const ref = useRef(null)
  useEffect(() => {
    const c = ref.current, g = c.getContext('2d')
    let w = 0, h = 0, raf = 0, odd = 0, flakes = []
    const size = () => {
      w = c.width = c.offsetWidth; h = c.height = c.offsetHeight
      flakes = Array.from({ length: 260 }, () => { const z = Math.random() ** 1.8; return { x: Math.random() * w, y: Math.random() * h, r: 0.7 + z * 2.6, v: (0.35 + z * 1.3) * h / 380, p: Math.random() * 6.28, a: 0.45 + z * 0.5 } })
      if (reduced) draw(0)
    }
    const draw = (t) => {
      g.clearRect(0, 0, w, h); g.fillStyle = '#eef4ff'
      for (const f of flakes) { g.globalAlpha = f.a; g.beginPath(); g.arc(f.x + Math.sin(t / 1300 + f.p) * 7, f.y, f.r, 0, 6.283); g.fill() }
    }
    const step = (t) => {
      raf = requestAnimationFrame(step)
      if (odd++ % 2) return
      for (const f of flakes) { f.y += f.v * 2; f.x += f.v * 0.36; if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w } if (f.x > w + 8) f.x = -8 }
      draw(t)
    }
    const seen = new ResizeObserver(size); seen.observe(c)
    if (!reduced) raf = requestAnimationFrame(step)
    return () => { cancelAnimationFrame(raf); seen.disconnect() }
  }, [reduced])
  return <canvas ref={ref} className="cr-snow" />
}

const VERTEX = 'attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}'
// tongues of fire: noise that streams upwards, thinned towards the top and the sides, coloured by its heat; and sparks
const FRAGMENT = `precision highp float;varying vec2 v;uniform float t;
float h(vec2 p){p=fract(p*vec2(127.1,311.7));p+=dot(p,p+34.5);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float f(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return s;}
float tongue(vec2 u,float c,float w,float top,float s){float y=u.y/top;vec2 q=vec2((u.x-c)*5.,u.y*2.6-t*1.5)+s;float b=(f(q+f(q*1.3-t*.4)*.9)-.48);
 float x=(u.x-c+b*.34*y)/w;float body=1.-abs(x)/(max(.0,1.-y*.92)*(.35+.65*smoothstep(0.,.22,y))+.001);return clamp(body*1.15+b*1.7*(.4+y),0.,1.)*smoothstep(1.02,.55,y+b*.5)*smoothstep(-.02,.07,u.y);}
void main(){vec2 u=v;float a=tongue(u,.5,.3,.86,0.);a=max(a,tongue(u,.31,.17,.55,7.3)*.95);a=max(a,tongue(u,.7,.18,.62,3.1)*.95);a=max(a,tongue(u,.42,.14,.72,12.)*.9);a=max(a,tongue(u,.6,.13,.7,17.)*.9);
 float e=a*a;float q=a*(.62+.5*f(vec2(u.x*7.,u.y*4.-t*1.9)))*(1.08-.42*u.y);float z=q*q;vec3 c=vec3(1.45*q,.98*z+.1*q,.42*z*z*z)*smoothstep(.04,.4,a);
 vec2 g=vec2(u.x*13.+sin(u.y*9.+t)*.5,u.y*9.-t*2.1);vec2 i=floor(g),r=fract(g)-.5;float k=h(i);if(k>.955){float d=length(r-vec2(k*8.-7.8,.1)*.6);c+=vec3(1.,.5,.14)*smoothstep(.085,.0,d)*(1.-u.y)*smoothstep(.2,.4,u.y);}
 c+=vec3(.5,.17,.03)*.3*exp(-dot((u-vec2(.5,.25))*vec2(2.6,2.4),(u-vec2(.5,.25))*vec2(2.6,2.4)));
 float edge=smoothstep(0.,.1,u.x)*smoothstep(1.,.9,u.x)*smoothstep(1.,.86,u.y);gl_FragColor=vec4(min(c*vec3(1.,.86,.8),1.)*edge,.8*smoothstep(.1,.6,a)*edge);}`

/** The fire: drawn by the graphics chip at a small size, laid over the bricks behind it. It also says how bright the room is. */
function Flames({ reduced, flare }) {
  const ref = useRef(null)
  useEffect(() => {
    const c = ref.current, g = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false })
    let raf = 0, odd = 0, at = null
    if (g) {
      const p = g.createProgram()
      for (const [kind, src] of [[g.VERTEX_SHADER, VERTEX], [g.FRAGMENT_SHADER, FRAGMENT]]) { const s = g.createShader(kind); g.shaderSource(s, src); g.compileShader(s); g.attachShader(p, s) }
      g.linkProgram(p)
      if (g.getProgramParameter(p, g.LINK_STATUS)) {
        g.useProgram(p); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW)
        g.enableVertexAttribArray(0); g.bindAttribLocation(p, 0, 'p'); g.vertexAttribPointer(g.getAttribLocation(p, 'p'), 2, g.FLOAT, false, 0, 0); at = g.getUniformLocation(p, 't')
      }
    }
    const frame = (s) => { if (at) { g.uniform1f(at, s); g.drawArrays(g.TRIANGLES, 0, 3) } }
    const step = (now) => {
      raf = requestAnimationFrame(step)
      if (odd++ % 2) return
      const s = now / 1000
      frame(s % 600)
      // the glow on the walls wavers with the flames, never evenly
      flare.current.style.opacity = (0.52 + 0.2 * Math.sin(s * 2.3) * Math.sin(s * 1.31 + 1) + 0.13 * Math.sin(s * 7.1 + 2 * Math.sin(s * 1.7)) + 0.08 * Math.sin(s * 13.7)).toFixed(3)
    }
    if (reduced) frame(4); else raf = requestAnimationFrame(step)
    // the drawing context itself is left to the browser: React may start this again on the same canvas
    return () => cancelAnimationFrame(raf)
  }, [reduced, flare])
  return <canvas ref={ref} width={200} height={210} className="cr-flames" />
}
