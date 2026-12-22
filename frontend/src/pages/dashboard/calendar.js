// Dates as a calendar file (.ics) that Outlook, Google and Apple calendars open.
const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const day = (iso) => iso.replace(/-/g, '')
const next = (iso) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }

/** Lines are at most 75 bytes long; longer ones go on in the next line after a space. */
function fold(line) {
  const enc = new TextEncoder()
  let out = '', size = 0
  for (const ch of line) {
    const n = enc.encode(ch).length
    if (size + n > 74) { out += '\r\n '; size = 1 }
    out += ch; size += n
  }
  return out
}

/** items: [{ key, date, title, detail, link }]. The same key keeps its id, so adding it again updates the event. */
export function toIcs(items, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PO Tracker//Dashboard//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']
  for (const x of items) {
    lines.push('BEGIN:VEVENT', `UID:${x.key.replace(/[^\w-]/g, '-')}@po-tracker`, `DTSTAMP:${stamp}`, `SEQUENCE:${Math.floor(now.getTime() / 60000)}`,
      `DTSTART;VALUE=DATE:${day(x.date)}`, `DTEND;VALUE=DATE:${day(next(x.date))}`, `SUMMARY:${esc(x.title)}`,
      `DESCRIPTION:${esc([x.detail, x.link && location.origin + x.link].filter(Boolean).join('\n'))}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(x.title)}`, 'TRIGGER:-P7D', 'END:VALARM', 'END:VEVENT')
  }
  return [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n'
}

export function downloadIcs(items) {
  const url = URL.createObjectURL(new Blob([toIcs(items)], { type: 'text/calendar;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = items.length === 1 ? `${items[0].title.replace(/[\\/:*?"<>|]/g, '')}.ics` : 'PO Tracker dates.ics'
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
