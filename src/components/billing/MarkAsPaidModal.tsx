import { useState, useEffect } from 'react'
import { X, Loader2, AlertCircle } from 'lucide-react'
import { formatCurrency } from '@lib/billCalculations'
import { NOT_RATED, SETTLE_NEEDS_RATE, isUnrated } from '@lib/agreedRate'
import { cn } from '@lib/utils'
import type { BillEntry } from '@types'

export interface MarkAsPaidModalProps {
  open: boolean
  onClose: () => void
  entry?: BillEntry | null
  bulkEntries?: BillEntry[]
  onConfirm: (data: {
    rtgsReference: string
    paymentStatus: 'paid' | 'partial'
    amountPaid?: number
    paymentDate: string
    remarks?: string
    entryIds: string[]
  }) => Promise<void>
}

export function MarkAsPaidModal({
  open,
  onClose,
  entry,
  bulkEntries = [],
  onConfirm,
}: MarkAsPaidModalProps) {
  const isBulk = bulkEntries.length > 0
  const targets = isBulk ? bulkEntries : entry ? [entry] : []
  /** There is no amount to pay until every bill here has an agreed rate. */
  const blocked = targets.some(isUnrated)
  const totalAmount = targets.reduce((sum, t) => sum + (t.rtgs_amount || 0), 0)

  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'partial'>('paid')
  const [rtgsReference, setRtgsReference] = useState('')
  const [amountPaid, setAmountPaid] = useState<string>('')
  const [paymentDate, setPaymentDate] = useState(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }))
  const [remarks, setRemarks] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Reset form when modal opens
  useEffect(() => {
    if (open) {
      setPaymentStatus('paid')
      setRtgsReference('')
      setAmountPaid('')
      setPaymentDate(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }))
      setRemarks('')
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
      setError(SETTLE_NEEDS_RATE)
      return
    }

    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    if (paymentDate > today || new Date(paymentDate) > new Date(today)) {
      setError('Future dates are not allowed. Please select today or a past date.')
      return
    }

    if (!rtgsReference.trim()) {
      setError('RTGS Reference / UTR Number is required')
      return
    }

    if (paymentStatus === 'partial') {
      const parsed = parseFloat(amountPaid)
      if (isNaN(parsed) || parsed <= 0) {
        setError('Please enter a valid partial payment amount')
        return
      }
      if (parsed > totalAmount) {
        setError(`Partial payment cannot exceed ${formatCurrency(totalAmount)}`)
        return
      }
    }

    try {
      setIsSubmitting(true)
      await onConfirm({
        rtgsReference: rtgsReference.trim(),
        paymentStatus,
        amountPaid:
          paymentStatus === 'partial' && amountPaid
            ? parseFloat(amountPaid)
            : undefined,
        paymentDate,
        remarks: remarks.trim() || undefined,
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
        <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between">
          <span className="text-sm text-gray-600">To pay</span>
          <span className="text-base font-semibold tabular-nums text-gray-900">
            {blocked ? NOT_RATED : formatCurrency(totalAmount)}
          </span>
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

          {/* Payment Date */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Paid on <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              max={new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}
              value={paymentDate}
              onChange={(e) => {
                const val = e.target.value
                const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
                if (val > today) {
                  setError('Future dates are not allowed. Please select today or a past date.')
                  return
                }
                setPaymentDate(val)
              }}
              className="w-full h-9 px-3 rounded-md border border-gray-200 bg-white text-xs font-medium text-gray-900 focus:outline-none focus:ring-2 focus-visible:ring-indigo-600/30 focus:border-indigo-600 transition-all"
            />
          </div>

          {/* Payment Status Segmented / Radio */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1.5">
              Status
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPaymentStatus('paid')}
                className={cn(
                  'h-8 px-3 rounded-md border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors',
                  paymentStatus === 'paid'
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-600'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                )}
              >
                <span>Fully settled</span>
              </button>

              <button
                type="button"
                onClick={() => setPaymentStatus('partial')}
                className={cn(
                  'h-8 px-3 rounded-md border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors',
                  paymentStatus === 'partial'
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-600'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                )}
              >
                <span>Part paid</span>
              </button>
            </div>
          </div>

          {/* Amount Paid (if partial) */}
          {paymentStatus === 'partial' && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Amount paid now (₹) <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 font-mono">
                  ₹
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  max={totalAmount}
                  placeholder="e.g. 2500"
                  value={amountPaid}
                  onChange={(e) => setAmountPaid(e.target.value)}
                  className="w-full h-9 pl-7 pr-3 rounded-md border border-gray-200 bg-white text-sm font-id text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus-visible:ring-indigo-600/30 focus:border-indigo-600 transition-all"
                />
              </div>
            </div>
          )}

          {/* Remarks */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Remarks
            </label>
            <input
              type="text"
              placeholder="e.g. HDFC Net Banking"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              className="w-full h-9 px-3 rounded-md border border-gray-200 bg-white text-xs text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus-visible:ring-indigo-600/30 focus:border-indigo-600 transition-all"
            />
          </div>

          {/* Error Banner */}
          {(error || blocked) && (
            <div className="p-2.5 rounded-md border border-red-200 text-red-700 text-sm flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{error || SETTLE_NEEDS_RATE}</span>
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
              disabled={isSubmitting || blocked}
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
