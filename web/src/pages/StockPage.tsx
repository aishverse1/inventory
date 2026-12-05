/** Home page: live quantity of every product, per warehouse, with a low-stock filter. */
import { ArrowLeftRight, Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useWarehouses } from '@/api/catalog'
import { useStockLevels } from '@/api/stock'
import { PageHeader } from '@/components/PageHeader'
import { SelectField } from '@/components/SelectField'
import { MovementDialog, type MovementDefaults } from '@/components/stock/MovementDialog'
import { TransferDialog } from '@/components/stock/TransferDialog'
import { TableState } from '@/components/TableState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/lib/auth'

export function StockPage() {
  const { isAdmin } = useAuth()
  const [search, setSearch] = useState('')
  const [warehouseId, setWarehouseId] = useState('')
  const [lowStock, setLowStock] = useState(false)
  const [movement, setMovement] = useState<MovementDefaults | null>(null)
  const [transferProductId, setTransferProductId] = useState<number | null>(null)

  const warehouses = useWarehouses()
  const levels = useStockLevels({
    search: search.trim() || undefined,
    warehouseId: warehouseId ? Number(warehouseId) : undefined,
    lowStock,
  })
  const items = levels.data?.items ?? []

  return (
    <>
      <PageHeader
        title="Stock levels"
        description="Live quantity per product. Low stock means the total is at or below the reorder level."
        actions={
          isAdmin && (
            <>
              <Button variant="outline" onClick={() => setTransferProductId(0)}>
                <ArrowLeftRight /> Transfer
              </Button>
              <Button onClick={() => setMovement({ type: 'add' })}>
                <Plus /> Record movement
              </Button>
            </>
          )
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        <Input placeholder="Search SKU or name" value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
        <SelectField
          className="w-52"
          value={warehouseId || 'all'}
          onChange={(value) => setWarehouseId(value === 'all' ? '' : value)}
          options={[
            { value: 'all', label: 'All warehouses' },
            ...(warehouses.data?.items ?? []).map((w) => ({ value: String(w.id), label: w.code })),
          ]}
        />
        <Button variant={lowStock ? 'default' : 'outline'} onClick={() => setLowStock(!lowStock)}>
          Low stock only
        </Button>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>SKU</TableHead>
            <TableHead>Product</TableHead>
            <TableHead>By warehouse</TableHead>
            <TableHead className="text-right">Total</TableHead>
            <TableHead className="text-right">Reorder at</TableHead>
            {isAdmin && <TableHead className="text-right">Actions</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState
            columns={isAdmin ? 6 : 5}
            isLoading={levels.isLoading}
            error={levels.error}
            isEmpty={items.length === 0}
            emptyText={lowStock ? 'Nothing is low on stock.' : 'No products yet.'}
          />
          {items.map((item) => (
            <TableRow key={item.productId}>
              <TableCell className="font-mono">{item.sku}</TableCell>
              <TableCell>
                <Link to={`/products/${item.productId}`} className="hover:underline">
                  {item.name}
                </Link>
              </TableCell>
              <TableCell className="text-muted-foreground">
                {item.warehouses.map((w) => `${w.warehouseCode}: ${w.quantity}`).join(' · ') || '—'}
              </TableCell>
              <TableCell className="text-right font-medium">
                {item.isLowStock && <Badge variant="destructive" className="mr-2">Low</Badge>}
                {item.totalQuantity}
              </TableCell>
              <TableCell className="text-right text-muted-foreground">{item.reorderLevel}</TableCell>
              {isAdmin && (
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="outline" onClick={() => setMovement({ productId: item.productId, type: 'add' })}>
                      <Plus /> Add
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setMovement({ productId: item.productId, type: 'remove' })}>
                      <Minus /> Remove
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setTransferProductId(item.productId)} title="Transfer">
                      <ArrowLeftRight />
                    </Button>
                  </div>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <MovementDialog open={movement !== null} onOpenChange={(open) => !open && setMovement(null)} defaults={movement ?? {}} />
      <TransferDialog
        open={transferProductId !== null}
        onOpenChange={(open) => !open && setTransferProductId(null)}
        productId={transferProductId || undefined}
      />
    </>
  )
}
