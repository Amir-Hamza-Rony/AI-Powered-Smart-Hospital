import { apiFetch } from './client'

export interface BackendSettings {
  id: string
  hospital_name: string
  hospital_email: string
  hospital_phone: string
  hospital_address: string
  timezone: string
  currency: string
  tax_rate: string
  invoice_prefix: string
  slot_duration: number
  buffer_minutes: number
  advance_window_days: number
  max_appointments_per_day: number
  notify_appointments: boolean
  notify_laboratory: boolean
  notify_pharmacy: boolean
  notify_queue: boolean
  notify_system: boolean
  updated_by: string | null
  created_at: string
  updated_at: string
}

export async function getSettings(): Promise<BackendSettings> {
  const response = await apiFetch<BackendSettings | { data?: BackendSettings }>('/settings/')
  // The backend wraps payloads in { success, message, data }; unwrap the
  // settings object whether or not the envelope is present.
  if (response && typeof response === 'object' && 'data' in response && response.data) {
    return response.data
  }
  return response as BackendSettings
}

export async function updateSettings(data: Partial<BackendSettings>): Promise<BackendSettings> {
  const response = await apiFetch<BackendSettings | { data?: BackendSettings }>('/settings/', { method: 'PATCH', body: data })
  if (response && typeof response === 'object' && 'data' in response && response.data) {
    return response.data
  }
  return response as BackendSettings
}