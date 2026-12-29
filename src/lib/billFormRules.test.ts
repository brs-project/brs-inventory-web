import { describe, expect, it } from 'vitest'
import { agreedRateField, agreedRateProblem } from './billFormRules'

describe('agreed rate on the billing form', () => {
  it('an empty hidden field passes validation (managers and accountants never fill it)', () => {
    expect(agreedRateField.safeParse('').success).toBe(true)
    expect(agreedRateField.safeParse(undefined).success).toBe(true)
    expect(agreedRateField.safeParse(NaN).success).toBe(true)
  })
  it('a typed value is still range-checked', () => {
    expect(agreedRateField.safeParse(42).success).toBe(true)
    expect(agreedRateField.safeParse(-1).success).toBe(false)
    expect(agreedRateField.safeParse(1001).success).toBe(false)
  })
  it('Admin must enter it, others must not be asked', () => {
    expect(agreedRateProblem(true, undefined)).toBe('Enter the agreed rate')
    expect(agreedRateProblem(true, 0)).toBe('Enter an agreed rate above 0')
    expect(agreedRateProblem(true, 40)).toBeNull()
    expect(agreedRateProblem(false, undefined)).toBeNull()
  })
})
