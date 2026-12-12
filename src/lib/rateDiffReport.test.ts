import { describe, expect, it } from 'vitest'
import {
  applyFilters,
  billTypeKey,
  buildRow,
  calcRateDiff,
  calcRateDiffAmount,
  contractStatus,
  directionOf,
  findSlab,
  groupByParty,
  normalizedQty,
  parseRateUnit,
  settlementGroup,
  summarize,
  type RawBillRow,
  type SlabLite,
} from './rateDiffReport'

const slab: SlabLite = { party_id: 'p1', start_date: '2026-12-01', end_date: '2026-12-31', actual_rate: 40, over_billing_rate: 42, is_active: true }

const raw = (o: Partial<RawBillRow> = {}): RawBillRow => ({
  id: 'b1', bill_date: '2026-12-10', party_id: 'p1', quality_grade_id: 'g1', lorry_no: 'MH12AB1234',
  quantity_mt: 10, quantity_kg: 10000, actual_rate: 40, bill_rate: 42, payment_status: 'pending', bill_type: null, ...o,
})

describe('rate_diff is Actual - Bill', () => {
  it('is negative when the bill is higher', () => expect(calcRateDiff(40, 42)).toBe(-2))
  it('is positive when the actual is higher', () => expect(calcRateDiff(42, 40)).toBe(2))
  it('is zero when equal', () => expect(calcRateDiff(40, 40)).toBe(0))
  it('avoids float noise', () => expect(calcRateDiff(0.3, 0.1)).toBe(0.2))
  it('labels the direction', () => {
    expect(directionOf(-2)).toBe('actual_lower')
    expect(directionOf(2)).toBe('actual_higher')
    expect(directionOf(0)).toBe('equal')
  })
})

describe('unit normalisation', () => {
  it('reads the unit label', () => {
    expect(parseRateUnit('₹/kg')).toBe('₹/kg')
    expect(parseRateUnit('₹/MT')).toBe('₹/MT')
    expect(parseRateUnit('rs/mt')).toBe('₹/MT')
    expect(parseRateUnit(null)).toBe('₹/kg')
  })
  it('per kg uses kg, never tonnes', () => expect(normalizedQty(10, 10000, '₹/kg')).toBe(10000))
  it('per kg converts MT when kg is missing', () => expect(normalizedQty(2.5, null, '₹/kg')).toBe(2500))
  it('per MT uses tonnes', () => expect(normalizedQty(10, 10000, '₹/MT')).toBe(10))
})

describe('rate_diff x qty', () => {
  it('-2 per kg over 10 MT is -20,000', () => expect(calcRateDiffAmount(-2, normalizedQty(10, null, '₹/kg'))).toBe(-20000))
  it('-2 per MT over 10 MT is -20', () => expect(calcRateDiffAmount(-2, normalizedQty(10, null, '₹/MT'))).toBe(-20))
  it('matches the database rtgs_amount on real data (606.2 x 2,000 kg)', () => expect(calcRateDiffAmount(606.2, 2000)).toBe(1212400))
  it('builds a full row', () => {
    const r = buildRow(raw(), [slab], '₹/kg')
    expect(r.rate_diff).toBe(-2)
    expect(r.rate_diff_amount).toBe(-20000)
    expect(r.direction).toBe('actual_lower')
    expect(r.contract).toBe('ok')
  })
})

describe('contract check', () => {
  it('finds the slab on its first and last day', () => {
    expect(findSlab([slab], 'p1', '2026-12-01')).toBe(slab)
    expect(findSlab([slab], 'p1', '2026-12-31')).toBe(slab)
  })
  it('misses outside the dates, for another firm, or when switched off', () => {
    expect(findSlab([slab], 'p1', '2026-11-30')).toBeNull()
    expect(findSlab([slab], 'p2', '2026-12-10')).toBeNull()
    expect(findSlab([{ ...slab, is_active: false }], 'p1', '2026-12-10')).toBeNull()
  })
  it('flags missing, mismatch and ok', () => {
    expect(contractStatus(null, 40, 42)).toBe('missing')
    expect(contractStatus(slab, 41, 42)).toBe('mismatch')
    expect(contractStatus(slab, 40, 43)).toBe('mismatch')
    expect(contractStatus(slab, 40, 42)).toBe('ok')
  })
})

describe('totals and grouping', () => {
  const rows = [
    buildRow(raw({ id: 'a' }), [slab], '₹/kg'),
    buildRow(raw({ id: 'b', actual_rate: 45, bill_rate: 42, quantity_mt: 2, quantity_kg: 2000 }), [slab], '₹/kg'),
    buildRow(raw({ id: 'c', party_id: 'p2', bill_date: '2026-10-01' }), [slab], '₹/kg'),
  ]
  it('splits negative, positive and net', () => {
    const t = summarize(rows)
    expect(t.negative).toBe(-40000)
    expect(t.positive).toBe(6000)
    expect(t.net).toBe(-34000)
    expect(t.quantityMt).toBe(22)
    expect(t.quantityKg).toBe(22000)
    expect(t.missingSlab).toBe(1)
    expect(t.mismatch).toBe(1)
  })
  it('groups by firm, biggest first', () => {
    const g = groupByParty(rows)
    expect(g.map((x) => x.party_id)).toEqual(['p2', 'p1'])
    expect(g[1].net).toBe(-14000)
  })
})

describe('filters', () => {
  const rows = [
    buildRow(raw({ id: 'a', bill_type: 'NC', payment_status: 'paid' }), [slab], '₹/kg'),
    buildRow(raw({ id: 'b', bill_type: 'C', payment_status: 'partial', actual_rate: 41 }), [slab], '₹/kg'),
  ]
  const all = { partyId: 'all', gradeId: 'all', billType: 'all', settlement: 'all', problemOnly: false } as const
  it('filters by bill type', () => expect(applyFilters(rows, { ...all, billType: 'NC' }).map((r) => r.id)).toEqual(['a']))
  it('treats partial as pending', () => {
    expect(settlementGroup('partial')).toBe('pending')
    expect(applyFilters(rows, { ...all, settlement: 'pending' }).map((r) => r.id)).toEqual(['b'])
  })
  it('shows only contract problems when asked', () => expect(applyFilters(rows, { ...all, problemOnly: true }).map((r) => r.id)).toEqual(['b']))
  it('builds a stable lorry key', () => expect(billTypeKey('p1', '2026-12-10', 'mh 12 ab 1234')).toBe('p1|2026-12-10|MH12AB1234'))
})
