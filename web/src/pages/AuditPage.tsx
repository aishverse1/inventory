/** Admin only: who did what, and when. The trace id links each entry to Grafana. */
import { useState } from 'react'
import { useAudit } from '@/api/admin'
import { PageHeader } from '@/components/PageHeader'
import { Pager } from '@/components/Pager'
import { SelectField } from '@/components/SelectField'
import { TableState } from '@/components/TableState'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDateTime, humanize } from '@/lib/format'

const ENTITY_TYPES = ['product', 'warehouse', 'supplier', 'stock_movement', 'transfer', 'purchase_order', 'user']

export function AuditPage() {
  const [entityType, setEntityType] = useState('')
  const [page, setPage] = useState(0)
  const audit = useAudit({ entityType: entityType || undefined, page })
  const items = audit.data?.items ?? []

  return (
    <>
      <PageHeader title="Audit trail" description="Every change, who made it and when." />
      <SelectField
        className="mb-4 w-52"
        value={entityType || 'all'}
        onChange={(value) => {
          setEntityType(value === 'all' ? '' : value)
          setPage(0)
        }}
        options={[{ value: 'all', label: 'Everything' }, ...ENTITY_TYPES.map((t) => ({ value: t, label: humanize(t) }))]}
      />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Who</TableHead>
            <TableHead>Action</TableHead>
            <TableHead>Record</TableHead>
            <TableHead>Details</TableHead>
            <TableHead>Trace</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState columns={6} isLoading={audit.isLoading} error={audit.error} isEmpty={items.length === 0} />
          {items.map((entry) => (
            <TableRow key={entry.id}>
              <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(entry.createdAt)}</TableCell>
              <TableCell>{entry.userEmail ?? 'system'}</TableCell>
              <TableCell className="font-mono text-xs">{entry.action}</TableCell>
              <TableCell>{humanize(entry.entityType)} {entry.entityId && `#${entry.entityId}`}</TableCell>
              <TableCell className="max-w-sm truncate font-mono text-xs text-muted-foreground" title={JSON.stringify(entry.details)}>
                {JSON.stringify(entry.details)}
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">{entry.traceId?.slice(0, 8) ?? '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Pager page={page} onPageChange={setPage} itemCount={items.length} />
    </>
  )
}
