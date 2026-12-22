/** The company name with its last word in colour ("Advansys ESC"); each word can be animated on its own. */
export function BrandName({ name, animated = false }) {
  const words = name.trim().split(/\s+/)
  return words.map((w, i) => {
    const word = i > 0 && i === words.length - 1 ? <b>{w}</b> : w
    return <span key={i}>{i > 0 && ' '}{animated ? <span data-i="word">{word}</span> : word}</span>
  })
}

/** The logo from Settings, unchanged; without one, the company's first letter. */
export function Mark({ logo, name, className = '', ...rest }) {
  return logo
    ? <img src={logo} alt={rest['data-i'] === 'card-logo' ? `${name} logo` : ''} className={`lgn-mark object-contain ${className}`} draggable="false" {...rest} />
    : <span className={`lgn-letter ${className}`} aria-hidden="true" {...rest}>{name.charAt(0)}</span>
}

export const MOTTO = ['Precision', 'Intelligence', 'Engineering']
