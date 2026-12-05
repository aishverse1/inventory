import { ArrowLeft, Minus, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useProduct } from '@/api/catalog'
import { useMovements } from '@/api/stock'
import { PageHeader } from '@/components/PageHeader'
import { MovementDialog, type MovementDefaults } from '@/components/stock/MovementDialog'
import { TableState } from '@/components/TableState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/errors'
import { formatDateTime, humanize } from '@/lib/format'

export function ProductDetailPage() {
  const id = Number(useParams().id)
  const { isAdmin } = useAuth()
  const product = useProduct(id)
  const movements = useMovements({ productId: id, page: 0 })
  const [movement, setMovement] = useState<MovementDefaults | null>(null)

  if (product.isLoading) return <p className="text-muted-foreground">Loading…</p>
  if (product.error || !product.data) return <p className="text-destructive">{errorMessage(product.error)}</p>
  const p = product.data
  const recent = movements.data?.items ?? []

  return (
    <>
      <Link to="/products" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="size-4" /> Products
      </Link>
      <PageHeader
        title={p.name}
        description={`${p.sku}${p.description ? ` · ${p.description}` : ''}`}
        actions={
          isAdmin && (
            <>
              <Button variant="outline" onClick={() => setMovement({ productId: id, type: 'remove' })}>
                <Minus /> Remove
              </Button>
              <Button onClick={() => setMovement({ productId: id, type: 'add' })}>
                <Plus /> Add
              </Button>
            </>
          )
        }
      />

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader><CardTitle className="text-sm text-muted-foreground">Total in stock</CardTitle></CardHeader>
          <CardContent className="text-3xl font-semibold">
            {p.totalQuantity}
            {p.totalQuantity <= p.reorderLevel && <Badge variant="destructive" className="ml-2 align-middle">Low</Badge>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-sm text-muted-foreground">Reorder level</CardTitle></CardHeader>
          <CardContent className="text-3xl font-semibold">{p.reorderLevel}</CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-sm text-muted-foreground">By warehouse</CardTitle></CardHeader>
          <CardContent className="grid gap-1 text-sm">
            {p.stock.length === 0 && <span className="text-muted-foreground">No stock anywhere yet.</span>}
            {p.stock.map((s) => (
              <div key={s.warehouseId} className="flex justify-between">
                <span>{s.warehouseCode} · {s.warehouseName}</span>
                <span className="font-medium">{s.quantity}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <h2 className="mb-2 font-semibold">Recent movements</h2>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Warehouse</TableHead>
            <TableHead className="text-right">Change</TableHead>
            <TableHead className="text-right">After</TableHead>
            <TableHead>Reason</TableHead>
            <TableHead>By</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState columns={6} isLoading={movements.isLoading} error={movements.error} isEmpty={recent.length === 0} />
          {recent.map((m) => (
            <TableRow key={m.id}>
              <TableCell className="text-muted-foreground">{formatDateTime(m.createdAt)}</TableCell>
              <TableCell>{m.warehouseCode}</TableCell>
              <TableCell className={`text-right ${m.quantityChange < 0 ? 'text-destructive' : 'text-emerald-600'}`}>
                {m.quantityChange > 0 ? `+${m.quantityChange}` : m.quantityChange}
              </TableCell>
              <TableCell className="text-right">{m.quantityAfter}</TableCell>
              <TableCell>{humanize(m.reason)}</TableCell>
              <TableCell className="text-muted-foreground">{m.createdByEmail}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <MovementDialog open={movement !== null} onOpenChange={(open) => !open && setMovement(null)} defaults={movement ?? {}} />
    </>
  )
}
