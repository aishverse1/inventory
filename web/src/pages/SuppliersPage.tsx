import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useDeleteSupplier, useSaveSupplier, useSuppliers } from '@/api/catalog'
import type { Supplier } from '@/api/types'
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

export function SuppliersPage() {
  const { isAdmin } = useAuth()
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null)
  const suppliers = useSuppliers()
  const deleteSupplier = useDeleteSupplier()
  const items = suppliers.data?.items ?? []

  function handleDelete(supplier: Supplier) {
    if (!confirm(`Delete supplier ${supplier.name}?`)) return
    deleteSupplier.mutate(supplier.id, { onSuccess: () => toast.success('Supplier deleted.'), onError: toastError })
  }

  return (
    <>
      <PageHeader
        title="Suppliers"
        actions={isAdmin && <Button onClick={() => setEditing('new')}><Plus /> New supplier</Button>}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Phone</TableHead>
            {isAdmin && <TableHead className="text-right">Actions</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState columns={isAdmin ? 4 : 3} isLoading={suppliers.isLoading} error={suppliers.error} isEmpty={items.length === 0} />
          {items.map((s) => (
            <TableRow key={s.id}>
              <TableCell>{s.name}</TableCell>
              <TableCell className="text-muted-foreground">{s.email}</TableCell>
              <TableCell className="text-muted-foreground">{s.phone}</TableCell>
              {isAdmin && (
                <TableCell className="text-right">
                  <Button size="icon-sm" variant="ghost" title="Edit" onClick={() => setEditing(s)}><Pencil /></Button>
                  <Button size="icon-sm" variant="ghost" title="Delete" onClick={() => handleDelete(s)}><Trash2 /></Button>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          {editing !== null && (
            <SupplierForm supplier={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function SupplierForm({ supplier, onDone }: { supplier?: Supplier; onDone: () => void }) {
  const saveSupplier = useSaveSupplier()

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    saveSupplier.mutate(
      {
        id: supplier?.id,
        name: String(form.get('name')).trim(),
        email: textField(form, 'email'),
        phone: textField(form, 'phone'),
      },
      {
        onSuccess: () => {
          toast.success(supplier ? 'Supplier updated.' : 'Supplier created.')
          onDone()
        },
      },
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{supplier ? `Edit ${supplier.name}` : 'New supplier'}</DialogTitle>
      </DialogHeader>
      <Field label="Name" htmlFor="name">
        <Input id="name" name="name" required maxLength={200} defaultValue={supplier?.name} />
      </Field>
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" defaultValue={supplier?.email ?? ''} />
      </Field>
      <Field label="Phone" htmlFor="phone">
        <Input id="phone" name="phone" maxLength={50} defaultValue={supplier?.phone ?? ''} />
      </Field>
      <FormError error={saveSupplier.error} />
      <DialogFooter>
        <Button type="submit" disabled={saveSupplier.isPending}>{saveSupplier.isPending ? 'Saving…' : 'Save'}</Button>
      </DialogFooter>
    </form>
  )
}
