import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { formatISTDate, formatISTDateTime } from '@lib/dateUtils'
import { formatCurrency, invoiceAmount } from '@lib/billCalculations'
import { NOT_RATED, PAYMENT_LOCK_NOTE, billBalance, isLockedByPayment, isUnrated } from '@lib/agreedRate'
import { BILL_STATE, billState } from '@lib/billStatus'
import { StatusText } from '@components/ui/StatusDot'
import { button, iconButton } from '@components/ui/styles'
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
      if (e.key === 'Escape' && !e.defaultPrevented) onClose()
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
  const invoice = invoiceAmount({ bill_rate: entry.bill_rate, quantity_kg: kg })
  const left = billBalance(entry)?.left ?? 0
  const supplier = entry.parties?.party_name || '—'

  const locked = isLockedByPayment(entry)
  const state = billState(entry, isAdmin)
  const canSettle = state === 'pending' || state === 'part'
  const status = BILL_STATE[state]
  const utr = entry.rtgs_reference || entry.bank_utr || entry.bankUtr

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/20" onClick={onClose} aria-hidden="true" />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="bill-drawer-title"
        className="relative z-50 flex h-full w-full sm:max-w-[440px] flex-col border-l border-zinc-200 bg-white"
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
            className={iconButton('-mr-2 -mt-1')}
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
              {isAdmin && unrated && invoice !== null && <Row label="Invoice amount (at invoice rate)" value={formatCurrency(invoice)} strong />}
              {isAdmin && !unrated && <Row label={`${IN(diff)} × ${IN(kg, 0)} kg`} value={formatCurrency(amount)} strong />}
            </dl>
            {isAdmin && (
              <p className="mt-2 text-sm text-zinc-700">
                {isUnder && `Invoice is below the agreed rate. ${left > 0 ? `Pay ${formatCurrency(left)} by RTGS.` : 'Paid in full.'}`}
                {isOver && `Invoice is above the agreed rate. ${left > 0 ? `Recover ${formatCurrency(left)} from the supplier.` : 'Received in full.'}`}
                {isExact && 'Invoice matches the agreed rate. No adjustment.'}
                {unrated && !needsInvoice && 'This bill has no agreed rate yet. Enter it to work out the difference and settle the bill.'}
              </p>
            )}
            {needsInvoice && <p className="mt-2 text-sm text-zinc-700">Enter the invoice rate to work out the amount and settle the bill.</p>}
          </section>

          <section aria-label="Settlement">
            <h3 className="text-sm font-semibold text-zinc-900">Settlement</h3>
            <dl className="mt-2 divide-y divide-zinc-100 border-y border-zinc-200">
              <Row label="Status" value={<StatusText label={status.label} tone={status.tone} />} />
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
            <p className="mt-2 text-[13px] text-zinc-600">Recorded {formatISTDateTime(entry.created_at)}</p>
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
                className={button('outline', 'border-red-300 text-red-700 hover:bg-red-50')}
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
                className={button()}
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
                className={button('main')}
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
