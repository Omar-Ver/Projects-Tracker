// The Halloween look of the whole system, in the world this person picked: a still picture of it behind the pages (the same 3D
// model as their profile, seen from another spot), a dark shade so text stays readable, and a trim under the top bar. Nothing on
// these pages moves. Each world has a file and a stylesheet of its own (Road, Lake, Grove), so only the one in use downloads.
import { useEffect } from 'react'
import { useTheme } from '../../../context'
import { useSystemLook } from '../systemLook'

/** alwaysDark: this world's cards are dark for everyone; the person's own theme only makes them lighter or darker. */
export function world(name, alwaysDark) {
  return function Behind({ full, onShown }) {
    useSystemLook(name, full, onShown)
    const { forceDark } = useTheme()
    useEffect(() => { forceDark(alwaysDark && full); return () => forceDark(false) }, [full, forceDark])
    if (!full) return null
    return (
      <div className="hl-sky" aria-hidden="true">
        <div className="hl-stage"><i className="hl-pic" /></div>
        <div className="hl-shade" />
      </div>
    )
  }
}

export const Trim = () => <div className="hl-trim" aria-hidden="true" />
/** Room below each page, where the pumpkins show. */
export const HalloweenFoot = () => <div className="hl-foot" aria-hidden="true" />
