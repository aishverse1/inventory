import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useDeleteWarehouse, useSaveWarehouse, useWarehouses } from '@/api/catalog'
import type { Warehouse } from '@/api/types'
import { Field } from '@/components/Field'
import { FormError } from '@/components/FormError'
import { PageHeader } from '@/components/PageHeader'
import { TableState } from '@/components/TableState'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/lib/auth'
import { toastError } from '@/lib/errors'
import { textField } from '@/lib/format'

export function WarehousesPage() {
  const { isAdmin } = useAuth()
  const [editing, setEditing] = useState<Warehouse | 'new' | null>(null)
  const warehouses = useWarehouses()
  const deleteWarehouse = useDeleteWarehouse()
  const items = warehouses.data?.items ?? []

  function handleDelete(warehouse: Warehouse) {
    if (!confirm(`Delete warehouse ${warehouse.code}?`)) return
    deleteWarehouse.mutate(warehouse.id, { onSuccess: () => toast.success('Warehouse deleted.'), onError: toastError })
  }

  return (
    <>
      <PageHeader
        title="Warehouses"
        actions={isAdmin && <Button onClick={() => setEditing('new')}><Plus /> New warehouse</Button>}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Code</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Address</TableHead>
            <TableHead className="text-right">Products</TableHead>
            <TableHead className="text-right">Units</TableHead>
            {isAdmin && <TableHead className="text-right">Actions</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState columns={isAdmin ? 6 : 5} isLoading={warehouses.isLoading} error={warehouses.error} isEmpty={items.length === 0} />
          {items.map((w) => (
            <TableRow key={w.id}>
              <TableCell className="font-mono">{w.code}</TableCell>
              <TableCell>{w.name}</TableCell>
              <TableCell className="text-muted-foreground">{w.address}</TableCell>
              <TableCell className="text-right">{w.productCount}</TableCell>
              <TableCell className="text-right">{w.totalUnits}</TableCell>
              {isAdmin && (
                <TableCell className="text-right">
                  <Button size="icon-sm" variant="ghost" title="Edit" onClick={() => setEditing(w)}><Pencil /></Button>
                  <Button size="icon-sm" variant="ghost" title="Delete" onClick={() => handleDelete(w)}><Trash2 /></Button>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          {editing !== null && (
            <WarehouseForm warehouse={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function WarehouseForm({ warehouse, onDone }: { warehouse?: Warehouse; onDone: () => void }) {
  const saveWarehouse = useSaveWarehouse()

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    saveWarehouse.mutate(
      {
        id: warehouse?.id,
        code: String(form.get('code')).trim(),
        name: String(form.get('name')).trim(),
        address: textField(form, 'address'),
      },
      {
        onSuccess: () => {
          toast.success(warehouse ? 'Warehouse updated.' : 'Warehouse created.')
          onDone()
        },
      },
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{warehouse ? `Edit ${warehouse.code}` : 'New warehouse'}</DialogTitle>
      </DialogHeader>
      <Field label="Code" htmlFor="code">
        <Input id="code" name="code" required maxLength={32} defaultValue={warehouse?.code} />
      </Field>
      <Field label="Name" htmlFor="name">
        <Input id="name" name="name" required maxLength={200} defaultValue={warehouse?.name} />
      </Field>
      <Field label="Address" htmlFor="address">
        <Input id="address" name="address" maxLength={500} defaultValue={warehouse?.address ?? ''} />
      </Field>
      <FormError error={saveWarehouse.error} />
      <DialogFooter>
        <Button type="submit" disabled={saveWarehouse.isPending}>{saveWarehouse.isPending ? 'Saving…' : 'Save'}</Button>
      </DialogFooter>
    </form>
  )
}
