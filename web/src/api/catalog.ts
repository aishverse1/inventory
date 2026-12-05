/** Products, warehouses and suppliers: queries and mutations. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, queryString } from '@/lib/http'
import type { List, Product, ProductDetail, Supplier, Warehouse } from './types'

// ---- Products ----
export interface ProductInput {
  sku: string
  name: string
  description?: string | null
  reorderLevel?: number
}

export function useProducts(search = '') {
  return useQuery({
    queryKey: ['products', { search }],
    queryFn: () => api<List<Product>>(`/products${queryString({ search, limit: 200 })}`),
  })
}

export function useProduct(id: number) {
  return useQuery({ queryKey: ['products', id], queryFn: () => api<ProductDetail>(`/products/${id}`) })
}

export function useSaveProduct() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: ProductInput & { id?: number }) =>
      id
        ? api<Product>(`/products/${id}`, { method: 'PATCH', body: input })
        : api<Product>('/products', { method: 'POST', body: input }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] })
      queryClient.invalidateQueries({ queryKey: ['stock'] })
    },
  })
}

export function useDeleteProduct() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api(`/products/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] })
      queryClient.invalidateQueries({ queryKey: ['stock'] })
    },
  })
}

// ---- Warehouses ----
export interface WarehouseInput {
  code: string
  name: string
  address?: string | null
}

export function useWarehouses() {
  return useQuery({ queryKey: ['warehouses'], queryFn: () => api<List<Warehouse>>('/warehouses') })
}

export function useSaveWarehouse() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: WarehouseInput & { id?: number }) =>
      id
        ? api<Warehouse>(`/warehouses/${id}`, { method: 'PATCH', body: input })
        : api<Warehouse>('/warehouses', { method: 'POST', body: input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['warehouses'] }),
  })
}

export function useDeleteWarehouse() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api(`/warehouses/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['warehouses'] }),
  })
}

// ---- Suppliers ----
export interface SupplierInput {
  name: string
  email?: string | null
  phone?: string | null
}

export function useSuppliers() {
  return useQuery({ queryKey: ['suppliers'], queryFn: () => api<List<Supplier>>('/suppliers') })
}

export function useSaveSupplier() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: SupplierInput & { id?: number }) =>
      id
        ? api<Supplier>(`/suppliers/${id}`, { method: 'PATCH', body: input })
        : api<Supplier>('/suppliers', { method: 'POST', body: input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['suppliers'] }),
  })
}

export function useDeleteSupplier() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api(`/suppliers/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['suppliers'] }),
  })
}
