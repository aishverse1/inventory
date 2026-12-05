import { Button } from '@/components/ui/button'
import { PAGE_SIZE } from '@/api/types'

/** Newer / older buttons for long lists (the ledger and audit trail). */
export function Pager({ page, onPageChange, itemCount }: { page: number; onPageChange: (page: number) => void; itemCount: number }) {
  return (
    <div className="mt-4 flex items-center justify-end gap-2 text-sm text-muted-foreground">
      <span>Page {page + 1}</span>
      <Button variant="outline" size="sm" disabled={page === 0} onClick={() => onPageChange(page - 1)}>
        Newer
      </Button>
      <Button variant="outline" size="sm" disabled={itemCount < PAGE_SIZE} onClick={() => onPageChange(page + 1)}>
        Older
      </Button>
    </div>
  )
}
