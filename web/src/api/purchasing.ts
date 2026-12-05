/** Purchase orders. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, queryString } from '@/lib/http'
import { refreshStockViews } from './stock'
import type { List, OrderStatus, PurchaseOrder, PurchaseOrderDetail } from './types'

export function usePurchaseOrders(status?: OrderStatus) {
  return useQuery({
    queryKey: ['purchase-orders', { status }],
    queryFn: () => api<List<PurchaseOrder>>(`/purchase-orders${queryString({ status, limit: 200 })}`),
  })
}

export function usePurchaseOrder(id: number) {
  return useQuery({
    queryKey: ['purchase-orders', id],
    queryFn: () => api<PurchaseOrderDetail>(`/purchase-orders/${id}`),
  })
}

export interface PurchaseOrderInput {
  supplierId: number
  warehouseId: number
  notes?: string
  items: { productId: number; quantity: number; unitCost: number }[]
}

export function useCreatePurchaseOrder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: PurchaseOrderInput) =>
      api<PurchaseOrderDetail>('/purchase-orders', { method: 'POST', body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['purchase-orders'] }),
  })
}

export function useReceivePurchaseOrder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, idempotencyKey }: { id: number; idempotencyKey: string }) =>
      api<PurchaseOrderDetail>(`/purchase-orders/${id}/receive`, { method: 'POST', idempotencyKey }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-orders'] })
      refreshStockViews(queryClient)
    },
  })
}

export function useCancelPurchaseOrder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api<PurchaseOrderDetail>(`/purchase-orders/${id}/cancel`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['purchase-orders'] }),
  })
}
