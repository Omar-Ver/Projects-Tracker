// The user's own arrangement of the Dashboard: card order, hidden cards, and the saved view it opens on.
// Kept on the server with their saved filters (its own scope), so it follows them to any computer.
import { api } from '../../api'

export const CARDS = [
  { key: 'attention', label: 'Needs attention', w: 12 },
  { key: 'revenue', label: 'Revenue', w: 8 },
  { key: 'budget', label: 'PO budget', w: 4 },
  { key: 'team', label: 'Team', w: 4 },
  { key: 'margin', label: 'Margin over the whole PO period', w: 4 },
  { key: 'upcoming', label: 'Coming up', w: 4 },
  { key: 'table', label: 'Projects, purchase orders and timeline', w: 12 },
]
export const DEFAULT_LAYOUT = { order: CARDS.map((c) => c.key), hidden: [], view: null }
const SCOPE = '/api/saved-filters?scope=dashboard-layout'

/** Whatever was saved, with cards added since at their usual place and unknown ones dropped. */
export function cleanLayout(l) {
  const known = CARDS.map((c) => c.key)
  const order = [...new Set((Array.isArray(l?.order) ? l.order : []).filter((k) => known.includes(k)))]
  known.forEach((k, i) => { if (!order.includes(k)) order.splice(Math.min(i, order.length), 0, k) })
  return { order, hidden: (Array.isArray(l?.hidden) ? l.hidden : []).filter((k) => known.includes(k)), view: l?.view ?? null }
}

export const loadLayout = () => api.get(SCOPE).then((list) => {
  const mine = list.find((f) => f.mine)
  try { return cleanLayout(mine ? JSON.parse(mine.filters) : null) } catch { return DEFAULT_LAYOUT }
}).catch(() => DEFAULT_LAYOUT)
export const saveLayout = (l) => api.post(SCOPE, { name: 'My dashboard', filters: JSON.stringify(l), shared: false })

/** Column spans (of 12) for the cards in this order, so every row is full whatever is hidden or moved. */
export function spans(keys) {
  const rows = []
  for (const k of keys) {
    const w = CARDS.find((c) => c.key === k).w, row = rows[rows.length - 1]
    if (row && row.w + w <= 12) { row.keys.push([k, w]); row.w += w } else rows.push({ w, keys: [[k, w]] })
  }
  return Object.fromEntries(rows.flatMap((r) => r.keys.map(([k, w]) => [k, r.w === 12 ? w : 12 / r.keys.length])))
}
// written out in full so Tailwind finds them; on tablets two small cards share a row
export const SPAN = { 4: 'xl:col-span-4', 6: 'xl:col-span-6', 8: 'md:col-span-2 xl:col-span-8', 12: 'md:col-span-2 xl:col-span-12' }
