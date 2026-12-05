/**
 * Add or remove stock in one warehouse. This is the "Click Remove stock" step of the user flow:
 * the request carries an Idempotency-Key, so double-clicks and automatic retries are applied once,
 * and on success every view showing quantities refreshes.
 */
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useProducts, useWarehouses } from '@/api/catalog'
import { useRecordMovement } from '@/api/stock'
import { MANUAL_REASONS, type ManualReason } from '@/api/types'
import { Field } from '@/components/Field'
import { FormError } from '@/components/FormError'
import { SelectField } from '@/components/SelectField'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useIdempotencyKey } from '@/hooks/useIdempotencyKey'
import { humanize } from '@/lib/format'

export interface MovementDefaults {
  productId?: number
  warehouseId?: number
  type?: 'add' | 'remove'
}

const ADD_REASONS: ManualReason[] = ['restock', 'customer_return', 'count_correction']
const REMOVE_REASONS: ManualReason[] = MANUAL_REASONS.filter((reason) => !['restock', 'customer_return'].includes(reason))

export function MovementDialog({
  open,
  onOpenChange,
  defaults,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaults: MovementDefaults
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogContent>
        {/* Mounted fresh each time the dialog opens, so it gets a new Idempotency-Key. */}
        {open && <MovementForm defaults={defaults} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function MovementForm({ defaults, onDone }: { defaults: MovementDefaults; onDone: () => void }) {
  const products = useProducts()
  const warehouses = useWarehouses()
  const recordMovement = useRecordMovement()
  const idempotency = useIdempotencyKey()

  const [type, setType] = useState<'add' | 'remove'>(defaults.type ?? 'remove')
  const [productId, setProductId] = useState(defaults.productId ? String(defaults.productId) : '')
  const [warehouseId, setWarehouseId] = useState(defaults.warehouseId ? String(defaults.warehouseId) : '')
  const [reason, setReason] = useState<ManualReason>(type === 'add' ? 'restock' : 'sale')
  const reasons = type === 'add' ? ADD_REASONS : REMOVE_REASONS

  function changeType(next: 'add' | 'remove') {
    setType(next)
    setReason(next === 'add' ? 'restock' : 'sale')
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    recordMovement.mutate(
      {
        productId: Number(productId),
        warehouseId: Number(warehouseId),
        type,
        quantity: Number(form.get('quantity')),
        reason,
        note: String(form.get('note') ?? '').trim() || undefined,
        idempotencyKey: idempotency.key,
      },
      {
        onSuccess: (movement) => {
          idempotency.renew()
          toast.success(`${type === 'add' ? 'Added' : 'Removed'}. ${movement.quantityAfter} now in stock.`)
          onDone()
        },
      },
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{type === 'add' ? 'Add stock' : 'Remove stock'}</DialogTitle>
      </DialogHeader>

      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant={type === 'add' ? 'default' : 'outline'} onClick={() => changeType('add')}>
          Add
        </Button>
        <Button type="button" variant={type === 'remove' ? 'default' : 'outline'} onClick={() => changeType('remove')}>
          Remove
        </Button>
      </div>

      <Field label="Product" htmlFor="movement-product">
        <SelectField
          id="movement-product"
          value={productId}
          onChange={setProductId}
          options={(products.data?.items ?? []).map((p) => ({ value: String(p.id), label: `${p.sku} · ${p.name}` }))}
        />
      </Field>
      <Field label="Warehouse" htmlFor="movement-warehouse">
        <SelectField
          id="movement-warehouse"
          value={warehouseId}
          onChange={setWarehouseId}
          options={(warehouses.data?.items ?? []).map((w) => ({ value: String(w.id), label: `${w.code} · ${w.name}` }))}
        />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Quantity" htmlFor="movement-quantity">
          <Input id="movement-quantity" name="quantity" type="number" min={1} step={1} required defaultValue={1} />
        </Field>
        <Field label="Reason" htmlFor="movement-reason">
          <SelectField
            id="movement-reason"
            value={reason}
            onChange={(value) => setReason(value as ManualReason)}
            options={reasons.map((r) => ({ value: r, label: humanize(r) }))}
          />
        </Field>
      </div>
      <Field label="Note (optional)" htmlFor="movement-note">
        <Textarea id="movement-note" name="note" maxLength={500} rows={2} />
      </Field>

      <FormError error={recordMovement.error} />
      <DialogFooter>
        <Button type="submit" disabled={recordMovement.isPending || !productId || !warehouseId}>
          {recordMovement.isPending ? 'Saving…' : type === 'add' ? 'Add stock' : 'Remove stock'}
        </Button>
      </DialogFooter>
    </form>
  )
}
