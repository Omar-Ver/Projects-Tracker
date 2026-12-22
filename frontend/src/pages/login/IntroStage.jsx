import { SkipForward, Square, Volume2, VolumeX } from 'lucide-react'
import { BrandName, Mark, MOTTO } from './Brand'

/** What the opening film shows over the scene, and its controls. How it moves is in intro.js. */
export default function IntroStage({ name, logo, sound, onSound, onStop, onSkip }) {
  return (
    <div className="lgn-intro" data-i="intro" role="dialog" aria-label={`${name} introduction`}>
      <div className="lgn-stage" data-i="stage">
        <span className="lgn-halo" data-i="halo" />
        <Mark logo={logo} name={name} className="lgn-reveal" data-i="reveal" />
        {logo && <>
          <span className="lgn-edge lgn-edgeglow" data-i="edge" />
          <span className="lgn-edge" data-i="edge" />
          <span className="lgn-sweep"><i data-i="sweep" /></span>
        </>}
      </div>
      <div className="lgn-name" data-i="title" aria-hidden="true"><BrandName name={name} animated /></div>
      <p className="lgn-tag" data-i="tagline" aria-hidden="true">
        {MOTTO.map((w, i) => <span key={w}>{i > 0 && <> <span data-i="motto">·</span> </>}<span data-i="motto">{w}</span></span>)}
      </p>
      <div className="lgn-ctl" data-i="controls">
        <button type="button" className="lgn-ic" onClick={onSound} aria-pressed={sound} aria-label="Sound" title={sound ? 'Turn sound off' : 'Turn sound on'}>
          {sound ? <Volume2 className="lgn-i" /> : <VolumeX className="lgn-i" />}
        </button>
        <button type="button" onClick={onStop} aria-label="Stop intro"><Square className="lgn-i" />Stop</button>
        <button type="button" onClick={onSkip} data-i="skip">Skip intro<SkipForward className="lgn-i" /></button>
      </div>
    </div>
  )
}
