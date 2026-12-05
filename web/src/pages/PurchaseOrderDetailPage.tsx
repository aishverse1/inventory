import { ArrowLeft, PackageCheck, X } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import { useCancelPurchaseOrder, usePurchaseOrder, useReceivePurchaseOrder } from '@/api/purchasing'
import { OrderStatusBadge } from '@/components/OrderStatusBadge'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useIdempotencyKey } from '@/hooks/useIdempotencyKey'
import { useAuth } from '@/lib/auth'
import { errorMessage, toastError } from '@/lib/errors'
import { formatDateTime, formatMoney } from '@/lib/format'

export function PurchaseOrderDetailPage() {
  const id = Number(useParams().id)
  const { isAdmin } = useAuth()
  const order = usePurchaseOrder(id)
  const receive = useReceivePurchaseOrder()
  const cancel = useCancelPurchaseOrder()
  const idempotency = useIdempotencyKey()

  if (order.isLoading) return <p className="text-muted-foreground">Loading…</p>
  if (order.error || !order.data) return <p className="text-destructive">{errorMessage(order.error)}</p>
  const o = order.data
  const total = o.items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0)

  function handleReceive() {
    receive.mutate(
      { id, idempotencyKey: idempotency.key },
      {
        onSuccess: () => {
          idempotency.renew()
          toast.success(`Received. Stock added to ${o.warehouseCode}.`)
        },
        onError: toastError,
      },
    )
  }

  function handleCancel() {
    if (!confirm(`Cancel purchase order #${id}?`)) return
    cancel.mutate(id, { onSuccess: () => toast.success('Order cancelled.'), onError: toastError })
  }

  return (
    <>
      <Link to="/purchase-orders" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:underline">
        <ArrowLeft className="size-4" /> Purchase orders
      </Link>
      <PageHeader
        title={`Purchase order #${o.id}`}
        description={`${o.supplierName} → ${o.warehouseCode} · created ${formatDateTime(o.createdAt)}${
          o.receivedAt ? ` · received ${formatDateTime(o.receivedAt)}` : ''
        }`}
        actions={
          isAdmin && o.status === 'ordered' && (
            <>
              <Button variant="outline" onClick={handleCancel} disabled={cancel.isPending}><X /> Cancel order</Button>
              <Button onClick={handleReceive} disabled={receive.isPending}>
                <PackageCheck /> {receive.isPending ? 'Receiving…' : 'Receive'}
              </Button>
            </>
          )
        }
      />
      <div className="mb-4 flex items-center gap-2">
        Status: <OrderStatusBadge status={o.status} />
      </div>
      {o.notes && <p className="mb-4 text-sm text-muted-foreground">{o.notes}</p>}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>SKU</TableHead>
            <TableHead>Product</TableHead>
            <TableHead className="text-right">Quantity</TableHead>
            <TableHead className="text-right">Unit cost</TableHead>
            <TableHead className="text-right">Line total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {o.items.map((item) => (
            <TableRow key={item.id}>
              <TableCell className="font-mono">{item.sku}</TableCell>
              <TableCell>{item.productName}</TableCell>
              <TableCell className="text-right">{item.quantity}</TableCell>
              <TableCell className="text-right">{formatMoney(item.unitCost)}</TableCell>
              <TableCell className="text-right">{formatMoney(item.quantity * item.unitCost)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell colSpan={4}>Total</TableCell>
            <TableCell className="text-right font-medium">{formatMoney(total)}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </>
  )
}
