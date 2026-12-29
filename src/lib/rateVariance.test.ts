import { describe, expect, it } from 'vitest'
import {
  buildVarianceCsv,
  CONTRACT_HINT,
  CONTRACT_LABEL,
  describeFilters,
  parseUrlState,
  toRpcFilters,
  toUrlParams,
  VARIANCE_LABEL,
  varianceTotals,
} from './rateVariance'
import { canSeeMoney, MONEY_ROLES } from './permissions'
import type { RateVarianceFilters, RateVarianceRow } from '../types/rateVariance'

const defaults = { dateFrom: '2026-12-01', dateTo: '2026-12-12' }
const none: RateVarianceFilters = { ...defaults, partyId: 'all', gradeId: 'all', billType: 'all', settlement: 'all', flaggedOnly: false }

const row = (o: Partial<RateVarianceRow> = {}): RateVarianceRow => ({
  id: 'r1', txn_date: '2026-12-05', lorry_no: 'MH12AB1234', party_id: 'p1', party_code: 'P001', party_name: 'Acme "Metals"',
  party_city: 'Pune', grade_id: 'g1', grade_name: 'HMS', bill_type: 'NC', bill_type_reason: null, settlement_status: 'Pending',
  qty_kg: 4000, qty_mt: 4, rate_unit: '₹/kg', actual_rate: 40, bill_rate: 42, rate_diff: -2, variance_amount: -8000,
  variance_type: 'OVER', contract_status: 'MATCH', valued_not_billed: false, unbilled_value: null, ...o,
})

describe('labels', () => {
  it('uses Over-billed / Under-billed / Matched, with no Recovery or Payable wording', () => {
    expect(VARIANCE_LABEL).toEqual({
      OVER: 'Over-billed', UNDER: 'Under-billed', MATCHED: 'Matched', UNBILLED: 'Valued, not billed', UNRATED: 'No agreed rate',
    })
  })
  it('explains each contract flag', () => {
    expect(CONTRACT_LABEL.NO_CONTRACT).toBe('No contract')
    expect(CONTRACT_HINT.NO_CONTRACT).toBe('No rate contract found for this date')
  })
})

describe('filters sent to the database', () => {
  it('leaves out anything not chosen', () => {
    expect(toRpcFilters(none)).toEqual({ date_from: '2026-12-01', date_to: '2026-12-12' })
  })
  it('sends every choice', () => {
    expect(toRpcFilters({ ...none, partyId: 'p1', gradeId: 'g1', billType: 'NC', settlement: 'Settled', flaggedOnly: true })).toEqual({
      date_from: '2026-12-01', date_to: '2026-12-12', party_id: 'p1', grade_id: 'g1', bill_type: 'NC', settlement_status: 'Settled', contract_status: 'FLAGGED',
    })
  })
})

describe('page address', () => {
  it('uses the defaults for an empty address', () => {
    const s = parseUrlState(new URLSearchParams(), defaults)
    expect(s.filters).toEqual(none)
    expect([s.tab, s.page, s.sort, s.dir]).toEqual(['ledger', 1, 'txn_date', 'desc'])
  })
  it('round-trips a shared link', () => {
    const state = { filters: { ...none, partyId: 'p1', billType: 'C' as const, flaggedOnly: true }, tab: 'party' as const, page: 3, sort: 'variance_amount' as const, dir: 'asc' as const }
    expect(parseUrlState(toUrlParams(state, defaults), defaults)).toEqual(state)
  })
  it('keeps the link short when everything is default', () => {
    expect(toUrlParams({ filters: none, tab: 'ledger', page: 1, sort: 'txn_date', dir: 'desc' }, defaults).toString()).toBe('')
  })
  it('ignores bad values instead of breaking', () => {
    const s = parseUrlState(new URLSearchParams('from=oops&type=XX&status=zz&sort=drop_table&page=-4&tab=nope'), defaults)
    expect(s.filters).toEqual(none)
    expect([s.tab, s.page, s.sort]).toEqual(['ledger', 1, 'txn_date'])
  })
})

describe('footer equals the rows', () => {
  it('sums the rounded row values', () => {
    const rows = [row({ variance_amount: -0.67 }), row({ variance_amount: -0.67 }), row({ variance_amount: 1.01 })]
    expect(varianceTotals(rows)).toEqual({ over: -1.34, under: 1.01 })
  })
  it('the CSV total lines are the sums of the CSV rows, over-billed and under-billed apart', () => {
    const rows = [row({ variance_amount: -8000 }), row({ id: 'r2', variance_amount: 5000, qty_kg: 2500, qty_mt: 2.5, variance_type: 'UNDER' })]
    const csv = buildVarianceCsv({ rows, filterLines: ['x'], generatedOn: '12 Dec 2026, 10:00 AM', rateUnit: '₹/kg', fmtDate: (d) => d })
    const lines = csv.split('\r\n')
    expect(lines.slice(-3)).toEqual([
      '"Total","","","","","","",6.5,6500,"","","","","",""',
      '"Total over-billed","","","","","","","","","","","",-8000,"",""',
      '"Total under-billed","","","","","","","","","","","",5000,"",""',
    ])
    expect(csv).not.toContain('-3000')
    expect(varianceTotals(rows)).toEqual({ over: -8000, under: 5000 })
  })
})

describe('CSV export', () => {
  const csv = buildVarianceCsv({
    rows: [row()], filterLines: describeFilters(none, { party: '', grade: '' }, (d) => d), generatedOn: '12 Dec 2026, 10:00 AM', rateUnit: '₹/kg', fmtDate: () => '05 Dec 2026',
  })
  const lines = csv.split('\r\n')
  it('starts with a title, the filters and the generated time (IST)', () => {
    expect(lines[0]).toBe('\uFEFF"Rate Variance report (Rate Diff x Qty)"')
    expect(csv).toContain('"Generated on: 12 Dec 2026, 10:00 AM IST"')
    expect(csv).toContain('"Date range: 2026-12-01 to 2026-12-12"')
  })
  it('writes plain numbers for Excel, with dates as DD MMM YYYY', () => {
    const data = lines.find((l) => l.startsWith('"05 Dec 2026"')) as string
    expect(data).toContain(',4,4000,40,42,-2,-8000,')
    expect(data).not.toMatch(/₹|\d,\d{3}\./)
  })
  it('escapes quotes in names', () => expect(csv).toContain('"Acme ""Metals"""'))
  it('starts with a BOM so Excel reads the file as UTF-8', () => expect(csv.charCodeAt(0)).toBe(0xfeff))
})

describe('who can see it', () => {
  it('blocks Operator and Viewer, allows the money roles', () => {
    expect(canSeeMoney('operator')).toBe(false)
    expect(canSeeMoney('Operator')).toBe(false)
    expect(canSeeMoney('viewer')).toBe(false)
    for (const r of ['admin', 'manager', 'accountant', 'auditor']) expect(canSeeMoney(r)).toBe(true)
  })
  it('the route list has no Operator or Viewer', () => {
    expect(MONEY_ROLES).toEqual(['admin', 'manager', 'accountant', 'auditor'])
  })
})
