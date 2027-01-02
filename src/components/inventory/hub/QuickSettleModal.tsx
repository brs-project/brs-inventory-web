import { NOT_AVAILABLE } from '@lib/payables'
import { useState, useMemo, useEffect } from 'react'
import { toast } from 'sonner'
import { Dialog } from '@components/ui/Dialog'
import { Field } from '@components/ui/Field'
import { button, input } from '@components/ui/styles'
import { supabase } from '@/services/supabaseClient'
import { NOT_RATED, knownBalance, toBalance, toInvoiceRateOrNull, toRateOrNull } from '@lib/agreedRate'
import { formatCurrency } from '@lib/billCalculations'
import type { BillBalance } from '@types'
import { databaseError } from '@lib/databaseError'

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
    <Dialog
      open
      title="Add rate"
      description="Enter the missing rate. Payments are recorded after it is saved."
      dirty={billRate !== initialBillRate || saudaRate !== initialSaudaRate || notes !== (item.notes || '')}
      busy={isSaving}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSaving} className={button()}>Cancel</button>
          <button type="submit" form="add-rate-form" disabled={isSaving} className={button('main')}>
            {isSaving ? 'Saving...' : 'Save rates'}
          </button>
        </>
      }
    >
      <form id="add-rate-form" onSubmit={handleSave} className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-sm">
          <div><dt className="text-slate-600">Vehicle No.</dt><dd className="font-medium text-slate-900"><span className="font-id">{item.lorry_no || '—'}</span></dd></div>
          <div><dt className="text-slate-600">Party / Supplier</dt><dd className="font-medium text-slate-900">{item.parties?.name || NOT_AVAILABLE}</dd></div>
          <div><dt className="text-slate-600">Grade</dt><dd className="font-medium text-slate-900">{item.quality_grades?.name || NOT_AVAILABLE}</dd></div>
          <div><dt className="text-slate-600">Net Quantity</dt><dd className="font-medium text-slate-900"><span className="tabular-nums">{quantityMt.toFixed(3)} MT ({quantityKg.toLocaleString('en-IN')} kg)</span></dd></div>
        </dl>

        <div className={isAdmin ? 'grid grid-cols-1 gap-4 sm:grid-cols-2' : ''}>
          <Field label="Invoice rate (₹/kg)" htmlFor="modal-bill-rate" required help="Rate printed on invoice">
            <input
              id="modal-bill-rate"
              type="number"
              step="0.01"
              min="0"
              required
              value={billRate}
              onChange={(e) => setBillRate(e.target.value === '' ? '' : Number(e.target.value))}
              className={input(false, 'text-right tabular-nums')}
            />
          </Field>
          {isAdmin && (
            <Field label="Agreed rate (₹/kg)" htmlFor="modal-sauda-rate" required={!unrated} help="Agreed procurement deal rate">
              <input
                id="modal-sauda-rate"
                type="number"
                step="0.01"
                min="0"
                required={!unrated}
                value={saudaRate}
                onChange={(e) => setSaudaRate(e.target.value === '' ? '' : Number(e.target.value))}
                className={input(false, 'text-right tabular-nums')}
              />
            </Field>
          )}
        </div>

        {isAdmin && (
          <p className="flex justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-sm tabular-nums">
            <span className="text-slate-600">Rate Difference</span>
            <span className="font-semibold text-slate-900">
              {unrated && saudaRate === '' ? NOT_RATED : bothRates ? `₹${rateDiff.toFixed(2)} / kg` : '—'}
            </span>
          </p>
        )}

        {/* What is owed, paid and left */}
        {balance && (
          <dl className="flex justify-between gap-3 text-sm tabular-nums">
            <div><dt className="text-zinc-600">Owed</dt><dd className="font-semibold text-zinc-900">{formatCurrency(balance.owed)}</dd></div>
            <div><dt className="text-zinc-600">{balance.direction === 'RECEIVE' ? 'Received' : 'Paid'}</dt><dd className="font-semibold text-zinc-900">{formatCurrency(item.amount_paid ?? 0)}</dd></div>
            <div><dt className="text-zinc-600">Left</dt><dd className="font-semibold text-zinc-900">{formatCurrency(balance.left)}</dd></div>
          </dl>
        )}

        <Field label="Notes / Audit Remarks" htmlFor="modal-notes">
          <input id="modal-notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={input()} />
        </Field>
      </form>
    </Dialog>
  )
}
