import { lazy as reactLazy } from 'react'

/**
 * React.lazy for a part of the app downloaded only when first shown. After an update the old files are gone, so a
 * tab left open from before reloads once to pick up the new version instead of failing.
 * name: for a named export (e.g. lazy(() => import('./x'), 'EditModal')).
 */
export function lazy(load, name) {
  return reactLazy(() => load().catch((e) => {
    if (sessionStorage.getItem('poms:reloaded')) throw e
    sessionStorage.setItem('poms:reloaded', '1'); window.location.reload(); return new Promise(() => {})
  }).then((m) => { sessionStorage.removeItem('poms:reloaded'); return name ? { default: m[name] } : m }))
}
