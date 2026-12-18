import { describe, expect, it } from 'vitest'
import { closingMt, reversalOf, validateAdjustment } from './stockAdjustment'

describe('closing stock formula', () => {
  it('Opening + Inward - Dispatch + Adjustments, per grade, to 3 decimals', () => {
    expect(closingMt({ opening_mt: 36.42, inward_mt: 0, dispatch_mt: 0, adjustments_mt: 0 })).toBe(36.42)
    expect(closingMt({ opening_mt: 0, inward_mt: 498.75, dispatch_mt: 230.75, adjustments_mt: 0 })).toBe(268)
    expect(closingMt({ opening_mt: 10, inward_mt: 5, dispatch_mt: 3, adjustments_mt: -0.25 })).toBe(11.75)
  })
  it('shows negative closing for dispatch with no stock (Melting Scrap case), it does not hide it', () => {
    expect(closingMt({ opening_mt: 0, inward_mt: 0, dispatch_mt: 70, adjustments_mt: 0 })).toBe(-70)
  })
})

describe('validateAdjustment', () => {
  const ok = { qtyDeltaMt: 1, reason: 'TOP_UP' as const, currentStockMt: 5 }
  it('accepts a normal top-up', () => expect(validateAdjustment(ok)).toBeNull())
  it('needs a reason and a non-zero quantity', () => {
    expect(validateAdjustment({ ...ok, reason: '' })).toMatch(/reason/i)
    expect(validateAdjustment({ ...ok, qtyDeltaMt: 0 })).toMatch(/other than zero/)
    expect(validateAdjustment({ ...ok, qtyDeltaMt: NaN })).toMatch(/other than zero/)
  })
  it('allows a negative quantity with a loss reason (D3) but not below zero stock', () => {
    expect(validateAdjustment({ qtyDeltaMt: -2, reason: 'LOSS', currentStockMt: 5 })).toBeNull()
    expect(validateAdjustment({ qtyDeltaMt: -6, reason: 'LOSS', currentStockMt: 5 })).toMatch(/below zero/)
  })
  it('keeps the sign consistent with the reason', () => {
    expect(validateAdjustment({ qtyDeltaMt: -1, reason: 'TOP_UP', currentStockMt: 5 })).toMatch(/positive/)
    expect(validateAdjustment({ qtyDeltaMt: 1, reason: 'SHRINKAGE', currentStockMt: 5 })).toMatch(/negative/)
  })
  it('counts either way for a count correction', () => {
    expect(validateAdjustment({ qtyDeltaMt: 0.5, reason: 'COUNT_CORRECTION', currentStockMt: 5 })).toBeNull()
    expect(validateAdjustment({ qtyDeltaMt: -0.5, reason: 'COUNT_CORRECTION', currentStockMt: 5 })).toBeNull()
  })
  it('refuses REVERSAL from the form and more than 3 decimals', () => {
    expect(validateAdjustment({ qtyDeltaMt: 1, reason: 'REVERSAL' as never, currentStockMt: 5 })).toMatch(/reason/i)
    expect(validateAdjustment({ ...ok, qtyDeltaMt: 1.2345 })).toMatch(/3 decimal/)
  })
})

describe('reversalOf', () => {
  it('undoes an entry with the opposite quantity and points at it', () => {
    const r = reversalOf({ id: 'a1', grade_id: 'g', qty_delta_mt: -0.25, inward_transaction_id: 't', party_id: 'p', godown: null })
    expect(r).toMatchObject({ qty_delta_mt: 0.25, reason_code: 'REVERSAL', reverses_id: 'a1', grade_id: 'g' })
  })
})
