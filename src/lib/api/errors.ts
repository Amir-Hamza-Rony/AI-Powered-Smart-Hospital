import { ApiError } from '@/lib/api/client'

/** Convert snake_case / API keys into readable labels. */
export function humanizeFieldName(field: string): string {
  if (field === 'non_field_errors' || field === 'detail') return ''
  return field
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

function flattenErrorValue(value: unknown): string[] {
  if (value === null || value === undefined) return []
  if (typeof value === 'string') return value.trim() ? [value] : []
  if (typeof value === 'number' || typeof value === 'boolean') return [String(value)]
  if (Array.isArray(value)) return value.flatMap(flattenErrorValue)
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, nested]) => {
      const label = humanizeFieldName(key)
      return flattenErrorValue(nested).map((msg) => (label ? `${label}: ${msg}` : msg))
    })
  }
  return []
}

/** Map API field keys (e.g. `time`, `non_field_errors`) to flat message lists. */
export function getApiFieldErrors(error: unknown): Record<string, string[]> {
  if (!(error instanceof ApiError)) return {}
  const result: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(error.errors ?? {})) {
    const messages = flattenErrorValue(value)
    if (messages.length > 0) result[key] = messages
  }
  return result
}

/** Flatten every field / non-field message returned by the backend. */
export function getApiErrorMessages(error: unknown): string[] {
  return Object.values(getApiFieldErrors(error)).flat()
}

/**
 * Best human-readable error text for toasts and form-level alerts.
 * Prefers concrete DRF field/non-field messages over the generic
 * "Validation failed." envelope message.
 */
export function getApiErrorMessage(error: unknown, fallback = 'Request failed.'): string {
  const messages = getApiErrorMessages(error)
  if (messages.length > 0) {
    const unique = [...new Set(messages)]
    return unique.join(' ')
  }
  if (error instanceof Error && error.message) return error.message
  return fallback
}

/**
 * Map backend field errors onto form field keys and build a toast message.
 *
 * - Field errors whose API key appears in `fieldMap` are returned per form field.
 * - Non-field errors (and unmapped errors) become the toast text.
 * - When only mapped field errors exist, the toast still lists their real
 *   messages so the generic envelope "Validation failed." is never shown
 *   while specific messages exist.
 */
export function mapApiFieldErrors<K extends string>(
  error: unknown,
  fieldMap: Partial<Record<string, K>>,
): { fieldErrors: Partial<Record<K, string>>; toastMessage: string } {
  const apiFields = getApiFieldErrors(error)
  const fieldErrors: Partial<Record<K, string>> = {}
  const nonField: string[] = []
  for (const [key, messages] of Object.entries(apiFields)) {
    const mapped = fieldMap[key]
    if (mapped) {
      fieldErrors[mapped] = [...new Set(messages)].join(' ')
    } else {
      nonField.push(...messages)
    }
  }
  const specific = getApiErrorMessages(error)
    .map((m) => m.trim())
    .filter((m) => m && m !== 'Validation failed.')
  const toastSource = nonField.length > 0 ? nonField : specific.length > 0 ? specific : []
  const toastMessage =
    toastSource.length > 0
      ? [...new Set(toastSource)].join(' ')
      : getApiErrorMessage(error, 'Request failed.')
  return { fieldErrors, toastMessage }
}
