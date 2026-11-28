// Formatting helpers. Currency and regional format come from the company Settings
// (applied by SettingsProvider through setFormatDefaults).
let defaults = { currency: 'USD', locale: 'en-US' }

export function setFormatDefaults(next) {
  defaults = { ...defaults, ...Object.fromEntries(Object.entries(next).filter(([, v]) => v)) }
}

export const defaultCurrency = () => defaults.currency

export function money(v, currency, compact = false) {
  const n = Number(v ?? 0)
  const cur = currency && currency !== 'MIXED' ? currency : defaults.currency
  try {
    return new Intl.NumberFormat(defaults.locale, {
      style: 'currency',
      currency: cur,
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 1 : 2,
      minimumFractionDigits: compact ? 0 : 2,
    }).format(n)
  } catch {
    return `${cur} ${n.toFixed(2)}`
  }
}

export function fmtDate(iso) {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(defaults.locale, { day: '2-digit', month: 'short', year: 'numeric' })
}

export function fmtDateTime(iso) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString(defaults.locale, { dateStyle: 'medium', timeStyle: 'short' })
}

export function monthName(m) {
  return new Date(2000, m - 1, 1).toLocaleString(defaults.locale, { month: 'long' })
}

export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return dt.toISOString().slice(0, 10)
}

export function todayIso() {
  const d = new Date()
  const off = d.getTimezoneOffset()
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10)
}

/** Short number without currency, e.g. 349.5M, 1.2K, 980. */
export function compactNumber(v) {
  try {
    return new Intl.NumberFormat(defaults.locale, { notation: 'compact', maximumFractionDigits: 1 }).format(Number(v ?? 0))
  } catch {
    return String(v)
  }
}

/** Amount with 2 decimals and no currency symbol, e.g. 1,146,402.00 */
export function plainAmount(v) {
  return new Intl.NumberFormat(defaults.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v ?? 0))
}
