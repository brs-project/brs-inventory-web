import { useMemo } from 'react'
import { format } from 'date-fns'
import { Badge } from '@components/ui/Badge'
import { DISPATCH_STATUS } from '@lib/entryStatus'
import { FIELD_LABELS } from '@lib/fieldLabels'
import { cn } from '@lib/utils'
import type { Party, Quality } from '@types'

export interface DispatchPreviewData {
  dispatch_date: string
  status: 'dispatched' | 'draft' | 'cancelled'
  dispatch_bill_number: string
  quality_id: string
  lorry_number: string
  bill_weight: number | ''
  party_id: string
  bill_number?: string
  transporter: string
}

export interface DispatchPreviewPanelProps {
  data: DispatchPreviewData
  qualities: Quality[]
  parties: Party[]
  className?: string
}

export function DispatchPreviewPanel({
  data,
  qualities,
  parties,
  className,
}: DispatchPreviewPanelProps) {
  const selectedQuality = useMemo(
    () => (qualities || []).find((q) => q && q.id === data?.quality_id),
    [qualities, data?.quality_id]
  )

  const selectedParty = useMemo(
    () => (parties || []).find((p) => p && p.id === data?.party_id),
    [parties, data?.party_id]
  )

  const dateDisplay = useMemo(() => {
    try {
      if (!data.dispatch_date) return '—'
      const d = new Date(data.dispatch_date)
      return isNaN(d.getTime()) ? data.dispatch_date : format(d, 'dd MMM yyyy')
    } catch {
      return data.dispatch_date || '—'
    }
  }, [data.dispatch_date])

  const weightNum = typeof data.bill_weight === 'number' ? data.bill_weight : 0
  const weightKg = Math.round(weightNum * 1000)

  // Calculate completion percentage based on 7 required fields
  const completionStats = useMemo(() => {
    let filled = 0
    if (data.dispatch_date) filled++
    if (data.quality_id) filled++
    if (data.lorry_number) filled++
    if (typeof data.bill_weight === 'number' && data.bill_weight > 0) filled++
    if (data.party_id) filled++
    if (data.transporter) filled++
    if (data.dispatch_bill_number) filled++

    const total = 7
    const percent = Math.round((filled / total) * 100)
    const isComplete = filled === total

    return { filled, total, percent, isComplete }
  }, [data])

  const row = (label: string, value: React.ReactNode) => (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-slate-600">{label}</dt>
      <dd className="min-w-0 text-right text-slate-900">{value || '—'}</dd>
    </div>
  )

  return (
    <div className={cn('space-y-4 p-4 text-sm', className)}>
      <h3 className="hidden font-semibold text-slate-900 lg:block">Dispatch Preview</h3>

      <div className="rounded-lg bg-primary-50 px-3 py-2.5">
        <p className="text-[13px] text-slate-700">Bill weight</p>
        <p className="text-xl font-semibold tabular-nums text-primary">{weightNum > 0 ? `${weightNum.toFixed(3)} MT` : '—'}</p>
        {weightNum > 0 && <p className="text-[13px] tabular-nums text-slate-700">= {weightKg.toLocaleString('en-IN')} kg</p>}
      </div>

      <dl className="space-y-1.5">
        {row('Date', dateDisplay)}
        {row('Status', <Badge tone={DISPATCH_STATUS[data.status].tone}>{DISPATCH_STATUS[data.status].word}</Badge>)}
        {row('Dispatch Bill', data.dispatch_bill_number && <span className="font-id">{data.dispatch_bill_number}</span>)}
        {row('Quality', selectedQuality?.quality_name)}
        {row(FIELD_LABELS.lorryNo, data.lorry_number && <span className="font-id">{data.lorry_number}</span>)}
        {row('Party', selectedParty && (
          <>
            {selectedParty.party_name}
            {selectedParty.party_code && (
              <span className="block text-[13px] text-slate-600">
                {selectedParty.party_code}
                {selectedParty.city ? ` • ${selectedParty.city}` : ''}
              </span>
            )}
          </>
        ))}
        {row('Transporter', data.transporter)}
        {row(FIELD_LABELS.purchaseRef, data.bill_number && <span className="font-id">{data.bill_number}</span>)}
      </dl>

      <div className="space-y-1.5 border-t border-slate-200 pt-3">
        <div className="flex items-center justify-between">
          <span className="font-medium text-slate-900">Form Completion</span>
          <span className="tabular-nums text-slate-700">{completionStats.filled} / {completionStats.total} fields</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full rounded-full bg-primary" style={{ width: `${completionStats.percent}%` }} />
        </div>
        <p className="text-[13px] text-slate-600">
          {completionStats.isComplete ? 'All required fields complete' : 'Fill all mandatory fields to save dispatch.'}
        </p>
      </div>
    </div>
  )
}

export default DispatchPreviewPanel
