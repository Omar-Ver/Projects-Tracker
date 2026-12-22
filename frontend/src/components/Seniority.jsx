import { useState } from 'react'

/** The usual seniority levels; anything else is typed in as a custom level. */
export const SENIORITY_LEVELS = ['Junior', 'Mid', 'Senior']

/**
 * Seniority picker: Junior, Mid or Senior, or "Custom…" to type a custom level (e.g. Lead, Principal). empty: what no choice means.
 * value / onChange work with the plain text ('' = not set).
 */
export function SeniorityInput({ value, onChange, className = 'input', empty = 'Not set' }) {
  const known = SENIORITY_LEVELS.find((l) => l.toLowerCase() === (value || '').trim().toLowerCase())
  const [typing, setCustom] = useState(false)
  const custom = typing || (!!value && !known)   // also for one filled in later
  const pick = (e) => {
    const v = e.target.value
    if (v === '__other__') { setCustom(true); onChange(known ? '' : value || '') }
    else { setCustom(false); onChange(v) }
  }
  return (
    <div className="flex gap-2">
      <select className={`${className} ${custom ? 'w-36 shrink-0' : ''}`} value={custom ? '__other__' : known || ''} onChange={pick} aria-label="Seniority">
        <option value="">{empty}</option>
        {SENIORITY_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
        <option value="__other__">Custom…</option>
      </select>
      {custom && <input className={`${className} min-w-0 flex-1`} value={value || ''} maxLength={50} autoFocus={typing} placeholder="e.g. Lead, Principal"
        onChange={(e) => onChange(e.target.value)} aria-label="Custom seniority" />}
    </div>
  )
}

/** Colours per level: teal → indigo → amber as seniority grows; a custom level is neutral. */
const LEVEL_STYLE = {
  Junior: { step: 1, pill: 'bg-teal-50 text-teal-700 ring-teal-600/20 dark:bg-teal-500/10 dark:text-teal-300 dark:ring-teal-400/30', bar: 'bg-teal-500 dark:bg-teal-400' },
  Mid: { step: 2, pill: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-400/30', bar: 'bg-indigo-500 dark:bg-indigo-400' },
  Senior: { step: 3, pill: 'bg-amber-50 text-amber-800 ring-amber-600/25 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/30', bar: 'bg-amber-500 dark:bg-amber-400' },
}
const CUSTOM_STYLE = 'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-500/30'

/** The level word in a job title ("Senior QA Engineer"), as the server reads it; '' when there is none, or more than one. */
export const levelInTitle = (t) => {
  const found = new Set([...String(t || '').matchAll(/(?<![\p{L}\p{N}])(senior|junior|sr|jr|mid)(?![\p{L}\p{N}])/giu)].map((m) => ({ s: 'Senior', j: 'Junior', m: 'Mid' })[m[1][0].toLowerCase()]))
  return found.size === 1 ? [...found][0] : ''
}

/** The level as one of Junior / Mid / Senior (any letter case), or null for a custom level. */
export const knownLevel = (s) => SENIORITY_LEVELS.find((l) => l.toLowerCase() === (s || '').trim().toLowerCase()) || null

/**
 * A coloured seniority pill with a small 3-step meter (Junior 1, Mid 2, Senior 3); a custom level shows a star.
 * size "sm" for lists and tables, "md" next to a profile title. Nothing when no seniority is set.
 */
export function SeniorityBadge({ value, size = 'sm', className = '' }) {
  if (!value || !value.trim()) return null
  const lvl = knownLevel(value)
  const s = lvl && LEVEL_STYLE[lvl]
  const md = size === 'md'
  return (
    <span title={`Seniority: ${lvl || value.trim()}`}
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-semibold ring-1 ring-inset ${md ? 'px-2.5 py-0.5 text-xs' : 'px-2 py-px text-[11px]'} ${s ? s.pill : CUSTOM_STYLE} ${className}`}>
      {s ? (
        <span className="flex items-end gap-[2px]" aria-hidden="true">
          {[1, 2, 3].map((i) => <span key={i} className={`w-[3px] rounded-sm ${i <= s.step ? s.bar : 'bg-current opacity-20'}`} style={{ height: `${(md ? 4 : 3) + i * (md ? 3 : 2.5)}px` }} />)}
        </span>
      ) : <span aria-hidden="true">★</span>}
      {lvl || value.trim()}
    </span>
  )
}
