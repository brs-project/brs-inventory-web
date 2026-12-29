import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { formatISTDate, formatISTDateTime } from '@lib/dateUtils'
import { formatCurrency } from '@lib/billCalculations'
import { NOT_RATED, PAYMENT_LOCK_NOTE, billBalance, isLockedByPayment, isUnrated, payBlock } from '@lib/agreedRate'
import { StatusText } from '@components/ui/StatusDot'
import { PaymentPanel } from './PaymentPanel'
import type { BillEntry } from '@types'

export interface BillDetailDrawerProps {
  open: boolean
  onClose: () => void
  entry?: BillEntry | null
  onEdit?: (entry: BillEntry) => void
  onMarkAsPaid?: (entry: BillEntry) => void
  onDelete?: (entry: BillEntry) => void
  /** A payment was reversed here, so the list is out of date. */
  onPaymentsChanged?: () => void
  /** When false, actual_rate, rate_diff, and Pay/Recover text are hidden. */
  isAdmin?: boolean
}

const IN = (n: number, d = 2) =>
  n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d })

function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="text-sm text-zinc-600">{label}</dt>
      <dd className={strong ? 'text-sm font-semibold tabular-nums text-zinc-900' : 'text-sm tabular-nums text-zinc-900'}>
        {value}
      </dd>
    </div>
  )
}

/** Right drawer: what the bill is, how the amount is worked out, and where settlement stands. */
export function BillDetailDrawer({ open, onClose, entry, onEdit, onMarkAsPaid, onDelete, onPaymentsChanged, isAdmin = false }: BillDetailDrawerProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!open) return
    returnFocus.current = document.activeElement as HTMLElement | null
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      returnFocus.current?.focus?.()
    }
  }, [open, onClose])

  if (!open || !entry) return null

  const isUnder = entry.billing_type === 'under'
  const isOver = entry.billing_type === 'over'
  // Only Admin knows that nothing is owed. For everyone else 'exact' just means the agreed rate is hidden.
  const isExact = isAdmin && entry.billing_type === 'exact' && entry.bill_rate !== null
  const unrated = isUnrated(entry)
  const needsInvoice = entry.bill_rate === null
  const kg = entry.quantity_kg || entry.quantity_mt * 1000
  const diff = Math.abs(entry.rate_difference ?? 0)
  const amount = Math.abs(entry.rtgs_amount)
  const left = billBalance(entry)?.left ?? 0
  const supplier = entry.parties?.party_name || '—'

  const locked = isLockedByPayment(entry)
  const settled = entry.payment_status === 'paid'
  const partial = entry.payment_status === 'partial'
  const canSettle = (entry.payment_status === 'pending' || entry.payment_status === 'partial') && !isExact && payBlock(entry) === null && !(entry.balance && !entry.balance.left)
  const statusLabel = isExact ? 'Nothing to pay' : settled ? 'Settled' : partial ? 'Part paid' : 'Pending'
  const statusTone = isExact ? 'neutral' : settled ? 'success' : partial ? 'warning' : 'warning'
  const utr = entry.rtgs_reference || entry.bank_utr || entry.bankUtr

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/20" onClick={onClose} aria-hidden="true" />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="bill-drawer-title"
        className="relative z-50 flex h-full w-full max-w-[440px] flex-col border-l border-zinc-200 bg-white"
      >
        <header className="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4">
          <div className="min-w-0">
            <h2 id="bill-drawer-title" className="truncate text-lg font-semibold text-zinc-900">
              {entry.bill_number ? <span className="font-id">{entry.bill_number}</span> : 'Bill entry'}
            </h2>
            <p className="mt-0.5 truncate text-sm text-zinc-600">
              {supplier} · {formatISTDate(entry.bill_date)}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <section aria-label="Calculation">
            <h3 className="text-sm font-semibold text-zinc-900">Calculation</h3>
            <dl className="mt-2 divide-y divide-zinc-100 border-y border-zinc-200">
              <Row label="Quantity" value={`${IN(entry.quantity_mt, 3)} MT × 1,000 = ${IN(kg, 0)} kg`} />
              {isAdmin && <Row label="Agreed rate (₹/kg)" value={entry.actual_rate === null ? NOT_RATED : IN(entry.actual_rate)} />}
              <Row label="Invoice rate (₹/kg)" value={entry.bill_rate === null ? 'Not entered yet' : IN(entry.bill_rate)} />
              {isAdmin && (
                <Row
                  label="Difference (₹/kg)"
                  value={unrated ? NOT_RATED : `${isOver ? '−' : ''}${IN(diff)}`}
                />
              )}
              {isAdmin && !unrated && <Row label={`${IN(diff)} × ${IN(kg, 0)} kg`} value={formatCurrency(amount)} strong />}
            </dl>
            {isAdmin && (
              <p className="mt-2 text-sm text-zinc-700">
                {isUnder && `Invoice is below the agreed rate. ${left > 0 ? `Pay ${formatCurrency(left)} by RTGS.` : 'Paid in full.'}`}
                {isOver && `Invoice is above the agreed rate. ${left > 0 ? `Recover ${formatCurrency(left)} from the supplier.` : 'Received in full.'}`}
                {isExact && 'Invoice matches the agreed rate. No adjustment.'}
                {unrated && !needsInvoice && 'This bill has no agreed rate yet. Enter it to work out the amount and settle the bill.'}
              </p>
            )}
            {needsInvoice && <p className="mt-2 text-sm text-zinc-700">Enter the invoice rate to work out the amount and settle the bill.</p>}
          </section>

          <section aria-label="Settlement">
            <h3 className="text-sm font-semibold text-zinc-900">Settlement</h3>
            <dl className="mt-2 divide-y divide-zinc-100 border-y border-zinc-200">
              <Row label="Status" value={<StatusText label={statusLabel} tone={statusTone} />} />
              <Row label="UTR / RTGS ref" value={utr ? <span className="font-id">{utr}</span> : '—'} />
            </dl>
            {!needsInvoice && !unrated && (
              <PaymentPanel key={`${entry.id}-${entry.payment_status}-${entry.updated_at}`} billId={entry.id} canReverse={isAdmin} onChanged={() => onPaymentsChanged?.()} />
            )}
          </section>

          <section aria-label="Details">
            <h3 className="text-sm font-semibold text-zinc-900">Details</h3>
            <dl className="mt-2 divide-y divide-zinc-100 border-y border-zinc-200">
              <Row label="Grade" value={entry.qualities?.quality_name || '—'} />
              <Row label="Lorry no." value={<span className="font-id">{entry.lorry_number}</span>} />
              {entry.remarks && <Row label="Remarks" value={entry.remarks} />}
            </dl>
            <p className="mt-2 text-xs text-zinc-500">Recorded {formatISTDateTime(entry.created_at)}</p>
          </section>
        </div>

        {locked && (onEdit || onDelete) && (
          <p className="border-t border-zinc-200 px-5 pt-3 text-sm text-zinc-600">{PAYMENT_LOCK_NOTE}</p>
        )}
        <footer className={`flex items-center justify-between gap-3 px-5 py-3 ${locked ? '' : 'border-t border-zinc-200'}`}>
          <div>
            {onDelete && !locked && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onDelete(entry)
                }}
                className="h-[38px] rounded-lg px-3 text-sm font-medium text-red-600 hover:bg-red-50 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600/40"
              >
                Delete
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {onEdit && !locked && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onEdit(entry)
                }}
                className="h-[38px] rounded-lg border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/40"
              >
                Edit rates
              </button>
            )}
            {canSettle && onMarkAsPaid && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  onMarkAsPaid(entry)
                }}
                className="h-[38px] rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
              >
                Record payment
              </button>
            )}
          </div>
        </footer>
      </aside>
    </div>
  )
}
