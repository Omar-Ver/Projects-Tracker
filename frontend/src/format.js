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

/** Headcount can be fractional (PO Qty ÷ months): show up to 2 decimals, no trailing zeros (2.333333 -> "2.33", 3 -> "3"). */
export function fmtHc(v) {
  return String(Math.round(Number(v ?? 0) * 100) / 100)
}

/** Billable units = headcount × months (= PO Qty), rounded to 3 decimals like the server. */
export function lineUnits(headcount, months) {
  return Math.round(Number(headcount || 0) * months * 1000) / 1000
}

/** Line budget = rate × headcount × PO months (same rounding as the server). */
export function lineBudgetOf(rate, headcount, months) {
  return Number(rate || 0) * lineUnits(headcount, months)
}

/**
 * Contract end from the hire date (same rule as the server): one-year terms renewed yearly, so the end of the
 * term in progress today (joined 1 Feb 2025 -> 31 Jan 2026, then 31 Jan 2027 …). A 29 Feb hire ends on 28 Feb.
 */
export function contractEndFromHire(hireIso, todayIsoStr) {
  if (!hireIso) return ''
  const [y, m, d] = hireIso.split('-').map(Number)
  const leap = (yr) => (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0
  const termEnd = (n) => {
    let ay = y + n, am = m, ad = d
    if (m === 2 && d === 29 && !leap(ay)) { am = 3; ad = 1 }
    const dt = new Date(Date.UTC(ay, am - 1, ad))
    dt.setUTCDate(dt.getUTCDate() - 1)
    return dt.toISOString().slice(0, 10)
  }
  const today = todayIsoStr || hireIso
  let n = 1, end = termEnd(1)
  while (end < today && n < 100) end = termEnd(++n)
  return end
}

/** A position's ID, e.g. POS-0063 (the same as the server's VacantPosition.code): the same in every status, never used again. */
export const posId = (id) => (id == null ? '' : `POS-${String(id).padStart(4, '0')}`)

/** Whether a position is one of the IDs typed: POS-0063, pos 63, #63 or part of the number; several with commas or spaces. */
export function matchesPosId(id, typed) {
  const terms = String(typed || '').toUpperCase().replace(/POS[\s-]*/g, 'POS-').split(/[\s,;]+/).filter(Boolean)
  return terms.some((t) => {
    const exact = t.match(/^(?:POS-|#)0*(\d+)$/)
    return exact ? String(id) === exact[1] || posId(id).startsWith(t) : posId(id).includes(t)
  })
}
