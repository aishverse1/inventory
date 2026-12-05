/** Shapes of the data the API returns (see api/src/modules/*). */

export interface List<T> {
  items: T[]
}

export interface Product {
  id: number
  sku: string
  name: string
  description: string | null
  reorderLevel: number
  totalQuantity: number
  createdAt: string
  updatedAt: string
}

export interface ProductDetail extends Product {
  stock: { warehouseId: number; warehouseCode: string; warehouseName: string; quantity: number }[]
}

export interface Warehouse {
  id: number
  code: string
  name: string
  address: string | null
  productCount: number
  totalUnits: number
}

export interface Supplier {
  id: number
  name: string
  email: string | null
  phone: string | null
}

export interface StockLevel {
  productId: number
  sku: string
  name: string
  reorderLevel: number
  totalQuantity: number
  isLowStock: boolean
  warehouses: { warehouseId: number; warehouseCode: string; quantity: number }[]
}

export const MANUAL_REASONS = ['restock', 'customer_return', 'sale', 'damaged', 'lost', 'count_correction'] as const
export type ManualReason = (typeof MANUAL_REASONS)[number]

export interface Movement {
  id: number
  productId: number
  warehouseId: number
  quantityChange: number
  quantityAfter: number
  reason: string
  note: string | null
  transferId: number | null
  purchaseOrderId: number | null
  createdAt: string
  sku: string
  productName: string
  warehouseCode: string
  createdByEmail: string
}

export interface Transfer {
  id: number
  productId: number
  sku: string
  productName: string
  fromWarehouseCode: string
  toWarehouseCode: string
  quantity: number
  note: string | null
  createdByEmail: string
  createdAt: string
}

export type OrderStatus = 'ordered' | 'received' | 'cancelled'

export interface PurchaseOrder {
  id: number
  status: OrderStatus
  notes: string | null
  supplierId: number
  supplierName: string
  warehouseId: number
  warehouseCode: string
  createdAt: string
  receivedAt: string | null
  totalCost: number
}

export interface PurchaseOrderDetail extends Omit<PurchaseOrder, 'totalCost'> {
  items: { id: number; productId: number; sku: string; productName: string; quantity: number; unitCost: number }[]
}

export interface Report {
  id: number
  kind: string
  objectKey: string
  rowCount: number
  sizeBytes: number
  createdAt: string
}

export interface AuditEntry {
  id: number
  action: string
  entityType: string
  entityId: string | null
  details: Record<string, unknown>
  traceId: string | null
  userEmail: string | null
  createdAt: string
}

export interface UserAccount {
  id: number
  email: string
  role: 'admin' | 'viewer'
  active: boolean
  createdAt: string
}

export const PAGE_SIZE = 50
