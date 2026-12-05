import type { OrderStatus } from '@/api/types'
import { Badge } from '@/components/ui/badge'

const VARIANT = { ordered: 'outline', received: 'default', cancelled: 'secondary' } as const

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge variant={VARIANT[status]}>{status}</Badge>
}
