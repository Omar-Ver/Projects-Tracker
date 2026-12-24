// The festive designs of the sign-in page. The server says which festive is on (public settings: festive, the same day and
// switch as Settings -> Festive designs); its design downloads only then. To add one: a file beside Christmas.jsx with the same
// slots, and a line in DESIGNS. Without one, or if it cannot be loaded, people get the everyday page.
import { Component, useEffect, useState } from 'react'

const DESIGNS = {
  christmas: () => import('./Christmas'),
  ramadan: () => import('./Ramadan'),
  halloween: () => import('./Halloween').then((m) => m.pictures.then(() => m)),
}

const KEPT = 'poms.login.festive'   // last time's answer, so the page doesn't change its clothes in front of you
const remembered = () => { try { return localStorage.getItem(KEPT) || '' } catch { return '' } }

/**
 * festive: what the server says ('' = none, undefined = not known yet). Returns the design (or null) and whether that is
 * settled. filming(): the opening film is running, and the page must not change under it.
 */
export function useSeason(festive, filming) {
  const known = festive !== undefined, key = known ? festive : remembered()
  const [got, setGot] = useState({ key: '', design: null })
  useEffect(() => {
    if (known) try { localStorage.setItem(KEPT, key) } catch { /* private mode */ }
    let gone = false
    const wear = (design) => { if (!gone && !filming()) setGot({ key, design }) }
    if (Object.hasOwn(DESIGNS, key)) DESIGNS[key]().then((m) => wear(m.default)).catch(() => wear(null)); else wear(null)
    return () => { gone = true }
  }, [key, known]) // eslint-disable-line react-hooks/exhaustive-deps
  return { design: got.design, ready: known && got.key === key }
}

/** A piece of a design. If drawing it fails it is left out: decoration must never keep anyone from signing in. */
export class Decor extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { const { of: Piece } = this.props; return Piece && !this.state.failed ? <Piece /> : null }
}
