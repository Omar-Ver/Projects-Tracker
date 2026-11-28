// Brand colour palettes. Every `indigo-*` class in the UI is wired to CSS variables
// (see tailwind.config.js), so switching the palette here re-colours the whole app.
export const PALETTES = {
  // Advansys ESC: cyan #00A3E0 (500) / sky #38BDF8 accents, deep navy #0A2240 (950)
  advansys: ['#e6f6fc', '#c4ebf9', '#8fd8f3', '#38bdf8', '#14ade6', '#00a3e0', '#0086bd', '#006b99', '#0b5079', '#0b3a5e', '#0a2240'],
  indigo: ['#eef2ff', '#e0e7ff', '#c7d2fe', '#a5b4fc', '#818cf8', '#6366f1', '#4f46e5', '#4338ca', '#3730a3', '#312e81', '#1e1b4b'],
  blue: ['#eff6ff', '#dbeafe', '#bfdbfe', '#93c5fd', '#60a5fa', '#3b82f6', '#2563eb', '#1d4ed8', '#1e40af', '#1e3a8a', '#172554'],
  sky: ['#f0f9ff', '#e0f2fe', '#bae6fd', '#7dd3fc', '#38bdf8', '#0ea5e9', '#0284c7', '#0369a1', '#075985', '#0c4a6e', '#082f49'],
  teal: ['#f0fdfa', '#ccfbf1', '#99f6e4', '#5eead4', '#2dd4bf', '#14b8a6', '#0d9488', '#0f766e', '#115e59', '#134e4a', '#042f2e'],
  emerald: ['#ecfdf5', '#d1fae5', '#a7f3d0', '#6ee7b7', '#34d399', '#10b981', '#059669', '#047857', '#065f46', '#064e3b', '#022c22'],
  violet: ['#f5f3ff', '#ede9fe', '#ddd6fe', '#c4b5fd', '#a78bfa', '#8b5cf6', '#7c3aed', '#6d28d9', '#5b21b6', '#4c1d95', '#2e1065'],
  rose: ['#fff1f2', '#ffe4e6', '#fecdd3', '#fda4af', '#fb7185', '#f43f5e', '#e11d48', '#be123c', '#9f1239', '#881337', '#4c0519'],
  amber: ['#fffbeb', '#fef3c7', '#fde68a', '#fcd34d', '#fbbf24', '#f59e0b', '#d97706', '#b45309', '#92400e', '#78350f', '#451a03'],
  slate: ['#f8fafc', '#f1f5f9', '#e2e8f0', '#cbd5e1', '#94a3b8', '#64748b', '#475569', '#334155', '#1e293b', '#0f172a', '#020617'],
}

const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]

const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16)
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`
}

export function applyBrand(name) {
  const palette = PALETTES[name] || PALETTES.advansys
  const root = document.documentElement
  const vars = Object.fromEntries(SHADES.map((s, i) => [`--brand-${s}`, rgb(palette[i])]))
  Object.entries(vars).forEach(([k, v]) => root.style.setProperty(k, v))
  // remembered so index.html can paint the right colour before the app loads
  try { localStorage.setItem('poms-brand-vars', JSON.stringify(vars)) } catch { /* storage unavailable */ }
}

export const swatch = (name) => (PALETTES[name] || PALETTES.advansys)[6]
