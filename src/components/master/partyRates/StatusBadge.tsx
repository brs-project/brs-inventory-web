import { cn } from '@lib/utils'
import type { RateStatus } from '../../../types/partyRates'

const STYLES: Record<RateStatus, string> = {
  Active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Upcoming: 'bg-blue-50 text-blue-700 border-blue-200',
  Expired: 'bg-slate-100 text-slate-600 border-slate-200',
  Inactive: 'bg-slate-50 text-slate-500 border-slate-200',
}

export function StatusBadge({ status }: { status: RateStatus }) {
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium', STYLES[status])}>
      {status}
    </span>
  )
}
