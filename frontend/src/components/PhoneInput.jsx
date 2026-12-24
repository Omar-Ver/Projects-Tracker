import { useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { COUNTRIES, join, phoneProblem, split } from '../lib/phone'

const option = (c) => <option key={c.code} value={c.code}>{c.name} (+{c.code})</option>

/** What is wrong with the number, said once they leave the box; and the props that box needs. */
export function usePhoneProblem(value, saved) {
  const [typing, setTyping] = useState(false)
  return [typing ? '' : phoneProblem(value, saved), { onFocus: () => setTyping(true), onLeave: () => setTyping(false) }]
}

/**
 * Country code, then the number. value / onChange: the whole number, "+20 1012345678". Typing or pasting one that starts
 * with + or 00 picks its country; a number whose country can't be told asks for it.
 */
export default function PhoneInput({ value, onChange, className = 'input', invalid, placeholder, label = 'Phone number', onFocus, onLeave, ...props }) {
  const [v, setV] = useState(() => split(value))
  const last = useRef(value || '')
  useEffect(() => { if ((value || '') !== last.current) { last.current = value || ''; setV(split(value)) } }, [value])
  const put = (code, number) => {
    setV({ code, number })
    const s = join(code, number)
    if (s !== last.current) { last.current = s; onChange(s) }
  }
  const type = (text) => {
    if (!/^[\s(]*(\+|00)/.test(text)) { put(v.code, text); return }
    const s = split(text)
    put(s.code, s.code ? s.number : text)
  }
  return (
    <span className={`ph ${className}`} data-invalid={!!invalid || undefined} onFocus={onFocus} onBlur={onLeave}>
      <span className="ph-cc"><span aria-hidden="true">{v.code ? `+${v.code}` : 'Code'}</span><ChevronDown aria-hidden="true" size={13} />
        <select value={v.code} onChange={(e) => put(e.target.value, v.number)} aria-label={`${label}: country code`} title="Country code" disabled={props.disabled}>
          {!v.code && <option value="">Choose the country</option>}
          <optgroup label="Used most">{COUNTRIES.often.map(option)}</optgroup><optgroup label="All countries">{COUNTRIES.rest.map(option)}</optgroup>
        </select></span>
      <input type="tel" inputMode="tel" autoComplete="off" value={v.number} onChange={(e) => type(e.target.value)} onBlur={() => v.code && !/[^0-9()\-\s.]/.test(v.number) && setV(split(join(v.code, v.number) || ''))}
        placeholder={placeholder || (v.code === '20' ? '10 1234 5678' : '')} aria-label={label} aria-invalid={!!invalid} maxLength={40} {...props} />
    </span>
  )
}
