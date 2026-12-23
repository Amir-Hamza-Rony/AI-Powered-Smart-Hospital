/** Time helpers shared by appointment forms, tables and detail views. */

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/**
 * Normalize a time label or backend time into 24-hour `HH:MM` for Django
 * `TimeField` inputs (e.g. "09:00 AM" -> "09:00", "9:00" -> "09:00").
 * Returns an empty string when the value cannot be parsed.
 */
export function toTimeInputValue(value: string): string {
  const raw = value.trim()
  if (!raw) return ''

  // 12-hour format: "9:00 AM", "09:00:00 PM"
  const ampm = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])$/)
  if (ampm) {
    let hour = Number(ampm[1])
    const minute = Number(ampm[2])
    const meridiem = ampm[3].toUpperCase()
    if (hour < 1 || hour > 12 || minute > 59) return ''
    if (meridiem === 'AM') {
      if (hour === 12) hour = 0
    } else if (hour !== 12) {
      hour += 12
    }
    return `${pad2(hour)}:${pad2(minute)}`
  }

  // 24-hour format: "09:00", "09:00:00", "9:05"
  const h24 = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
  if (h24) {
    const hour = Number(h24[1])
    const minute = Number(h24[2])
    if (hour > 23 || minute > 59) return ''
    return `${pad2(hour)}:${pad2(minute)}`
  }

  return ''
}

/** Format a backend `HH:MM[:SS]` or 12-hour label as `hh:mm AM/PM`. */
export function formatTimeLabel(value: string): string {
  const raw = value.trim()
  if (!raw) return ''
  const input = toTimeInputValue(raw)
  if (!input) return raw
  const [h, m] = input.split(':').map(Number)
  const suffix = h >= 12 ? 'PM' : 'AM'
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return `${pad2(hour12)}:${pad2(m)} ${suffix}`
}
