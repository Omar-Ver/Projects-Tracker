// Puts a festive look of the whole system on <html> while it is shown: data-look names it for its colours, and
// data-look-page says whether it is also behind the page ("full") or only on the menu and top bar ("frame").
import { useLayoutEffect } from 'react'

/** onShown(true): its colours are here, so the menu and top bar can turn dark with it. */
export function useSystemLook(name, full, onShown) {
  useLayoutEffect(() => {
    const d = document.documentElement.dataset
    d.look = name
    onShown(true)
    return () => { delete d.look; delete d.lookPage; onShown(false) }
  }, [name, onShown])
  useLayoutEffect(() => { document.documentElement.dataset.lookPage = full ? 'full' : 'frame' }, [full])
}
