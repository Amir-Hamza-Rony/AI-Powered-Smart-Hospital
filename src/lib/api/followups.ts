import { apiFetch } from '@/lib/api/client'
import { toQuery, type Page } from '@/lib/api/common'

/** Raw backend shapes (snake_case) for /api/follow-ups/. */

export type BackendFollowUpStatus = 'Pending' | 'Upcoming' | 'Completed' | 'Missed'
export type BackendFollowUpType =
  | 'Consultation'
  | 'Lab Review'
  | 'Medication Review'
  | 'Procedure'
  | 'Other'

export const FOLLOW_UP_TYPES: BackendFollowUpType[] = [
  'Consultation',
  'Lab Review',
  'Medication Review',
  'Procedure',
  'Other',
]

export const FOLLOW_UP_STATUSES: BackendFollowUpStatus[] = [
  'Pending',
  'Upcoming',
  'Completed',
  'Missed',
]

export interface BackendFollowUp {
  id: string
  patient: string
  patient_name: string
  doctor: string | null
  doctor_name: string | null
  prescription: string | null
  appointment: string | null
  date: string
  type: BackendFollowUpType
  type_display: string
  note: string
  status: BackendFollowUpStatus
  status_display: string
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface FollowUpInput {
  patient: string
  doctor?: string | null
  prescription?: string | null
  appointment?: string | null
  date: string
  type: BackendFollowUpType
  note: string
}

export interface FollowUpFilters {
  patient?: string
  doctor?: string
  status?: string
  type?: string
  date?: string
  search?: string
  page?: number
  page_size?: number
}

export function listFollowUps(filters: FollowUpFilters = {}) {
  return apiFetch<Page<BackendFollowUp>>(
    `/follow-ups/${toQuery({ ...filters })}`,
  )
}

export function getFollowUp(id: string) {
  return apiFetch<BackendFollowUp>(`/follow-ups/${id}/`)
}

export function createFollowUp(input: FollowUpInput) {
  return apiFetch<BackendFollowUp>('/follow-ups/', {
    method: 'POST',
    body: input,
  })
}

export function updateFollowUp(
  id: string,
  input: Partial<FollowUpInput> & { status?: BackendFollowUpStatus },
) {
  return apiFetch<BackendFollowUp>(`/follow-ups/${id}/`, {
    method: 'PATCH',
    body: input,
  })
}

export function deleteFollowUp(id: string) {
  return apiFetch<unknown>(`/follow-ups/${id}/`, { method: 'DELETE' })
}
