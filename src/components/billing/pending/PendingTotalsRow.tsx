import { formatCurrency } from '@lib/billCalculations'
import { excludedNote } from '@lib/agreedRate'

export interface PendingTotalsRowProps {
  totalEntries: number
  totalQuantityMT: number
  /** Null when no bill in the list has an agreed rate. */
  avgRateDiff: number | null
  /** What is left each way. Never netted. */
  toPay: number
  toReceive: number
  /** Bills left out of the average and the amount because they have no agreed rate. */
  unratedCount?: number
}

export function PendingTotalsRow({
  totalEntries,
  totalQuantityMT,
  avgRateDiff,
  toPay,
  toReceive,
  unratedCount = 0,
}: PendingTotalsRowProps) {
  return (
    <tfoot className="bg-[#F8F9FA] border-t-2 border-[#E5E7EB] select-none text-xs">
      <tr>
        {/* 1. Checkbox */}
        <td className="w-10 px-3 py-3"></td>

        {/* 2. Age */}
        <td className="w-20 px-3 py-3"></td>

        {/* 3. Supplier / Party */}
        <td className="w-48 px-3 py-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
            TOTALS ({totalEntries} {totalEntries === 1 ? 'slip' : 'slips'})
          </div>
        </td>

        {/* 4. Quality & Vehicle */}
        <td className="w-40 px-3 py-3"></td>

        {/* 5. Consignment MT */}
        <td className="w-24 px-3 py-3 text-right">
          <div className="font-mono font-bold text-[#111827] text-[13.5px] tabular-nums">
            {totalQuantityMT.toFixed(3)}
            <span className="text-xs font-normal text-slate-400 ml-1">MT</span>
          </div>
        </td>

        {/* 6. Rate Spread */}
        <td className="w-44 px-3 py-3 text-right">
          <div className="font-mono text-xs font-semibold text-[#4B5563] tabular-nums">
            {avgRateDiff === null ? '—' : `${avgRateDiff >= 0 ? '+' : ''}₹${avgRateDiff.toFixed(2)}`}
            <span className="text-[10px] font-normal text-slate-400 ml-1 uppercase">
              /kg avg
            </span>
          </div>
        </td>

        {/* 7. What is left to pay and to receive */}
        <td className="w-36 px-3 py-3 text-right">
          <div className="space-y-0.5">
            {([['To pay', toPay], ['To receive', toReceive]] as const).map(([label, amount]) => (
              <div key={label}>
                <span className="text-[11px] text-slate-600 block">{label}</span>
                <div className="font-mono font-bold text-slate-900 text-sm tabular-nums">{formatCurrency(amount)}</div>
              </div>
            ))}
            {unratedCount > 0 && <div className="text-[11px] text-slate-500">{excludedNote(unratedCount)}</div>}
          </div>
        </td>

        {/* 8. Actions */}
        <td className="w-36 px-3 py-3"></td>
      </tr>
    </tfoot>
  )
}
