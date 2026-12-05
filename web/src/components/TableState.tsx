import { TableCell, TableRow } from '@/components/ui/table'
import { errorMessage } from '@/lib/errors'

/**
 * Renders a single full-width row for "loading", "error" or "nothing here yet".
 * Returns null when there is data, so the table shows its normal rows.
 */
export function TableState({
  columns,
  isLoading,
  error,
  isEmpty,
  emptyText = 'Nothing here yet.',
}: {
  columns: number
  isLoading: boolean
  error: unknown
  isEmpty: boolean
  emptyText?: string
}) {
  let text: string | null = null
  if (isLoading) text = 'Loading…'
  else if (error) text = errorMessage(error)
  else if (isEmpty) text = emptyText
  if (!text) return null

  return (
    <TableRow>
      <TableCell colSpan={columns} className={`py-10 text-center ${error ? 'text-destructive' : 'text-muted-foreground'}`}>
        {text}
      </TableCell>
    </TableRow>
  )
}
