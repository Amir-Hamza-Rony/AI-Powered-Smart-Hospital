import { apiFetch } from '@/lib/api/client'
import { toQuery, type Page } from '@/lib/api/common'
import type { BackendUser } from '@/lib/api/auth'

export type UserRole =
  | 'SUPER_ADMIN'
  | 'DOCTOR'
  | 'NURSE'
  | 'RECEPTIONIST'
  | 'PHARMACIST'
  | 'PATHOLOGIST'
  | 'PATIENT'

export const USER_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'DOCTOR',
  'NURSE',
  'RECEPTIONIST',
  'PHARMACIST',
  'PATHOLOGIST',
  'PATIENT',
]

export interface UserFilters {
  role?: UserRole
  is_active?: boolean
  search?: string
  page?: number
  page_size?: number
}

export function listUsers(filters: UserFilters = {}) {
  return apiFetch<Page<BackendUser>>(`/users/${toQuery({ ...filters })}`)
}

export function getUser(id: string) {
  return apiFetch<BackendUser>(`/users/${id}/`)
}

export function setUserActive(id: string, isActive: boolean) {
  return apiFetch<BackendUser>(`/users/${id}/`, {
    method: 'PATCH',
    body: { is_active: isActive },
  })
}

export interface UserCreateInput {
  first_name: string
  last_name: string
  email: string
  phone?: string
  password: string
  role: UserRole
  is_active?: boolean
  is_staff?: boolean
}

export function createUser(input: UserCreateInput) {
  return apiFetch<BackendUser>('/users/', {
    method: 'POST',
    body: input,
  })
}
