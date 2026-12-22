import { useEffect, useState } from 'react'
import { api } from '../api'
import { useSystem } from '../context'

/** Fired when notifications are marked as read, so the bell count reloads. */
export const NOTIFICATIONS_CHANGED = 'poms:notifications-changed'

/** Load the action list (optionally for one PO). */
export function useActions(poId) {
  const { version } = useSystem()
  const [data, setData] = useState(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let cancel = false
    api.get('/api/actions' + (poId ? `?poId=${poId}` : '')).then((d) => !cancel && setData(d)).catch(() => !cancel && setData(null))
    return () => { cancel = true }
  }, [poId, version, tick])
  // refresh every 5 minutes so the bell stays current
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 300000); return () => clearInterval(t) }, [])
  // reload when notifications are marked as read (bell count)
  useEffect(() => {
    const f = () => setTick((x) => x + 1)
    window.addEventListener(NOTIFICATIONS_CHANGED, f)
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, f)
  }, [])
  return data
}
