import { ArrowLeftRight } from 'lucide-react'
import { useState } from 'react'
import { useTransfers } from '@/api/stock'
import { PageHeader } from '@/components/PageHeader'
import { Pager } from '@/components/Pager'
import { TransferDialog } from '@/components/stock/TransferDialog'
import { TableState } from '@/components/TableState'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/lib/auth'
import { formatDateTime } from '@/lib/format'

export function TransfersPage() {
  const { isAdmin } = useAuth()
  const [page, setPage] = useState(0)
  const [dialogOpen, setDialogOpen] = useState(false)
  const transfers = useTransfers(page)
  const items = transfers.data?.items ?? []

  return (
    <>
      <PageHeader
        title="Transfers"
        description="Stock moved between warehouses."
        actions={
          isAdmin && (
            <Button onClick={() => setDialogOpen(true)}>
              <ArrowLeftRight /> New transfer
            </Button>
          )
        }
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Product</TableHead>
            <TableHead>From → To</TableHead>
            <TableHead className="text-right">Quantity</TableHead>
            <TableHead>Note</TableHead>
            <TableHead>By</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState columns={6} isLoading={transfers.isLoading} error={transfers.error} isEmpty={items.length === 0} />
          {items.map((t) => (
            <TableRow key={t.id}>
              <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(t.createdAt)}</TableCell>
              <TableCell>
                <span className="font-mono">{t.sku}</span> {t.productName}
              </TableCell>
              <TableCell>
                {t.fromWarehouseCode} → {t.toWarehouseCode}
              </TableCell>
              <TableCell className="text-right font-medium">{t.quantity}</TableCell>
              <TableCell className="text-muted-foreground">{t.note}</TableCell>
              <TableCell className="text-muted-foreground">{t.createdByEmail}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pager page={page} onPageChange={setPage} itemCount={items.length} />
      <TransferDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </>
  )
}
