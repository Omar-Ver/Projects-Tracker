// A sign-in page left open in a tab should cost the computer nothing: after a minute without mouse, touch or keyboard everything
// that only decorates stands still (data-rest on the page's root; login.css and the festive skies follow it), and goes on at the
// first touch. Never during the opening film.
const AFTER = 60000, SIGNS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']

export function restWhenIdle(root, after = AFTER) {
  let timer = 0, seen = 0
  const rest = () => { if (root.dataset.intro === 'completed') root.dataset.rest = ''; else arm() }
  const arm = () => { clearTimeout(timer); timer = setTimeout(rest, after) }
  const sign = () => {
    if (root.dataset.rest !== undefined) delete root.dataset.rest
    else if (performance.now() - seen < 1000) return   // a moving mouse sends hundreds of these
    seen = performance.now(); arm()
  }
  const how = { passive: true, capture: true }
  SIGNS.forEach((s) => addEventListener(s, sign, how)); arm()
  return () => { clearTimeout(timer); SIGNS.forEach((s) => removeEventListener(s, sign, how)) }
}
