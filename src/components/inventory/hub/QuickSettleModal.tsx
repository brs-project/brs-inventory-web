import { useState, useMemo, useEffect } from 'react'
import { toast } from 'sonner'
import { X, CheckCircle2, IndianRupee, Truck, Building2, Layers } from 'lucide-react'
import { supabase } from '@/services/supabaseClient'
import { NOT_RATED, knownBalance, toBalance, toInvoiceRateOrNull, toRateOrNull } from '@lib/agreedRate'
import { formatCurrency } from '@lib/billCalculations'
import type { BillBalance } from '@types'
import { databaseError } from '@lib/databaseError'
import { RecordPaymentModal } from '@components/billing/RecordPaymentModal'

export interface BillSettlementItem {
  id: string
  bill_date: string
  lorry_no: string | null
  party_id: string
  quality_grade_id: string | null
  quantity_mt: number
  quantity_kg?: number | null
  /** Sauda rate ₹/kg. Null: none yet, or hidden from this role. */
  actual_rate: number | null
  bill_rate: number | null // Invoice rate ₹/kg. Null: not entered yet
  rate_diff?: number | null
  rtgs_amount?: number | null
  amount_paid?: number | null
  /** From the database, for roles that may not see the agreed rate. */
  balance?: BillBalance
  payment_status?: string | null
  payment_mode?: string | null
  bank_utr?: string | null
  notes?: string | null
  created_at?: string | null
  settled_at?: string | null
  dispatch_records?: { outward_bill_no: string } | null
  parties?: {
    name?: string | null
    code?: string | null
  } | null
  quality_grades?: {
    name?: string | null
    hsn_code?: string | null
  } | null
}

export interface QuickSettleModalProps {
  open: boolean
  onClose: () => void
  item: BillSettlementItem
  onSuccess: () => void
  /** Agreed rate and variance math are strictly Admin-only. */
  isAdmin?: boolean
}

export function QuickSettleModal({
  open,
  onClose,
  item,
  onSuccess,
  isAdmin = false,
}: QuickSettleModalProps) {
  const quantityMt = Number(item.quantity_mt || 0)
  const quantityKg = Number(item.quantity_kg || Math.round(quantityMt * 1000))

  const initialBillRate = toInvoiceRateOrNull(item.bill_rate) ?? ''
  /** Admin only: the bill has no agreed rate, so the field may stay blank while the bill stays pending. */
  const unrated = isAdmin && toRateOrNull(item.actual_rate) === null
  const initialSaudaRate = item.actual_rate !== null && item.actual_rate > 0 ? item.actual_rate : ''

  const [billRate, setBillRate] = useState<number | ''>(initialBillRate)
  const [saudaRate, setSaudaRate] = useState<number | ''>(initialSaudaRate)
  const [notes, setNotes] = useState<string>(item.notes || '')
  const [isSaving, setIsSaving] = useState(false)
  const [isPayOpen, setIsPayOpen] = useState(false)

  // Sync state when item changes
  useEffect(() => {
    setBillRate(toInvoiceRateOrNull(item.bill_rate) ?? '')
    setSaudaRate(item.actual_rate !== null && item.actual_rate > 0 ? item.actual_rate : '')
    setNotes(item.notes || '')
  }, [item])

  // Live Math calculations
  const billRateNum = typeof billRate === 'number' ? billRate : 0
  const saudaRateNum = typeof saudaRate === 'number' ? saudaRate : 0

  const rateDiff = useMemo(() => {
    if (billRateNum <= 0 && saudaRateNum <= 0) return 0
    return Math.round((saudaRateNum - billRateNum) * 100) / 100
  }, [saudaRateNum, billRateNum])

  /** With the rates as typed, so an Admin sees what a correction does. Nothing is owed while either rate is empty or 0. */
  const bothRates = billRateNum > 0 && saudaRateNum > 0
  const balance = isAdmin
    ? (bothRates ? toBalance(Math.round(rateDiff * quantityKg * 100) / 100, item.amount_paid) : null)
    : knownBalance(item.balance)
  /** Payments go by the saved rates, not by what is typed here. */
  const mayPay = toInvoiceRateOrNull(item.bill_rate) !== null && (isAdmin ? Number(item.actual_rate) > 0 : !item.balance || !!item.balance.left)

  // Handle Save
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()

    if (billRate === '' || billRateNum <= 0) {
      toast.error('Invoice rate (₹/kg) is required')
      return
    }

    const leaveUnrated = unrated && saudaRate === ''
    if (isAdmin && !leaveUnrated && (saudaRate === '' || saudaRateNum <= 0)) {
      toast.error('Agreed rate (₹/kg) is required')
      return
    }

    setIsSaving(true)
    try {
      const { error } = await supabase
        .from('bill_settlements')
        .update({
          bill_rate: billRateNum,
          // Only Admin states an agreed rate. For everyone else the database keeps the linked contract rate.
          // A bill left unrated sends none, so it is never stored as 0.
          ...(isAdmin && !leaveUnrated ? { actual_rate: saudaRateNum } : {}),
          // The database works out rate_diff and rtgs_amount. Payments are recorded separately.
          notes: notes.trim() || null,
        })
        .eq('id', item.id)

      if (error) {
        console.error('Error updating bill settlement:', error)
        throw databaseError(error)
      }

      toast.success('Rates saved.')
      onSuccess()
      onClose()
    } catch (err: any) {
      console.error('Failed to update settlement:', err)
      toast.error(err.message || 'Failed to update rate settlement')
    } finally {
      setIsSaving(false)
    }
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-zinc-200 max-w-lg w-full max-h-[92vh] overflow-y-auto flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 border-b border-zinc-200 bg-zinc-50">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700">
              <IndianRupee className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-900">
                Commercial Bill & Under-Billing Settlement
              </h3>
              <p className="text-[11px] text-zinc-500">
                Invoice rate, notes and payments
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Read-only Consignment Info Strip */}
        <div className="p-4 bg-zinc-50/70 border-b border-zinc-200 text-xs grid grid-cols-2 gap-3">
          <div className="space-y-0.5">
            <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider flex items-center gap-1">
              <Truck className="w-3 h-3 text-zinc-400" />
              <span>Vehicle No.</span>
            </span>
            <span className="font-mono font-bold text-zinc-900">
              {item.lorry_no || '—'}
            </span>
          </div>

          <div className="space-y-0.5">
            <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider flex items-center gap-1">
              <Building2 className="w-3 h-3 text-zinc-400" />
              <span>Party / Supplier</span>
            </span>
            <span className="font-semibold text-zinc-800 truncate block">
              {item.parties?.name || 'Supplier'}
            </span>
          </div>

          <div className="space-y-0.5">
            <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider flex items-center gap-1">
              <Layers className="w-3 h-3 text-zinc-400" />
              <span>Grade</span>
            </span>
            <span className="font-semibold text-blue-700 truncate block">
              {item.quality_grades?.name || 'Melting Scrap'}
            </span>
          </div>

          <div className="space-y-0.5">
            <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">
              Net Quantity
            </span>
            <span className="font-mono font-bold text-emerald-700">
              {quantityMt.toFixed(3)} MT ({quantityKg.toLocaleString('en-IN')} kg)
            </span>
          </div>
        </div>

        {/* Editable Form */}
        <form onSubmit={handleSave} className="p-5 space-y-4 text-xs">
          {/* Rates Inputs (Invoice rate; Agreed rate is strictly Admin-only) */}
          <div className={isAdmin ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-1 gap-3'}>
            <div className="space-y-1">
              <label htmlFor="modal-bill-rate" className="font-bold text-zinc-700 block">
                Invoice rate (₹/kg) <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  id="modal-bill-rate"
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  placeholder="e.g. 34.90"
                  value={billRate}
                  onChange={(e) =>
                    setBillRate(e.target.value === '' ? '' : Number(e.target.value))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 font-mono font-bold text-zinc-900 text-sm tabular-nums shadow-2xs focus:ring-2 focus:ring-primary/30 focus:border-primary"
                />
              </div>
              <span className="text-[10px] text-zinc-400">Rate printed on invoice</span>
            </div>

            {isAdmin && (
              <div className="space-y-1">
                <label htmlFor="modal-sauda-rate" className="font-bold text-zinc-700 block">
                  Agreed rate (₹/kg) {!unrated && <span className="text-rose-500">*</span>}
                </label>
                <div className="relative">
                  <input
                    id="modal-sauda-rate"
                    type="number"
                    step="0.01"
                    min="0"
                    required={!unrated}
                    placeholder="e.g. 35.00"
                    value={saudaRate}
                    onChange={(e) =>
                      setSaudaRate(e.target.value === '' ? '' : Number(e.target.value))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 font-mono font-bold text-zinc-900 text-sm tabular-nums shadow-2xs focus:ring-2 focus:ring-primary/30 focus:border-primary"
                  />
                </div>
                <span className="text-[10px] text-zinc-400">Agreed procurement deal rate</span>
              </div>
            )}
          </div>

          {/* Live Calculated Variance Banner (Admin-only) */}
          {isAdmin && (
            <div className="p-3.5 rounded-xl bg-primary-50/70 border border-primary-200 tabular-nums">
                <span className="text-[10px] uppercase font-bold text-primary-900 tracking-wider block">
                  Rate Difference
                </span>
                <span className="font-mono text-xs font-bold text-primary-700">
                  {unrated && saudaRate === '' ? NOT_RATED : bothRates ? `₹${rateDiff.toFixed(2)} / kg` : '—'}
                </span>
            </div>
          )}

          {/* What is owed, paid and left */}
          {balance && (
            <dl className="flex justify-between gap-3 text-sm tabular-nums">
              <div><dt className="text-zinc-600">Owed</dt><dd className="font-semibold text-zinc-900">{formatCurrency(balance.owed)}</dd></div>
              <div><dt className="text-zinc-600">{balance.direction === 'RECEIVE' ? 'Received' : 'Paid'}</dt><dd className="font-semibold text-zinc-900">{formatCurrency(item.amount_paid ?? 0)}</dd></div>
              <div><dt className="text-zinc-600">Left</dt><dd className="font-semibold text-zinc-900">{formatCurrency(balance.left)}</dd></div>
            </dl>
          )}

          {/* Notes */}
          <div className="space-y-1">
            <label htmlFor="modal-notes" className="font-bold text-zinc-700 block">
              Notes / Audit Remarks
            </label>
            <input
              id="modal-notes"
              type="text"
              placeholder="e.g. Cleared against Oct settlement batch"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-300 text-zinc-900 shadow-2xs focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          {/* Modal Actions */}
          <div className="pt-3 border-t border-zinc-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 rounded-xl border border-zinc-300 text-zinc-700 font-semibold hover:bg-zinc-50 transition cursor-pointer"
            >
              Cancel
            </button>
            {item.payment_status !== 'paid' && (
              <button
                type="button"
                onClick={() => setIsPayOpen(true)}
                disabled={isSaving || !mayPay}
                title={mayPay ? undefined : isAdmin || toInvoiceRateOrNull(item.bill_rate) === null ? 'Save the rates first' : 'There is no amount to pay on this bill'}
                className="px-4 py-2 rounded-xl border border-zinc-300 text-zinc-700 font-semibold hover:bg-zinc-50 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                Record payment
              </button>
            )}
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition shadow-xs cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSaving ? 'Saving...' : 'Save rates'}</span>
            </button>
          </div>
        </form>
      </div>
      <RecordPaymentModal
        open={isPayOpen}
        onClose={() => setIsPayOpen(false)}
        bill={{ id: item.id, label: item.lorry_no || 'Bill', supplier: item.parties?.name || 'Supplier' }}
        onSaved={() => { toast.success('Payment recorded.'); onSuccess(); onClose() }}
      />
    </div>
  )
}

