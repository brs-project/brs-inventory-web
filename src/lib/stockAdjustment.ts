/**
 * Stock adjustments: the rules, kept apart from the screen so they can be tested.
 * One formula everywhere (per grade, D4):  Closing = Opening + Inward - Dispatch + Adjustments  (all MT).
 */
export const REASON_LABEL = {
  TOP_UP: 'Top-up (material added)',
  SHRINKAGE: 'Shrinkage',
  LOSS: 'Loss',
  COUNT_CORRECTION: 'Count correction',
  REVERSAL: 'Reversal of an earlier adjustment',
} as const

export type ReasonCode = keyof typeof REASON_LABEL
/** Reasons a person picks. REVERSAL is only made by the Reverse action, which points at the entry it undoes. */
export const PICKABLE_REASONS: ReasonCode[] = ['TOP_UP', 'SHRINKAGE', 'LOSS', 'COUNT_CORRECTION']

export interface StockFigures {
  opening_mt: number
  inward_mt: number
  dispatch_mt: number
  adjustments_mt: number
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

export function closingMt(f: StockFigures): number {
  return r3(f.opening_mt + f.inward_mt - f.dispatch_mt + f.adjustments_mt)
}

export interface AdjustmentInput {
  qtyDeltaMt: number
  reason: ReasonCode | ''
  /** Grade stock right now, MT. */
  currentStockMt: number
}

/** Returns a message to show, or null when the entry can be saved. Negative amounts are allowed (D3) but never below zero stock. */
export function validateAdjustment(i: AdjustmentInput): string | null {
  if (!i.reason || !PICKABLE_REASONS.includes(i.reason)) return 'Choose a reason.'
  if (!Number.isFinite(i.qtyDeltaMt) || i.qtyDeltaMt === 0) return 'Enter a quantity other than zero.'
  if (Math.abs(i.qtyDeltaMt) > 100000) return 'That quantity is too large to be right. Check the figure.'
  if (r3(i.qtyDeltaMt) !== i.qtyDeltaMt) return 'Use at most 3 decimal places.'
  if (i.reason === 'TOP_UP' && i.qtyDeltaMt < 0) return 'A top-up adds material. Use a positive quantity.'
  if ((i.reason === 'SHRINKAGE' || i.reason === 'LOSS') && i.qtyDeltaMt > 0) return `${REASON_LABEL[i.reason]} removes material. Use a negative quantity.`
  if (r3(i.currentStockMt + i.qtyDeltaMt) < 0) return 'This would take stock below zero.'
  return null
}

/** The entry that undoes another: same grade, opposite quantity. Corrections are only ever made this way (D3). */
export function reversalOf(original: { id: string; grade_id: string; qty_delta_mt: number; inward_transaction_id: string | null; party_id: string | null; godown: string | null }) {
  return {
    grade_id: original.grade_id,
    qty_delta_mt: r3(-original.qty_delta_mt),
    reason_code: 'REVERSAL' as const,
    reverses_id: original.id,
    inward_transaction_id: original.inward_transaction_id,
    party_id: original.party_id,
    godown: original.godown,
  }
}
