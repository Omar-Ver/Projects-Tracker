// The Ramadan look of the whole system: a mosque courtyard at night behind the pages, seen through three striped arches,
// with lanterns, orange trees and a tiled fountain. It stays still behind the scrolling page. The menu and top bar turn
// dark green and wood with sewn tent fabric hanging under them, and cards get a stepped roof edge; the cards themselves
// stay as they are, so numbers and tables read as always. The profile keeps its own room (Ramadan.jsx) and the Talent
// Pool its own sky: there only the menu and top bar change. Colours and cards: courtyard.css, switched on by data-look
// on <html>. The courtyard is a 3D model drawn beforehand (majlis/courtyard.webp). Nothing of it is printed.
import { useSystemLook } from './systemLook'
import './courtyard.css'

/** `full`: also behind the page, not only on the menu and top bar. */
export default function Courtyard({ full, onShown }) {
  useSystemLook('ramadan', full, onShown)
  if (!full) return null
  return (
    <div className="rm-sky" aria-hidden="true">
      <div className="rm-stage"><i className="rm-night" /><i className="rm-stars" /><i className="rm-crescent" /><i className="rm-court" /></div>
      <div className="rm-shade" />
    </div>
  )
}

/** The fabric under the top bar. */
export const Valance = () => <div className="rm-valance" aria-hidden="true" />

/** Room below each page, where the lanterns and the fountain show. */
export const CourtyardFoot = () => <div className="rm-foot" aria-hidden="true" />
