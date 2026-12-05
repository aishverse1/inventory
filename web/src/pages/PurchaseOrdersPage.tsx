import { Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { useProducts, useSuppliers, useWarehouses } from '@/api/catalog'
import { useCreatePurchaseOrder, usePurchaseOrders } from '@/api/purchasing'
import type { OrderStatus } from '@/api/types'
import { Field } from '@/components/Field'
import { FormError } from '@/components/FormError'
import { OrderStatusBadge } from '@/components/OrderStatusBadge'
import { PageHeader } from '@/components/PageHeader'
import { SelectField } from '@/components/SelectField'
import { TableState } from '@/components/TableState'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatMoney } from '@/lib/format'

export function PurchaseOrdersPage() {
  const { isAdmin } = useAuth()
  const [status, setStatus] = useState<OrderStatus | ''>('')
  const [creating, setCreating] = useState(false)
  const orders = usePurchaseOrders(status || undefined)
  const items = orders.data?.items ?? []

  return (
    <>
      <PageHeader
        title="Purchase orders"
        description="Receiving an order adds its items to the order's warehouse."
        actions={isAdmin && <Button onClick={() => setCreating(true)}><Plus /> New order</Button>}
      />
      <SelectField
        className="mb-4 w-44"
        value={status || 'all'}
        onChange={(value) => setStatus(value === 'all' ? '' : (value as OrderStatus))}
        options={[
          { value: 'all', label: 'All statuses' },
          { value: 'ordered', label: 'Ordered' },
          { value: 'received', label: 'Received' },
          { value: 'cancelled', label: 'Cancelled' },
        ]}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>#</TableHead>
            <TableHead>Supplier</TableHead>
            <TableHead>Warehouse</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Total cost</TableHead>
            <TableHead>Created</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState columns={6} isLoading={orders.isLoading} error={orders.error} isEmpty={items.length === 0} />
          {items.map((order) => (
            <TableRow key={order.id}>
              <TableCell>
                <Link to={`/purchase-orders/${order.id}`} className="font-medium hover:underline">#{order.id}</Link>
              </TableCell>
              <TableCell>{order.supplierName}</TableCell>
              <TableCell>{order.warehouseCode}</TableCell>
              <TableCell><OrderStatusBadge status={order.status} /></TableCell>
              <TableCell className="text-right">{formatMoney(order.totalCost)}</TableCell>
              <TableCell className="text-muted-foreground">{formatDateTime(order.createdAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog open={creating} onOpenChange={(open) => setCreating(open)}>
        <DialogContent className="sm:max-w-2xl">{creating && <NewOrderForm />}</DialogContent>
      </Dialog>
    </>
  )
}

interface Line {
  productId: string
  quantity: string
  unitCost: string
}

function NewOrderForm() {
  const navigate = useNavigate()
  const suppliers = useSuppliers()
  const warehouses = useWarehouses()
  const products = useProducts()
  const createOrder = useCreatePurchaseOrder()

  const [supplierId, setSupplierId] = useState('')
  const [warehouseId, setWarehouseId] = useState('')
  const [lines, setLines] = useState<Line[]>([{ productId: '', quantity: '1', unitCost: '0' }])

  const updateLine = (index: number, change: Partial<Line>) =>
    setLines(lines.map((line, i) => (i === index ? { ...line, ...change } : line)))

  const productOptions = (products.data?.items ?? []).map((p) => ({ value: String(p.id), label: `${p.sku} · ${p.name}` }))

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    createOrder.mutate(
      {
        supplierId: Number(supplierId),
        warehouseId: Number(warehouseId),
        notes: String(form.get('notes') ?? '').trim() || undefined,
        items: lines.map((line) => ({
          productId: Number(line.productId),
          quantity: Number(line.quantity),
          unitCost: Number(line.unitCost),
        })),
      },
      {
        onSuccess: (order) => {
          toast.success(`Purchase order #${order.id} created.`)
          navigate(`/purchase-orders/${order.id}`)
        },
      },
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>New purchase order</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Supplier" htmlFor="po-supplier">
          <SelectField id="po-supplier" value={supplierId} onChange={setSupplierId}
            options={(suppliers.data?.items ?? []).map((s) => ({ value: String(s.id), label: s.name }))} />
        </Field>
        <Field label="Deliver to" htmlFor="po-warehouse">
          <SelectField id="po-warehouse" value={warehouseId} onChange={setWarehouseId}
            options={(warehouses.data?.items ?? []).map((w) => ({ value: String(w.id), label: `${w.code} · ${w.name}` }))} />
        </Field>
      </div>

      <div className="grid gap-2">
        <div className="grid grid-cols-[1fr_6rem_7rem_2rem] gap-2 text-sm font-medium">
          <span>Product</span><span>Quantity</span><span>Unit cost</span><span />
        </div>
        {lines.map((line, index) => (
          <div key={index} className="grid grid-cols-[1fr_6rem_7rem_2rem] gap-2">
            <SelectField value={line.productId} onChange={(productId) => updateLine(index, { productId })} options={productOptions} />
            <Input type="number" min={1} required aria-label="Quantity" value={line.quantity}
              onChange={(e) => updateLine(index, { quantity: e.target.value })} />
            <Input type="number" min={0} step="0.01" required aria-label="Unit cost" value={line.unitCost}
              onChange={(e) => updateLine(index, { unitCost: e.target.value })} />
            <Button type="button" size="icon" variant="ghost" title="Remove line" disabled={lines.length === 1}
              onClick={() => setLines(lines.filter((_, i) => i !== index))}>
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" className="justify-self-start"
          onClick={() => setLines([...lines, { productId: '', quantity: '1', unitCost: '0' }])}>
          <Plus /> Add line
        </Button>
      </div>

      <Field label="Notes (optional)" htmlFor="po-notes">
        <Input id="po-notes" name="notes" maxLength={1000} />
      </Field>
      <FormError error={createOrder.error} />
      <DialogFooter>
        <Button type="submit" disabled={createOrder.isPending || !supplierId || !warehouseId || lines.some((l) => !l.productId)}>
          {createOrder.isPending ? 'Creating…' : 'Create order'}
        </Button>
      </DialogFooter>
    </form>
  )
}
