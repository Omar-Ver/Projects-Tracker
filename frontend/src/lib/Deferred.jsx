import { Suspense, useEffect, useState } from 'react'

/**
 * Shows a lazily loaded pop-up only once it has been opened, then keeps it mounted (closed) like before, so anything
 * it remembers between openings, such as a half-filled form, stays. Until the first opening nothing is downloaded.
 */
export default function Deferred({ open, children }) {
  const [seen, setSeen] = useState(!!open)
  useEffect(() => { if (open) setSeen(true) }, [open])
  return seen || open ? <Suspense fallback={null}>{children}</Suspense> : null
}
