/**
 * Runs something every so often while the page is on screen. In a tab nobody is looking at it waits, and catches up once
 * as soon as the tab is shown again. Returns the function that stops it.
 */
export function every(ms, run) {
  let due = false
  const t = setInterval(() => { if (document.hidden) due = true; else run() }, ms)
  const shown = () => { if (!document.hidden && due) { due = false; run() } }
  document.addEventListener('visibilitychange', shown)
  return () => { clearInterval(t); document.removeEventListener('visibilitychange', shown) }
}
