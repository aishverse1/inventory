/** The ledger: every stock change, newest first. Read-only by design. */
import { useState } from 'react'
import { Link } from 'react-router'
import { useProducts, useWarehouses } from '@/api/catalog'
import { useMovements } from '@/api/stock'
import { PageHeader } from '@/components/PageHeader'
import { Pager } from '@/components/Pager'
import { SelectField } from '@/components/SelectField'
import { TableState } from '@/components/TableState'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDateTime, humanize } from '@/lib/format'

export function MovementsPage() {
  const [productId, setProductId] = useState('')
  const [warehouseId, setWarehouseId] = useState('')
  const [page, setPage] = useState(0)
  const products = useProducts()
  const warehouses = useWarehouses()
  const movements = useMovements({
    productId: productId ? Number(productId) : undefined,
    warehouseId: warehouseId ? Number(warehouseId) : undefined,
    page,
  })
  const items = movements.data?.items ?? []

  const filter = (setter: (value: string) => void) => (value: string) => {
    setter(value === 'all' ? '' : value)
    setPage(0)
  }

  return (
    <>
      <PageHeader title="Stock movements" description="Every change to stock, in the order it happened." />
      <div className="mb-4 flex flex-wrap gap-2">
        <SelectField
          className="w-64"
          value={productId || 'all'}
          onChange={filter(setProductId)}
          options={[{ value: 'all', label: 'All products' }, ...(products.data?.items ?? []).map((p) => ({ value: String(p.id), label: `${p.sku} · ${p.name}` }))]}
        />
        <SelectField
          className="w-52"
          value={warehouseId || 'all'}
          onChange={filter(setWarehouseId)}
          options={[{ value: 'all', label: 'All warehouses' }, ...(warehouses.data?.items ?? []).map((w) => ({ value: String(w.id), label: w.code }))]}
        />
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Product</TableHead>
            <TableHead>Warehouse</TableHead>
            <TableHead className="text-right">Change</TableHead>
            <TableHead className="text-right">After</TableHead>
            <TableHead>Reason</TableHead>
            <TableHead>By</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState columns={7} isLoading={movements.isLoading} error={movements.error} isEmpty={items.length === 0} />
          {items.map((m) => (
            <TableRow key={m.id}>
              <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(m.createdAt)}</TableCell>
              <TableCell>
                <span className="font-mono">{m.sku}</span> {m.productName}
              </TableCell>
              <TableCell>{m.warehouseCode}</TableCell>
              <TableCell className={`text-right font-medium ${m.quantityChange < 0 ? 'text-destructive' : 'text-emerald-600'}`}>
                {m.quantityChange > 0 ? `+${m.quantityChange}` : m.quantityChange}
              </TableCell>
              <TableCell className="text-right">{m.quantityAfter}</TableCell>
              <TableCell>
                {humanize(m.reason)}
                {m.purchaseOrderId && (
                  <Link to={`/purchase-orders/${m.purchaseOrderId}`} className="ml-1 text-muted-foreground hover:underline">
                    (PO #{m.purchaseOrderId})
                  </Link>
                )}
                {m.note && !m.purchaseOrderId && <div className="text-xs text-muted-foreground">{m.note}</div>}
              </TableCell>
              <TableCell className="text-muted-foreground">{m.createdByEmail}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pager page={page} onPageChange={setPage} itemCount={items.length} />
    </>
  )
}
