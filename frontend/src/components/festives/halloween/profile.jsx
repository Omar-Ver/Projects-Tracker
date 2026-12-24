// The Halloween profile: an enchanted portrait in one of three worlds. Scene is what is behind and in front of the page;
// Hero is the page's own first card (cover, picture, name, details), set out differently in each world: road, a gold arch beside an
// engraved plate; lake, a silver oval over the water; grove, two pages of an open spell book. Everything the plain card can do is here
// too. The worlds, frames and wand are 3D models drawn beforehand; engine.js moves them.
import { useEffect, useRef } from 'react'
import { AtSign, BadgeCheck, Camera, Mail, Pencil, Trash2 } from 'lucide-react'
import { ExtraStar } from '../../ExtraPermissions'
import { useReducedMotion } from '../../Festive'
import { play } from './engine'
import './profile.css'
import wand from './wand.webp'
import candle from './candle.webp'
import roadDark from './road/dark.webp'
import roadLit from './road/lit.webp'
import roadPage from './road/page.webp'
import roadFrame from './road/frame.webp'
import lakeDark from './lake/dark.webp'
import lakeLit from './lake/lit.webp'
import lakePage from './lake/page.webp'
import lakeFrame from './lake/frame.webp'
import groveDark from './grove/dark.webp'
import groveLit from './grove/lit.webp'
import grovePage from './grove/page.webp'
import groveFrame from './grove/frame.webp'

const ART = {
  road: { dark: roadDark, lit: roadLit, page: roadPage, frame: roadFrame, wish: 'The lamps are lit and the castle is awake' },
  lake: { dark: lakeDark, lit: lakeLit, page: lakePage, frame: lakeFrame, wish: 'The moon is up and the lake is listening' },
  grove: { dark: groveDark, lit: groveLit, page: grovePage, frame: groveFrame, wish: 'Your page in the book of spells is open' },
}

/** What the page's root element needs for a world: its name and its pictures (only the ones in use download). */
export const attrs = (style) => {
  const a = ART[style]
  return { 'data-hl': style, style: { '--dark': `url("${a.dark}")`, '--lit': `url("${a.lit}")`, '--page': `url("${a.page}")`, '--wand': `url("${wand}")`, '--candle': `url("${candle}")` } }
}

const CANDLES = [['71%', '30%', 1.15, '0s'], ['96.5%', '38%', 1.45, '-2.5s'], ['78.5%', '47%', 0.7, '-4s']]

export function Scene({ style }) {
  const ref = useRef(null)
  const calm = useReducedMotion()
  useEffect(() => play(ref.current.parentElement, style, calm), [style, calm])
  return (
    <>
      <div ref={ref} key={style} className="hw-scene festive-scene" aria-hidden="true">
        <div className="hw-stage">
          <i className="hw-dark" /><i className="hw-lit" /><canvas />
          <div className="hw-fogs"><i /><i /></div>
          {style === 'road' && CANDLES.map(([left, top, s, d]) => <b key={left} className="hw-candle" style={{ left, top, '--s': s, '--d': d }} />)}
        </div>
        <div className="hw-edges" />
      </div>
      <canvas key={`${style}-front`} className="hw-front" aria-hidden="true" />
    </>
  )
}

const RUNES = ['M-2 4V-4L2 0-2 1', 'M0 4V-4M-2.500-1 0-4 2.500-1', 'M-2 4V-4M2 4V-4M-2-1 2 1', 'M-2-4 2 0-2 4', 'M0-4 2.500 0 0 4-2.500 0Z', 'M0 4V-4M0-3 2.500-.5M0 0 2.500 2.500']
const FIGURE = 'M8 284C10 238 34 212 70 200 82 195 84 188 82 176 70 166 66 148 68 131 50 130 38 126 34 121 44 112 54 109 63 107 74 76 82 48 121 22 116 34 111 40 112 50 123 74 133 88 138 106 148 108 160 113 168 121 160 128 148 131 134 132 136 150 130 166 119 176 118 188 120 195 132 200 168 212 190 238 192 284Z'
const GLOW = { road: '#ffd48a', lake: '#f3d3ff', grove: '#cdf3ff' }

/** Until they add a picture: someone in a pointed hat against the moonlit world. */
function Stranger({ style }) {
  return (
    <div className="hw-sitter" role="img" aria-label="No profile picture yet"><i />
      <svg viewBox="0 0 200 280" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="hw-cloak" x1=".9" y1="0" x2=".2" y2="1"><stop offset="0" stopColor="#2a2136" /><stop offset=".4" stopColor="#110d1a" /><stop offset="1" stopColor="#05040a" /></linearGradient>
          <filter id="hw-rim" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.1" /></filter>
        </defs>
        <path d={FIGURE} fill="none" stroke={GLOW[style]} strokeWidth="4" filter="url(#hw-rim)" opacity=".85" transform="translate(1.5 -1)" />
        <path d={FIGURE} fill="url(#hw-cloak)" />
        <path d="M64 107C84 117 118 117 138 106L135 97C116 107 86 107 67 98Z" fill="#000" opacity=".5" />
        <path d="M100 200C88 224 84 252 86 284M100 200C116 226 120 252 118 284" stroke="#3a2f4a" strokeWidth="1.2" fill="none" opacity=".6" />
      </svg>
    </div>
  )
}

/** p: the profile; pick('AVATAR' | 'COVER') and remove(image, what) open the page's own dialogs; editTitle: the title form while editing. */
export function Hero({ style, p, firstName, canTitle, titleForm, editTitle, pick, remove }) {
  const art = ART[style]
  const extra = (p.extraPermissions || []).map((x) => x.label).join(', ')
  const portrait = (
    <div className="hw-portrait">
      <div className="hw-ring" aria-hidden="true">
        <svg className="hw-runes" viewBox="-100 -100 200 200">
          <circle r="96" fill="none" stroke="currentColor" strokeWidth=".7" /><circle r="83" fill="none" stroke="currentColor" strokeWidth=".5" />
          {Array.from({ length: 24 }, (_, i) => <g key={i} transform={`rotate(${i * 15}) translate(0 -89.5)`}><path d={RUNES[i % 6]} fill="none" stroke="currentColor" strokeWidth=".9" /></g>)}
          <path d="M0-72 9-22 51-51 22-9 72 0 22 9 51 51 9 22 0 72-9 22-51 51-22 9-72 0-22-9-51-51-9-22Z" fill="none" stroke="currentColor" strokeWidth=".5" />
        </svg>
      </div>
      <div className="hw-aura" aria-hidden="true" />
      <div className="hw-pic">{p.avatar ? <img src={p.avatar.url} alt="Your profile picture" /> : <Stranger style={style} />}<i className="hw-sheen" /></div>
      <img className="hw-frame" src={art.frame} alt="" />
      <button type="button" className="hw-cam" onClick={() => pick('AVATAR')} title="Profile picture (square)" aria-label={p.avatar ? 'Change your profile picture' : 'Add a profile picture'}><Camera size={16} /></button>
    </div>
  )
  const magic = <div className="hw-wand" aria-hidden="true"><i /><b /></div>
  const cover = (
    <div className="hw-cover">
      {p.cover ? <img src={p.cover.url} alt="Your cover" /> : <i />}
      <div className="hw-tools">
        <button type="button" onClick={() => pick('COVER')}><Camera size={14} />{p.cover ? 'Change cover' : 'Add a cover'}</button>
        {p.cover && <button type="button" onClick={() => remove(p.cover, 'your cover picture')} aria-label="Remove the cover picture"><Trash2 size={14} /></button>}
      </div>
    </div>
  )
  const name = (
    <>
      <h2 className={`hw-name ${extra ? 'hw-extra' : ''}`}>{p.fullName}
        {extra && <span className="ml-2 inline-block align-middle" role="img" title={`On top of the role: ${extra}`} aria-label={`Has permissions on top of the role: ${extra}`}><ExtraStar className="h-5 w-5" /></span>}</h2>
      {titleForm || ((p.title || canTitle) && (
        <p className="hw-title"><span>{p.title ? <b>{p.title}</b> : 'No title yet'}</span>
          {canTitle && <button type="button" onClick={editTitle} aria-label="Change your title" title="Change your title"><Pencil size={14} /></button>}</p>
      ))}
      <p className="hw-role">Role: {p.roleLabel} {p.avatar && <button type="button" className="hw-link" onClick={() => remove(p.avatar, 'your profile picture')}>Remove picture</button>}</p>
    </>
  )
  const signIn = p.username.includes('@')
  const facts = (
    <>
      <dl className="hw-facts">
        {[[BadgeCheck, 'HR code', p.hrCode], [Mail, 'Email', p.email || (signIn ? p.username : null)], [AtSign, 'Username', p.loginName || (signIn ? null : p.username)]].map(([Icon, label, value]) => (
          <div key={label}><Icon size={18} aria-hidden="true" /><span><dt>{label}</dt><dd className={value ? '' : 'hw-none'}>{value || 'Not set yet'}</dd></span></div>
        ))}
      </dl>
      <p className="hw-note">Your name, HR code and email are kept by your administrator: ask them if something needs changing.</p>
    </>
  )
  return (
    <>
      <div className="hw-hello"><p>All Hallows&rsquo; Eve</p><h1>Happy Halloween, {firstName}</h1><span>{art.wish}</span></div>
      <section key={style} className={`hw-hero hw-${style}`}>
        {style === 'road' && <>{portrait}{magic}<div className="hw-plate">{cover}<div className="hw-body">{name}{facts}</div></div></>}
        {style === 'lake' && <div className="hw-plate">{cover}<div className="hw-body">{portrait}{magic}<div className="hw-names">{name}</div>{facts}</div></div>}
        {style === 'grove' && <div className="hw-book"><div className="hw-page hw-left"><p className="hw-caption">The keeper of this page</p>{portrait}{magic}</div><div className="hw-page hw-right">{cover}{name}{facts}</div></div>}
      </section>
    </>
  )
}
