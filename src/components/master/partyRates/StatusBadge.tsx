import { Badge, type BadgeTone } from '@components/ui/Badge'
import type { RateStatus } from '../../../types/partyRates'

const TONES: Record<RateStatus, BadgeTone> = { Active: 'done', Upcoming: 'waiting', Expired: 'off', Inactive: 'off' }

export function StatusBadge({ status }: { status: RateStatus }) {
  return <Badge tone={TONES[status]}>{status}</Badge>
}
