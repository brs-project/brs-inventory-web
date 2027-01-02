import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Dialog } from '@components/ui/Dialog'
import { Field } from '@components/ui/Field'
import { button, input } from '@components/ui/styles'
import { addStockAdjustment, fetchStockPosition } from '../../services/stockAdjustmentService'
import { NOT_AVAILABLE } from '@lib/payables'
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
    <Dialog
      open
      title={`Adjust stock: ${gradeName}`}
      description={position.isLoading ? 'Loading stock…' : `Stock now ${row ? `${current.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} MT` : NOT_AVAILABLE.toLowerCase()}`}
      dirty={qty !== '' || reason !== '' || notes !== ''}
      busy={saving}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={saving} className={button()}>Cancel</button>
          <button type="button" onClick={save} disabled={saving || qty === '' || Boolean(problem) || !reason} className={button('main')}>
            {saving ? 'Saving…' : 'Save adjustment'}
          </button>
        </>
      }
    >
      <Field label="Reason" htmlFor="adjust-reason">
        <select id="adjust-reason" className={input()} value={reason} onChange={(e) => setReason(e.target.value as ReasonCode | '')}>
          <option value="">Choose a reason</option>
          {PICKABLE_REASONS.map((r) => <option key={r} value={r}>{REASON_LABEL[r]}</option>)}
        </select>
      </Field>
      <Field label="Quantity (MT, use − to remove material)" htmlFor="adjust-qty" error={problem ?? undefined}>
        <input id="adjust-qty" className={input(Boolean(problem), 'text-right tabular-nums')} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="e.g. 0.250 or -0.250" />
      </Field>
      <Field label="Note (Admin only)" htmlFor="adjust-note">
        <textarea id="adjust-note" className={input(false, 'h-20 py-2')} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <p className="text-xs text-slate-600">An entry cannot be edited or deleted. A mistake is undone with a reversing entry.</p>
    </Dialog>
  )
}
