import { describe, expect, it } from 'vitest'
import { availableMt, overDispatchMessage, wouldOverDispatch } from './dispatchGuard'

describe('over-dispatch convenience check', () => {
  it('available MT comes from kg, never negative', () => {
    expect(availableMt(36420)).toBe(36.42)
    expect(availableMt(-5)).toBe(0)
    expect(availableMt(NaN)).toBe(0)
  })
  it('exactly the stock is allowed, one kg more is not', () => {
    expect(wouldOverDispatch(36420, 36.42)).toBe(false)
    expect(wouldOverDispatch(36420, 36.421)).toBe(true)
  })
  it('messages mention no money and strip the database code', () => {
    expect(overDispatchMessage(3.2)).toBe('Only 3.2 MT of this grade is in stock.')
    expect(overDispatchMessage(null, 'OVER_DISPATCH: Only 1 MT of this grade is in stock.')).toBe('Only 1 MT of this grade is in stock.')
    expect(overDispatchMessage(3.2)).not.toMatch(/₹|rate|amount/i)
  })
})
