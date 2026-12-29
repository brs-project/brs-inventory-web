import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { X } from 'lucide-react'
import { addStockAdjustment, fetchStockPosition } from '../../services/stockAdjustmentService'
import { PICKABLE_REASONS, REASON_LABEL, validateAdjustment, type ReasonCode } from '../../lib/stockAdjustment'

interface Props {
  open: boolean
  onClose: () => void
  /** The inward row the entry belongs to. */
  inwardId: string
  gradeId: string
  gradeName: string
  partyId?: string | null
}

const inp = 'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm focus:border-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30'

/** Admin only. Adds one adjustment to a grade's stock; the entry can later be undone only by a reversing entry. */
export function StockAdjustDialog({ open, onClose, inwardId, gradeId, gradeName, partyId }: Props) {
  const qc = useQueryClient()
  const [qty, setQty] = useState('')
  const [reason, setReason] = useState<ReasonCode | ''>('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const position = useQuery({ queryKey: ['stock-position'], queryFn: fetchStockPosition, enabled: open })
  const row = position.data?.find((p) => p.grade_id === gradeId)
  const current = row?.stored_mt ?? row?.closing_mt ?? 0
  const delta = Number(qty)
  const problem = useMemo(
    () => (qty === '' ? null : validateAdjustment({ qtyDeltaMt: delta, reason, currentStockMt: current })),
    [qty, delta, reason, current]
  )
  if (!open) return null

  const save = async () => {
    const msg = validateAdjustment({ qtyDeltaMt: delta, reason, currentStockMt: current })
    if (msg || !reason || saving) return
    setSaving(true)
    try {
      await addStockAdjustment({ grade_id: gradeId, qty_delta_mt: delta, reason_code: reason, inward_transaction_id: inwardId, party_id: partyId, notes })
      toast.success('Stock adjusted')
      await qc.invalidateQueries({ queryKey: ['stock-position'] })
      await qc.invalidateQueries({ queryKey: ['quality-grades'] })
      await qc.invalidateQueries({ queryKey: ['dashboard-metrics-live'] })
      setQty(''); setReason(''); setNotes('')
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not adjust stock')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Adjust stock">
      <div className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Adjust stock: {gradeName}</h2>
            <p className="text-sm text-slate-500">
              {position.isLoading ? 'Loading stock…' : `Stock now ${current.toLocaleString('en-IN', { maximumFractionDigits: 3 })} MT`}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <label className="block text-sm font-medium text-slate-700">Reason
          <select className={inp} value={reason} onChange={(e) => setReason(e.target.value as ReasonCode | '')}>
            <option value="">Choose a reason</option>
            {PICKABLE_REASONS.map((r) => <option key={r} value={r}>{REASON_LABEL[r]}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-700">Quantity (MT, use − to remove material)
          <input className={inp} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="e.g. 0.250 or -0.250" />
        </label>
        <label className="block text-sm font-medium text-slate-700">Note (Admin only)
          <textarea className={`${inp} h-20 py-2`} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {problem && <p className="text-sm text-red-600">{problem}</p>}
        <p className="text-xs text-slate-500">An entry cannot be edited or deleted. A mistake is undone with a reversing entry.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 rounded-md border border-slate-300 px-4 text-sm">Cancel</button>
          <button type="button" onClick={save} disabled={saving || qty === '' || Boolean(problem) || !reason} className="h-10 rounded-md bg-indigo-600 px-4 text-sm font-medium text-white disabled:opacity-50">
            {saving ? 'Saving…' : 'Save adjustment'}
          </button>
        </div>
      </div>
    </div>
  )
}
