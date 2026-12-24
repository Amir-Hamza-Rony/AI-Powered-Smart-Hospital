/**
 * Display formatting helpers for values that come from the API or from the
 * mock data (timestamps, role enums and department names).
 *
 * The API returns machine values (ISO strings such as
 * "2026-12-23T17:18:22.887229Z", lowercase enums such as "admin",
 * "cardiology") which must never be rendered as-is.
 */

function parseDisplayDate(value: string): Date | null {
  const raw = value.trim()
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2})?)?/)
  if (match) {
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    if (match[4] !== undefined) {
      date.setHours(Number(match[4]), Number(match[5]), 0, 0)
    }
    return date
  }
  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/** Format a date-ish string for display, e.g. "2026-12-23" -> "Dec 23, 2026". */
export function formatDate(value: string | null | undefined): string {
  if (!value) return ''
  const date = parseDisplayDate(value)
  if (!date) return ''
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}

/** Format a date-ish string with time, e.g. "2026-12-23T17:18:22Z" -> "Dec 23, 2026, 5:18 PM". */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return ''
  const date = parseDisplayDate(value)
  if (!date) return ''
  return `${formatDate(value)}, ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  doctor: 'Doctor',
  nurse: 'Nurse',
  patient: 'Patient',
  receptionist: 'Receptionist',
  pharmacist: 'Pharmacist',
  pathologist: 'Pathologist',
  SUPER_ADMIN: 'Super Admin',
  DOCTOR: 'Doctor',
  NURSE: 'Nurse',
  PATIENT: 'Patient',
  RECEPTIONIST: 'Receptionist',
  PHARMACIST: 'Pharmacist',
  PATHOLOGIST: 'Pathologist',
}

/** Return a display form for a role enum value ("admin" -> "Admin"). */
export function formatRoleLabel(role: string | null | undefined): string {
  if (!role) return ''
  return ROLE_LABELS[role] ?? role
}

/** Return a display form for a department name ("general medicine" -> "General Medicine"). */
export function formatDepartmentLabel(department: string | null | undefined): string {
  if (!department) return ''
  return department
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
}
