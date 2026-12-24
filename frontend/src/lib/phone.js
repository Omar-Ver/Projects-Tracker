// Phone numbers are "+country number", e.g. "+20 1012345678". The server's own check is Phones.java.
const LIST = '20EG 966SA 971AE 965KW 974QA 973BH 968OM 962JO|1US-CA 7RU-KZ 27ZA 30GR 31NL 32BE 33FR 34ES 36HU 39IT-VA 40RO 41CH 43AT 44GB 45DK 46SE 47NO 48PL 49DE 51PE 52MX 53CU 54AR 55BR 56CL 57CO 58VE 60MY 61AU 62ID 63PH 64NZ 65SG 66TH 81JP 82KR 84VN 86CN 90TR 91IN 92PK 93AF 94LK 95MM 98IR 211SS 212MA 213DZ 216TN 218LY 220GM 221SN 222MR 223ML 224GN 225CI 226BF 227NE 228TG 229BJ 230MU 231LR 232SL 233GH 234NG 235TD 236CF 237CM 238CV 239ST 240GQ 241GA 242CG 243CD 244AO 245GW 246IO 248SC 249SD 250RW 251ET 252SO 253DJ 254KE 255TZ 256UG 257BI 258MZ 260ZM 261MG 262RE 263ZW 264NA 265MW 266LS 267BW 268SZ 269KM 290SH 291ER 297AW 298FO 299GL 350GI 351PT 352LU 353IE 354IS 355AL 356MT 357CY 358FI 359BG 370LT 371LV 372EE 373MD 374AM 375BY 376AD 377MC 378SM 380UA 381RS 382ME 383XK 385HR 386SI 387BA 389MK 420CZ 421SK 423LI 500FK 501BZ 502GT 503SV 504HN 505NI 506CR 507PA 508PM 509HT 590GP 591BO 592GY 593EC 594GF 595PY 596MQ 597SR 598UY 599CW 670TL 672NF 673BN 674NR 675PG 676TO 677SB 678VU 679FJ 680PW 681WF 682CK 683NU 685WS 686KI 687NC 688TV 689PF 690TK 691FM 692MH 850KP 852HK 853MO 855KH 856LA 880BD 886TW 960MV 961LB 963SY 964IQ 967YE 970PS 972IL 975BT 976MN 977NP 992TJ 993TM 994AZ 995GE 996KG 998UZ'
const names = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null
const read = (s) => s.split(' ').map((x) => ({ code: x.match(/^\d+/)[0], name: x.replace(/^\d+/, '').split('-').map((r) => names?.of(r) || r).join(', ') }))
const [often, rest] = LIST.split('|').map(read)
/** The countries used most, then all others by name. */
export const COUNTRIES = { often, rest: rest.sort((a, b) => a.name.localeCompare(b.name)) }
const byCode = new Map([...often, ...rest].map((c) => [c.code, c]))
export const HOME = '20'
const KEEPS_ZERO = ['39', '225', '241', '242', '378']

// what a full number looks like after the code; others: only the length every phone number has
const RULES = {
  20: [/^(1[0125]\d{8}|[2-9]\d{7,8}|1[5-9]\d{3})$/, 'mobiles have 10 digits and start with 10, 11, 12 or 15'],
  966: [/^([15]\d{8}|9200\d{5}|800\d{7})$/, 'mobiles have 9 digits and start with 5'],
  971: [/^(5\d{8}|[2-9]\d{7}|800\d{2,9})$/, 'mobiles have 9 digits and start with 5'],
  965: [/^\d{7,8}$/, 'numbers have 8 digits'], 974: [/^\d{7,8}$/, 'numbers have 8 digits'], 973: [/^\d{8}$/, 'numbers have 8 digits'], 968: [/^\d{8}$/, 'numbers have 8 digits'],
  962: [/^(7\d{8}|[2-68]\d{7})$/, 'mobiles have 9 digits and start with 7'],
  1: [/^[2-9]\d{9}$/, 'numbers have 10 digits'],
}

export const digits = (s) => String(s || '').replace(/\D/g, '')
const tidy = (code, n) => (KEEPS_ZERO.includes(code) ? n : n.replace(/^0/, ''))

/** { code, number } of a text; code '' when the country can't be told, number then as it was written. */
export function split(value) {
  const s = String(value || '').trim()
  if (!s) return { code: HOME, number: '' }
  if (/[^+0-9()\-\s.]/.test(s)) return { code: '', number: s }
  let d = digits(s)
  if (/^[\s(]*(\+|00)/.test(s)) {
    if (!/^[\s(]*\+/.test(s)) d = d.slice(2)
    for (let n = 1; n <= 3; n++) if (byCode.has(d.slice(0, n)) && d.length >= n) return { code: d.slice(0, n), number: tidy(d.slice(0, n), d.slice(n)) }
    return { code: '', number: s }
  }
  const eg = d.match(/^(?:20)?0?(1[0125]\d{8})$/)
  return eg ? { code: '20', number: eg[1] } : { code: '', number: s }
}

/** The text that is saved. */
export function join(code, number) {
  const n = number.trim()
  if (!n || !code || /[^0-9()\-\s.]/.test(n)) return n
  let d = digits(n)
  if (code === '20') d = d.replace(/^20(?=0?1[0125]\d{8}$)/, '')
  return `+${code} ${tidy(code, d)}`
}

/** What is wrong with a number, or ''. One that was already saved like that is left alone. */
export function phoneProblem(value, saved) {
  const s = String(value || '').trim()
  if (!s || s === String(saved || '').trim()) return ''
  if (/[^+0-9()\-\s.]/.test(s)) return 'Enter one phone number, digits only.'
  const { code, number } = split(s)
  if (!code) return 'Choose the country code.'
  const rule = RULES[code], name = byCode.get(code).name
  if (rule) return rule[0].test(number) ? '' : `Check the number: in ${name}, ${rule[1]}.`
  const all = code.length + number.length
  return all < 7 || all > 15 ? `Check the number: it is too ${all < 7 ? 'short' : 'long'} for ${name}.` : ''
}

/** The ways someone may search for it: +20 101…, +20101…, 0101… */
export const phoneForms = (p) => (p ? [p, `+${digits(p)}`, p.replace(/^\+\d+ /, '0')] : [])
