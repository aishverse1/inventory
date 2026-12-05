import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useDeleteProduct, useProducts, useSaveProduct } from '@/api/catalog'
import type { Product } from '@/api/types'
import { Field } from '@/components/Field'
import { FormError } from '@/components/FormError'
import { PageHeader } from '@/components/PageHeader'
import { TableState } from '@/components/TableState'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/lib/auth'
import { toastError } from '@/lib/errors'
import { textField } from '@/lib/format'

export function ProductsPage() {
  const { isAdmin } = useAuth()
  const [search, setSearch] = useState('')
  // null = dialog closed, 'new' = create, Product = edit that product
  const [editing, setEditing] = useState<Product | 'new' | null>(null)
  const products = useProducts(search.trim())
  const deleteProduct = useDeleteProduct()
  const items = products.data?.items ?? []

  function handleDelete(product: Product) {
    if (!confirm(`Delete ${product.sku} (${product.name})?`)) return
    deleteProduct.mutate(product.id, {
      onSuccess: () => toast.success('Product deleted.'),
      onError: toastError,
    })
  }

  return (
    <>
      <PageHeader
        title="Products"
        actions={
          isAdmin && (
            <Button onClick={() => setEditing('new')}>
              <Plus /> New product
            </Button>
          )
        }
      />
      <Input placeholder="Search SKU or name" value={search} onChange={(e) => setSearch(e.target.value)} className="mb-4 w-64" />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>SKU</TableHead>
            <TableHead>Name</TableHead>
            <TableHead className="text-right">In stock</TableHead>
            <TableHead className="text-right">Reorder at</TableHead>
            {isAdmin && <TableHead className="text-right">Actions</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState columns={isAdmin ? 5 : 4} isLoading={products.isLoading} error={products.error} isEmpty={items.length === 0} />
          {items.map((product) => (
            <TableRow key={product.id}>
              <TableCell className="font-mono">{product.sku}</TableCell>
              <TableCell>
                <Link to={`/products/${product.id}`} className="hover:underline">
                  {product.name}
                </Link>
              </TableCell>
              <TableCell className="text-right">{product.totalQuantity}</TableCell>
              <TableCell className="text-right text-muted-foreground">{product.reorderLevel}</TableCell>
              {isAdmin && (
                <TableCell className="text-right">
                  <Button size="icon-sm" variant="ghost" title="Edit" onClick={() => setEditing(product)}>
                    <Pencil />
                  </Button>
                  <Button size="icon-sm" variant="ghost" title="Delete" onClick={() => handleDelete(product)}>
                    <Trash2 />
                  </Button>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          {editing !== null && (
            <ProductForm product={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function ProductForm({ product, onDone }: { product?: Product; onDone: () => void }) {
  const saveProduct = useSaveProduct()

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    saveProduct.mutate(
      {
        id: product?.id,
        sku: String(form.get('sku')).trim(),
        name: String(form.get('name')).trim(),
        description: textField(form, 'description'),
        reorderLevel: Number(form.get('reorderLevel')),
      },
      {
        onSuccess: () => {
          toast.success(product ? 'Product updated.' : 'Product created.')
          onDone()
        },
      },
    )
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{product ? `Edit ${product.sku}` : 'New product'}</DialogTitle>
      </DialogHeader>
      <div className="grid grid-cols-2 gap-4">
        <Field label="SKU" htmlFor="sku">
          <Input id="sku" name="sku" required maxLength={64} defaultValue={product?.sku} />
        </Field>
        <Field label="Reorder level" htmlFor="reorderLevel">
          <Input id="reorderLevel" name="reorderLevel" type="number" min={0} required defaultValue={product?.reorderLevel ?? 0} />
        </Field>
      </div>
      <Field label="Name" htmlFor="name">
        <Input id="name" name="name" required maxLength={200} defaultValue={product?.name} />
      </Field>
      <Field label="Description" htmlFor="description">
        <Textarea id="description" name="description" maxLength={2000} rows={3} defaultValue={product?.description ?? ''} />
      </Field>
      <FormError error={saveProduct.error} />
      <DialogFooter>
        <Button type="submit" disabled={saveProduct.isPending}>
          {saveProduct.isPending ? 'Saving…' : 'Save'}
        </Button>
      </DialogFooter>
    </form>
  )
}
