import { useState, useEffect } from 'react'
import { X, Loader2, AlertCircle } from 'lucide-react'
import { formatCurrency } from '@lib/billCalculations'
import { NOT_RATED, payBlock, sumLeft } from '@lib/agreedRate'
import type { BillEntry } from '@types'

export interface MarkAsPaidModalProps {
  open: boolean
  onClose: () => void
  entry?: BillEntry | null
  bulkEntries?: BillEntry[]
  onConfirm: (data: {
    rtgsReference: string
    /** Always the full amount, dated today: nothing else is stored yet. */
    paymentStatus: 'paid'
    paymentDate: string
    entryIds: string[]
  }) => Promise<void>
}

/** Records the full amount as paid. Part payments need one stored row per payment, which does not exist yet. */
export function MarkAsPaidModal({
  open,
  onClose,
  entry,
  bulkEntries = [],
  onConfirm,
}: MarkAsPaidModalProps) {
  const isBulk = bulkEntries.length > 0
  const targets = isBulk ? bulkEntries : entry ? [entry] : []
  /** There is no amount to pay until every bill here has both rates. */
  const blocked = targets.map(payBlock).find((m) => m !== null) ?? null
  const { toPay, toReceive } = sumLeft(targets)
  /** Both when there is money each way; otherwise only the one that applies. */
  const amounts = blocked
    ? [['To pay', NOT_RATED]]
    : [...(toPay > 0 || toReceive === 0 ? [['To pay', formatCurrency(toPay)]] : []), ...(toReceive > 0 ? [['To receive', formatCurrency(toReceive)]] : [])]

  const [rtgsReference, setRtgsReference] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Reset form when modal opens
  useEffect(() => {
    if (open) {
      setRtgsReference('')
      setError(null)
      setIsSubmitting(false)
    }
  }, [open])

  // ESC to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open || targets.length === 0) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (blocked) {
      setError(blocked)
      return
    }

    if (!rtgsReference.trim()) {
      setError('RTGS Reference / UTR Number is required')
      return
    }

    try {
      setIsSubmitting(true)
      await onConfirm({
        rtgsReference: rtgsReference.trim(),
        paymentStatus: 'paid',
        paymentDate: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
        entryIds: targets.map((t) => t.id),
      })
      onClose()
    } catch {
      setError('Failed to record payment. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const firstTarget = targets[0]

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/20 transition-opacity duration-150 animate-in fade-in"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Dialog */}
      <div className="relative w-full max-w-[480px] bg-white rounded-md border border-gray-200 shadow-lg overflow-hidden z-50 animate-in zoom-in-95 duration-150">
        {/* HEADER */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              {isBulk ? `Mark ${targets.length} bills settled` : 'Mark settled'}
            </h2>
            <div className="text-xs text-gray-500 mt-0.5">
              {isBulk ? (
                `${targets.length} bills selected`
              ) : (
                <span>
                  <span className="font-mono font-semibold text-gray-800">
                    {firstTarget.party_code}
                  </span>{' '}
                  · {firstTarget.parties?.party_name || 'Supplier'}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* OUTSTANDING AMOUNT HERO STRIP */}
        <div className="px-5 py-3 border-b border-gray-100 space-y-1">
          {amounts.map(([label, amount]) => (
            <div key={label} className="flex items-center justify-between">
              <span className="text-sm text-gray-600">{label}</span>
              <span className="text-base font-semibold tabular-nums text-gray-900">{amount}</span>
            </div>
          ))}
        </div>

        {/* FORM */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-sm">
          {/* RTGS Reference */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              UTR / reference <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. RTGS20260916001"
              value={rtgsReference}
              onChange={(e) => setRtgsReference(e.target.value)}
              className="w-full h-9 px-3 rounded-md border border-gray-200 bg-white text-sm font-id text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus-visible:ring-indigo-600/30 focus:border-indigo-600 transition-all"
              autoFocus
            />
          </div>

          {/* Error Banner */}
          {(error || blocked) && (
            <div className="p-2.5 rounded-md border border-red-200 text-red-700 text-sm flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{error || blocked}</span>
            </div>
          )}

          {/* FOOTER ACTIONS */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="h-8 px-3 rounded-md border border-gray-200 text-xs font-medium text-gray-600 hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || blocked !== null}
              className="h-8 px-4 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Mark settled</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
