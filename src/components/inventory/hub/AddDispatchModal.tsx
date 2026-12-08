import { useState, useMemo } from 'react'
import { toast } from 'sonner'
import { X, Send, Calendar, Truck, Building2, Layers, Compass, FileText, Scale } from 'lucide-react'
import { SearchableSelect } from '@components/inventory/SearchableSelect'
import { useParties, useQualities, useTransporters } from '@hooks/useMasterData'
import { createDispatchRecord } from '@/services/dispatchService'
import { getISTTodayDateString } from '@lib/dateUtils'

export interface AddDispatchModalProps {
  open: boolean
  onClose: () => void
  onSuccess: () => void
  nextBillNo?: string
}

export function AddDispatchModal({
  open,
  onClose,
  onSuccess,
  nextBillNo = 'DB-2401',
}: AddDispatchModalProps) {
  const todayIST = getISTTodayDateString()
  const { parties } = useParties()
  const { qualities } = useQualities()
  const { transporters } = useTransporters()

  const [dispatchDate, setDispatchDate] = useState(todayIST)
  const [outwardBillNo, setOutwardBillNo] = useState(nextBillNo)
  const [partyId, setPartyId] = useState('')
  const [qualityGradeId, setQualityGradeId] = useState('')
  const [lorryNo, setLorryNo] = useState('')
  const [billWtMt, setBillWtMt] = useState<number | ''>('')
  const [transporterId, setTransporterId] = useState('')
  const [purchaseBillNo, setPurchaseBillNo] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Options
  const partyOptions = useMemo(() => {
    return parties
      .filter((p) => p.is_active && p.id)
      .map((p) => ({
        value: p.id,
        label: p.name || p.party_name,
        sublabel: p.code || p.party_code,
        badge: p.city || 'Customer',
      }))
  }, [parties])

  const qualityOptions = useMemo(() => {
    return qualities
      .filter((q) => q.is_active && q.id)
      .map((q) => ({
        value: q.id,
        label: q.name || q.quality_name,
        sublabel: q.hsn_code ? `HSN: ${q.hsn_code}` : undefined,
        badge: q.category || 'Grade',
      }))
  }, [qualities])

  const transporterOptions = useMemo(() => {
    return transporters
      .filter((t) => t.is_active && t.id)
      .map((t) => ({
        value: t.id,
        label: t.name,
        sublabel: t.phone || undefined,
        badge: t.city || 'Haulier',
      }))
  }, [transporters])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!dispatchDate || dispatchDate > todayIST) {
      toast.error('Valid dispatch date is required (cannot be future date)')
      return
    }

    if (!outwardBillNo.trim()) {
      toast.error('Outward Bill Number is required')
      return
    }

    if (!partyId) {
      toast.error('Destination Customer is required')
      return
    }

    if (!qualityGradeId) {
      toast.error('Commodity Scrap Grade is required')
      return
    }

    if (!lorryNo.trim() || lorryNo.trim().length < 4) {
      toast.error('Valid Lorry no. is required')
      return
    }

    const wt = typeof billWtMt === 'number' ? billWtMt : 0
    if (wt <= 0) {
      toast.error('Dispatched Weight (MT) must be greater than 0')
      return
    }

    setIsSubmitting(true)
    try {
      await createDispatchRecord({
        dispatch_date: dispatchDate,
        outward_bill_no: outwardBillNo.trim().toUpperCase(),
        party_id: partyId,
        quality_grade_id: qualityGradeId,
        lorry_no: lorryNo.trim().toUpperCase(),
        bill_wt_mt: wt,
        transporter_id: transporterId || null,
        purchase_bill_no: purchaseBillNo.trim() || undefined,
        status: 'dispatched',
      })

      toast.success(`Dispatch Entry ${outwardBillNo} recorded successfully!`)
      onSuccess()
      onClose()
    } catch (err: any) {
      console.error('Failed to create dispatch record:', err)
      toast.error(err.message || 'Failed to record dispatch entry')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-zinc-200 max-w-lg w-full max-h-[92vh] overflow-y-auto flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-zinc-200 bg-zinc-50">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-blue-100 text-blue-700">
              <Send className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-900">
                New Outward Dispatch Entry
              </h3>
              <p className="text-[11px] text-zinc-500">
                Record outward gate clearance and vehicle dispatch to mill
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

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            {/* Date */}
            <div className="space-y-1">
              <label htmlFor="modal-dispatch-date" className="font-bold text-zinc-700 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-zinc-400" />
                <span>Dispatch Date</span>
                <span className="text-rose-500">*</span>
              </label>
              <input
                id="modal-dispatch-date"
                type="date"
                max={todayIST}
                value={dispatchDate}
                onChange={(e) => setDispatchDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 font-medium text-zinc-900 shadow-2xs focus:ring-2 focus:ring-blue-500/30"
                required
              />
            </div>

            {/* Outward Bill No */}
            <div className="space-y-1">
              <label htmlFor="modal-outward-bill" className="font-bold text-zinc-700 flex items-center gap-1">
                <FileText className="w-3.5 h-3.5 text-zinc-400" />
                <span>Outward Bill / DO No.</span>
                <span className="text-rose-500">*</span>
              </label>
              <input
                id="modal-outward-bill"
                type="text"
                placeholder="e.g. DB-2026-104"
                value={outwardBillNo}
                onChange={(e) => setOutwardBillNo(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 font-mono font-bold text-zinc-900 shadow-2xs focus:ring-2 focus:ring-blue-500/30"
                required
              />
            </div>
          </div>

          {/* Destination Customer */}
          <div className="space-y-1">
            <label htmlFor="modal-dispatch-party" className="font-bold text-zinc-700 flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5 text-zinc-400" />
              <span>Buying Mill / Destination Customer</span>
              <span className="text-rose-500">*</span>
            </label>
            <SearchableSelect
              id="modal-dispatch-party"
              options={partyOptions}
              value={partyId}
              onChange={setPartyId}
              placeholder="Search customer by name or code..."
              searchPlaceholder="Type customer name..."
            />
          </div>

          {/* Commodity Scrap Grade */}
          <div className="space-y-1">
            <label htmlFor="modal-dispatch-grade" className="font-bold text-zinc-700 flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-zinc-400" />
              <span>Scrap Grade / Commodity</span>
              <span className="text-rose-500">*</span>
            </label>
            <SearchableSelect
              id="modal-dispatch-grade"
              options={qualityOptions}
              value={qualityGradeId}
              onChange={setQualityGradeId}
              placeholder="Select scrap grade..."
              searchPlaceholder="Type grade name..."
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            {/* Lorry no. */}
            <div className="space-y-1">
              <label htmlFor="modal-dispatch-lorry" className="font-bold text-zinc-700 flex items-center gap-1">
                <Truck className="w-3.5 h-3.5 text-zinc-400" />
                <span>Lorry no.</span>
                <span className="text-rose-500">*</span>
              </label>
              <input
                id="modal-dispatch-lorry"
                type="text"
                placeholder="e.g. MH 15 AG 5911"
                value={lorryNo}
                onChange={(e) => setLorryNo(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 font-mono font-bold text-zinc-900 uppercase shadow-2xs focus:ring-2 focus:ring-blue-500/30"
                required
              />
            </div>

            {/* Dispatched Weight */}
            <div className="space-y-1">
              <label htmlFor="modal-dispatch-wt" className="font-bold text-zinc-700 flex items-center gap-1">
                <Scale className="w-3.5 h-3.5 text-zinc-400" />
                <span>Dispatched Weight (MT)</span>
                <span className="text-rose-500">*</span>
              </label>
              <input
                id="modal-dispatch-wt"
                type="number"
                step="0.001"
                min="0.001"
                placeholder="00.000"
                value={billWtMt}
                onChange={(e) =>
                  setBillWtMt(e.target.value === '' ? '' : Number(e.target.value))
                }
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 font-mono font-bold text-zinc-900 shadow-2xs focus:ring-2 focus:ring-blue-500/30"
                required
              />
            </div>
          </div>

          {/* Transporter */}
          <div className="space-y-1">
            <label htmlFor="modal-dispatch-transporter" className="font-bold text-zinc-700 flex items-center gap-1">
              <Compass className="w-3.5 h-3.5 text-zinc-400" />
              <span>Transporter / Haulier (Optional)</span>
            </label>
            <SearchableSelect
              id="modal-dispatch-transporter"
              options={transporterOptions}
              value={transporterId}
              onChange={setTransporterId}
              placeholder="Select transporter or leave empty for self..."
              searchPlaceholder="Type transporter name..."
            />
          </div>

          {/* Purchase Bill / Ref */}
          <div className="space-y-1">
            <label htmlFor="modal-dispatch-ref" className="font-bold text-zinc-700 flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-zinc-400" />
              <span>Purchase Order / Inward Bilty Ref (Optional)</span>
            </label>
            <input
              id="modal-dispatch-ref"
              type="text"
              placeholder="e.g. PO-8821 or Inward Slip #1051"
              value={purchaseBillNo}
              onChange={(e) => setPurchaseBillNo(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-300 text-zinc-900 shadow-2xs focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          {/* Actions */}
          <div className="pt-3 border-t border-zinc-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl border border-zinc-300 text-zinc-700 font-semibold hover:bg-zinc-50 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold transition shadow-xs cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{isSubmitting ? 'Recording...' : 'Save Dispatch'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

