/** Move stock from one warehouse to another (both sides change together, or neither does). */
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useProducts, useWarehouses } from '@/api/catalog'
import { useCreateTransfer } from '@/api/stock'
import { Field } from '@/components/Field'
import { FormError } from '@/components/FormError'
import { SelectField } from '@/components/SelectField'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useIdempotencyKey } from '@/hooks/useIdempotencyKey'

export function TransferDialog({
  open,
  onOpenChange,
  productId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  productId?: number
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogContent>{open && <TransferForm productId={productId} onDone={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function TransferForm({ productId: initialProductId, onDone }: { productId?: number; onDone: () => void }) {
  const products = useProducts()
  const warehouses = useWarehouses()
  const createTransfer = useCreateTransfer()
  const idempotency = useIdempotencyKey()

  const [productId, setProductId] = useState(initialProductId ? String(initialProductId) : '')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const warehouseOptions = (warehouses.data?.items ?? []).map((w) => ({ value: String(w.id), label: `${w.code} · ${w.name}` }))

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    createTransfer.mutate(
      {
        productId: Number(productId),
        fromWarehouseId: Number(from),
        toWarehouseId: Number(to),
        quantity: Number(form.get('quantity')),
        note: String(form.get('note') ?? '').trim() || undefined,
        idempotencyKey: idempotency.key,
      },
      {
        onSuccess: () => {
          idempotency.renew()
          toast.success('Stock transferred.')
          onDone()
        },
      },
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Transfer stock</DialogTitle>
      </DialogHeader>
      <Field label="Product" htmlFor="transfer-product">
        <SelectField
          id="transfer-product"
          value={productId}
          onChange={setProductId}
          options={(products.data?.items ?? []).map((p) => ({ value: String(p.id), label: `${p.sku} · ${p.name}` }))}
        />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="From" htmlFor="transfer-from">
          <SelectField id="transfer-from" value={from} onChange={setFrom} options={warehouseOptions} />
        </Field>
        <Field label="To" htmlFor="transfer-to">
          <SelectField id="transfer-to" value={to} onChange={setTo} options={warehouseOptions.filter((o) => o.value !== from)} />
        </Field>
      </div>
      <Field label="Quantity" htmlFor="transfer-quantity">
        <Input id="transfer-quantity" name="quantity" type="number" min={1} step={1} required defaultValue={1} />
      </Field>
      <Field label="Note (optional)" htmlFor="transfer-note">
        <Input id="transfer-note" name="note" maxLength={500} />
      </Field>
      <FormError error={createTransfer.error} />
      <DialogFooter>
        <Button type="submit" disabled={createTransfer.isPending || !productId || !from || !to}>
          {createTransfer.isPending ? 'Transferring…' : 'Transfer'}
        </Button>
      </DialogFooter>
    </form>
  )
}
