/** Stock levels, the movement ledger and transfers. */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, queryString } from '@/lib/http'
import { type List, type ManualReason, type Movement, PAGE_SIZE, type StockLevel, type Transfer } from './types'

/** After any stock change, everything showing quantities must refetch. */
export function refreshStockViews(queryClient: QueryClient) {
  for (const key of ['stock', 'products', 'warehouses', 'movements', 'transfers']) {
    queryClient.invalidateQueries({ queryKey: [key] })
  }
}

export function useStockLevels(filters: { search?: string; warehouseId?: number; lowStock?: boolean }) {
  return useQuery({
    queryKey: ['stock', filters],
    queryFn: () => api<List<StockLevel>>(`/stock/levels${queryString({ ...filters, limit: 200 })}`),
  })
}

export function useMovements(filters: { productId?: number; warehouseId?: number; page: number }) {
  return useQuery({
    queryKey: ['movements', filters],
    queryFn: () =>
      api<List<Movement>>(
        `/stock/movements${queryString({
          productId: filters.productId,
          warehouseId: filters.warehouseId,
          limit: PAGE_SIZE,
          offset: filters.page * PAGE_SIZE,
        })}`,
      ),
  })
}

export function useTransfers(page: number) {
  return useQuery({
    queryKey: ['transfers', page],
    queryFn: () => api<List<Transfer>>(`/stock/transfers${queryString({ limit: PAGE_SIZE, offset: page * PAGE_SIZE })}`),
  })
}

export interface MovementInput {
  productId: number
  warehouseId: number
  type: 'add' | 'remove'
  quantity: number
  reason: ManualReason
  note?: string
}

export function useRecordMovement() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ idempotencyKey, ...body }: MovementInput & { idempotencyKey: string }) =>
      api<Movement>('/stock/movements', { method: 'POST', body, idempotencyKey }),
    onSuccess: () => refreshStockViews(queryClient),
  })
}

export interface TransferInput {
  productId: number
  fromWarehouseId: number
  toWarehouseId: number
  quantity: number
  note?: string
}

export function useCreateTransfer() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ idempotencyKey, ...body }: TransferInput & { idempotencyKey: string }) =>
      api<Transfer>('/stock/transfers', { method: 'POST', body, idempotencyKey }),
    onSuccess: () => refreshStockViews(queryClient),
  })
}
