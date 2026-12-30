/** How money, rates and weights are written, and the sums done in the app. Rupees: 2 decimals. MT: 3 decimals. */
import { describe, expect, it } from 'vitest'
import { shortRupees } from './directorOverview'
import { freightFigures, plain2, round2, rupees, tonnes } from './payables'
import { signedMt } from './stockReconciliation'
import { formatStockMt, stockTotal } from './stockSummary'

describe('Indian number formats', () => {
  it.each([[0, '₹0.00'], [999.5, '₹999.50'], [1000, '₹1,000.00'], [125000, '₹1,25,000.00'], [12345678.9, '₹1,23,45,678.90'], [-8000, '−₹8,000.00']])('%s rupees is %s', (n, text) => {
    expect(rupees(n)).toBe(text)
  })
  it.each([[0, '0.000'], [1, '1.000'], [1234.5, '1,234.500'], [125000.125, '1,25,000.125']])('%s MT is %s', (n, text) => {
    expect(tonnes(n)).toBe(text)
    expect(formatStockMt(n)).toBe(text)
  })
  it('a rate has 2 decimals', () => { expect([plain2(40), plain2(40.5)]).toEqual(['40.00', '40.50']) })
  it('below zero always has a real minus sign, and zero has no sign', () => {
    expect([formatStockMt(-70), signedMt(-1.25), signedMt(1.25), signedMt(0)]).toEqual(['−70.000', '−1.250', '+1.250', '0.000'])
  })
  it.each([[0, '₹0'], [950, '₹950'], [1000, '₹1K'], [150000, '₹1.5L'], [9999999, '₹100L'], [10000000, '₹1Cr'], [45000000, '₹4.5Cr'], [-200000, '−₹2L']])('chart scale: %s is %s', (n, text) => {
    expect(shortRupees(n)).toBe(text)
  })
})

describe('Sums done in the app', () => {
  it('per MT freight is rate × MT; per trip ignores the weight', () => {
    const f = { rate: 1000, hamali: 200, weighment: 100, advance: 300 }
    expect(freightFigures({ ...f, basis: 'PER_MT' }, 5.125)).toEqual({ freight: 5125, owed: 5125 })
    expect(freightFigures({ ...f, basis: 'PER_TRIP' }, 5.125)).toEqual({ freight: 1000, owed: 1000 })
  })
  it('an advance above the freight stays below zero, never cut to 0', () => {
    expect(freightFigures({ basis: 'PER_TRIP', rate: 500, hamali: 0, weighment: 0, advance: 800 }, 1).owed).toBe(-300)
  })
  it('half a paisa rounds up, and adding weights does not drift', () => {
    expect([round2(1.005), round2(2.675)]).toEqual([1.01, 2.68])
    expect(stockTotal(Array.from({ length: 10 }, () => ({ closingMt: 0.1 })))).toBe(1)
  })
})
