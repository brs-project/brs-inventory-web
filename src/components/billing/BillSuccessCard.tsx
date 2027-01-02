import { Link } from 'react-router-dom'
import { CheckCircle2 } from 'lucide-react'
import { Badge } from '@components/ui/Badge'
import { button, card } from '@components/ui/styles'
import { formatISTDate } from '@lib/dateUtils'
import { formatCurrency, formatMT, formatRate, formatKG, invoiceAmount } from '@lib/billCalculations'
import { NOT_RATED, isUnrated } from '@lib/agreedRate'
import { cn } from '@lib/utils'
import type { BillEntry } from '@types'

export interface BillSuccessCardProps {
  entry: BillEntry
  onAddAnother: () => void
}

export function BillSuccessCard({
  entry,
  onAddAnother,
}: BillSuccessCardProps) {
  const partyDisplayName =
    entry.parties?.party_name || entry.party_code || 'Unknown Party'
  const qualityDisplayName =
    entry.qualities?.quality_name || 'Material'
  const unrated = isUnrated(entry)
  const invoice = invoiceAmount(entry)
  // Other roles never receive the agreed rate, so for them nothing worked out from it is shown.
  const rateHidden = entry.actual_rate === null && !unrated

  const row = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-3 py-1.5 sm:block">
      <dt className="text-slate-600">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-slate-900 sm:text-left">{value}</dd>
    </div>
  )

  return (
    <div className={cn(card, 'space-y-4 p-4')}>
      <div role="status">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <CheckCircle2 className="h-5 w-5 text-green-700" aria-hidden="true" />
          Bill Entry Saved Successfully!
        </h2>
        <p className="text-[13px] text-slate-600">Transaction record and RTGS adjustment calculations have been registered.</p>
      </div>

      <dl className="grid grid-cols-1 gap-x-5 rounded-lg bg-slate-50 p-3 text-sm tabular-nums sm:grid-cols-2 lg:grid-cols-4">
        {row('Bill no.', entry.bill_number ? <span className="font-id">{entry.bill_number}</span> : '—')}
        {row('Date', formatISTDate(entry.bill_date))}
        {row('Party', `${entry.party_code} • ${partyDisplayName}`)}
        {row('Quality', qualityDisplayName)}
        {row('Lorry no.', <span className="font-id">{entry.lorry_number}</span>)}
        {row('Quantity', `${formatMT(entry.quantity_mt)} (${formatKG(entry.quantity_kg)})`)}
        {row('Invoice rate', entry.bill_rate === null ? 'Not entered yet' : formatRate(entry.bill_rate))}
        {!rateHidden && row('Agreed rate', entry.actual_rate === null ? NOT_RATED : formatRate(entry.actual_rate))}
        {unrated && invoice !== null && row('Invoice amount', formatCurrency(invoice))}
      </dl>

      {!rateHidden && (
        <div className="space-y-1">
          <p className="text-[13px] text-slate-600">RTGS Settlement Amount</p>
          <p className="text-xl font-semibold tabular-nums text-slate-900">{unrated ? NOT_RATED : formatCurrency(Math.abs(entry.rtgs_amount))}</p>
          {unrated && <p className="text-[13px] text-slate-600">{entry.bill_rate === null ? 'Enter the invoice rate to work out the amount' : 'Enter the agreed rate to work out the amount'}</p>}
          {entry.billing_type === 'under' && <Badge tone="waiting">Under Billing &bull; Payment Pending</Badge>}
          {entry.billing_type === 'over' && <Badge tone="problem">Over Billing &bull; Refund / Debit Note</Badge>}
          {entry.billing_type === 'exact' && <Badge tone="done">Exact Match &bull; No Adjustment Needed</Badge>}
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
        <Link to="/billing/list" className={button()}>View Bill Sheet</Link>
        <button type="button" onClick={onAddAnother} className={button('main')}>Add Another Bill Entry</button>
      </div>
    </div>
  )
}

export default BillSuccessCard
