import { Download } from 'lucide-react'
import { downloadReport, useReports } from '@/api/admin'
import { PageHeader } from '@/components/PageHeader'
import { TableState } from '@/components/TableState'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { toastError } from '@/lib/errors'
import { formatBytes, formatDateTime, humanize } from '@/lib/format'

export function ReportsPage() {
  const reports = useReports()
  const items = reports.data?.items ?? []

  return (
    <>
      <PageHeader title="Reports" description="A stock-level report is generated every night." />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Generated</TableHead>
            <TableHead>Report</TableHead>
            <TableHead className="text-right">Rows</TableHead>
            <TableHead className="text-right">Size</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableState columns={5} isLoading={reports.isLoading} error={reports.error} isEmpty={items.length === 0}
            emptyText="No reports yet. The first one appears after the nightly job runs." />
          {items.map((report) => (
            <TableRow key={report.id}>
              <TableCell>{formatDateTime(report.createdAt)}</TableCell>
              <TableCell>{humanize(report.kind)}</TableCell>
              <TableCell className="text-right">{report.rowCount}</TableCell>
              <TableCell className="text-right">{formatBytes(report.sizeBytes)}</TableCell>
              <TableCell className="text-right">
                <Button size="sm" variant="outline" onClick={() => downloadReport(report).catch(toastError)}>
                  <Download /> CSV
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  )
}
