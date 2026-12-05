/** Reports, audit trail and user accounts. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, apiFetch, queryString } from '@/lib/http'
import { type AuditEntry, type List, PAGE_SIZE, type Report, type UserAccount } from './types'

export function useReports() {
  return useQuery({ queryKey: ['reports'], queryFn: () => api<List<Report>>('/reports?limit=200') })
}

/** Download needs the auth header, so fetch the file and hand it to the browser ourselves. */
export async function downloadReport(report: Report) {
  const res = await apiFetch(`/reports/${report.id}/download`)
  const url = URL.createObjectURL(await res.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = report.objectKey.split('/').pop() ?? 'report.csv'
  link.click()
  URL.revokeObjectURL(url)
}

export function useAudit(filters: { entityType?: string; page: number }) {
  return useQuery({
    queryKey: ['audit', filters],
    queryFn: () =>
      api<List<AuditEntry>>(
        `/audit${queryString({ entityType: filters.entityType, limit: PAGE_SIZE, offset: filters.page * PAGE_SIZE })}`,
      ),
  })
}

export function useUsers() {
  return useQuery({ queryKey: ['users'], queryFn: () => api<List<UserAccount>>('/users') })
}

export function useCreateUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { email: string; password: string; role: 'admin' | 'viewer' }) =>
      api<UserAccount>('/users', { method: 'POST', body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  })
}

export function useUpdateUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...body }: { id: number; role?: 'admin' | 'viewer'; active?: boolean }) =>
      api<UserAccount>(`/users/${id}`, { method: 'PATCH', body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  })
}

export function useResetPassword() {
  return useMutation({
    mutationFn: ({ id, password }: { id: number; password: string }) =>
      api(`/users/${id}/reset-password`, { method: 'POST', body: { password } }),
  })
}
