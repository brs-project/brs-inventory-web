import { useMemo } from 'react'
import { format } from 'date-fns'
import { ClipboardList, ChevronDown, ChevronUp } from 'lucide-react'
import { Badge } from '@components/ui/Badge'
import { iconButton } from '@components/ui/styles'
import { cn } from '@lib/utils'
import { FormCompletion } from './FormCompletion'
import type { Party, Quality } from '@types'

export interface TransactionPreviewProps {
  date?: Date
  billNumber?: string
  status?: 'completed' | 'draft'
  partyId?: string
  qualityId?: string
  vehicleInId?: string
  inwardWeight?: number
  parties: Party[]
  qualities: Quality[]
  isMobileOpen?: boolean
  onToggleMobile?: () => void
}

export function TransactionPreview({
  date,
  billNumber,
  status = 'completed',
  partyId,
  qualityId,
  vehicleInId,
  inwardWeight = 0,
  parties,
  qualities,
  isMobileOpen = false,
  onToggleMobile,
}: TransactionPreviewProps) {
  const selectedParty = useMemo(() => {
    return parties.find((p) => p.id === partyId)
  }, [parties, partyId])

  const selectedQuality = useMemo(() => {
    return qualities.find((q) => q.id === qualityId)
  }, [qualities, qualityId])

  // Count filled required / core fields for progress calculation
  const completedFieldsCount = useMemo(() => {
    let count = 0
    if (date) count++
    if (partyId) count++
    if (qualityId) count++
    if (inwardWeight > 0) count++
    if (vehicleInId) count++
    return count
  }, [date, partyId, qualityId, inwardWeight, vehicleInId])

  const inwardNum = Number(inwardWeight) || 0

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      {/* Panel Header */}
      <div
        onClick={onToggleMobile}
        className="bg-zinc-50/90 border-b border-zinc-200 px-4 sm:px-5 py-3.5 flex items-center justify-between cursor-pointer lg:cursor-default"
      >
        <div className="flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-slate-600" />
          <h3 className="text-sm font-semibold text-zinc-800 tracking-tight">
            Transaction Preview
          </h3>
        </div>

        <div className="flex items-center gap-2">
          {/* Mobile Accordion Toggle Icon */}
          <button
            type="button"
            className={iconButton('-my-2 -mr-2 lg:hidden')}
            aria-label="Toggle preview"
            aria-expanded={isMobileOpen}
          >
            {isMobileOpen ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Body: Collapsible on mobile, always open on lg */}
      <div className={cn('p-4 sm:p-5 space-y-4', !isMobileOpen && 'hidden lg:block')}>
        {/* Basic Details */}
        <div>
          <h4 className="mb-2 text-[13px] font-semibold text-slate-900">
            Consignment
          </h4>
          <div className="space-y-1 text-sm">
            <div className="flex items-center justify-between py-0.5">
              <span className="text-slate-600">Date:</span>
              <span className="font-medium text-zinc-800">
                {date ? format(date, 'dd MMM yyyy') : <span className="text-slate-600">—</span>}
              </span>
            </div>

            <div className="flex items-center justify-between py-0.5">
              <span className="text-slate-600">Party:</span>
              <span className="font-medium text-zinc-800 text-right truncate max-w-[190px]">
                {selectedParty ? (
                  `${selectedParty.party_name} (${selectedParty.party_code})`
                ) : (
                  <span className="text-slate-600">— (not selected)</span>
                )}
              </span>
            </div>

            <div className="flex items-center justify-between py-0.5">
              <span className="text-slate-600">Quality:</span>
              <span className="font-medium text-zinc-800 text-right truncate max-w-[190px]">
                {selectedQuality ? (
                  `${selectedQuality.quality_name}`
                ) : (
                  <span className="text-slate-600">— (not selected)</span>
                )}
              </span>
            </div>

            <div className="flex items-center justify-between py-0.5">
              <span className="text-slate-600">Bill No:</span>
              <span className="font-mono font-medium text-zinc-800">
                {billNumber || <span className="text-slate-600">—</span>}
              </span>
            </div>

            <div className="flex items-center justify-between py-0.5">
              <span className="text-slate-600">Status:</span>
              <Badge tone={status === 'completed' ? 'done' : 'off'}>{status === 'completed' ? 'Completed' : 'Draft'}</Badge>
            </div>
          </div>
        </div>

        <hr className="border-zinc-100" />

        {/* Weight and lorry */}
        <div>
          <h4 className="mb-2 text-[13px] font-semibold text-slate-900">
            Weight and lorry
          </h4>
          <div className="space-y-1 text-sm">
            <div className="flex items-center justify-between py-0.5">
              <span className="text-slate-600">Inward Weight:</span>
              <span className="font-mono font-semibold tabular-nums text-zinc-800">{inwardNum > 0 ? `${inwardNum.toFixed(3)} MT` : '—'}</span>
            </div>

            <div className="flex items-center justify-between py-0.5">
              <span className="text-slate-600">In Lorry:</span>
              <span className="font-mono font-medium text-zinc-800 truncate max-w-[190px]">
                {vehicleInId || <span className="text-slate-600">—</span>}
              </span>
            </div>
          </div>
        </div>

        <hr className="border-zinc-100" />

        {/* Form Completion Progress */}
        <FormCompletion completedFields={completedFieldsCount} totalFields={5} />
      </div>
    </div>
  )
}

export default TransactionPreview
