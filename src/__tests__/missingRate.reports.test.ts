/** Totals, averages and exports: rows with no agreed rate are left out and counted; a real 0 is kept. */
import { describe, expect, it } from 'vitest'
import type { BillEntry } from '@types'
import type { RateDifferenceDetailRow } from '@/services/reportService'
import { amountDue, excludedNote, isUnrated, payBlock, toRateOrNull } from '@lib/agreedRate'
import { agreedRateProblem, agreedRateToSend, mayAutofillAgreedRate } from '@lib/billFormRules'
import { buildPartyItemMatrix, compareDeals, dealExportRows, groupDealsByParty, statementLines, summarizeDeals, summarizeDealsByItem } from '@lib/rateDifference'
import { aggregateAgreedRates, agreedRateExportRows, agreedRateTotals, toAgreedRateDeal } from '@lib/agreedRateReport'
import { mapRowToBillEntry } from '@/services/billingService'
import { getBillCSVData, getBillExcelConfig, getBillPDFConfig, getPendingRTGSExcelConfig, getPendingRTGSPDFConfig, prepareBillExportRows } from '@lib/reportConfigs'

const bill = (o: Partial<BillEntry> = {}): BillEntry => ({
  id: 'r', bill_date: '2026-12-01', party_id: 'p', party_code: 'C-1', quality_id: 'q', lorry_number: 'L1', quantity_mt: 10, quantity_kg: 10000,
  bill_rate: 38, actual_rate: 40, rate_difference: 2, rtgs_amount: 20000, billing_type: 'under', payment_status: 'pending',
  created_by: 'x', created_at: '', updated_at: '', ...o,
})
const unrated = bill({ id: 'u', actual_rate: null, rate_difference: null, rtgs_amount: 0, billing_type: 'unrated' })
const zero = bill({ id: 'z', actual_rate: 0, rate_difference: -38, rtgs_amount: -380000, billing_type: 'over' })

const deal = (o: Partial<RateDifferenceDetailRow> = {}): RateDifferenceDetailRow => ({
  bill_id: 'r', bill_date: '2026-12-01', party_id: 'p', party_code: 'C-1', party_name: 'Firm', party_phone: null, quality_grade_id: 'q', item_name: 'HMS',
  hsn_code: '7204', lorry_no: 'L1', qty: 10, bill_rate: 38, sauda_rate: 40, difference: 2, total_amount: 20000, paid_amount: 5000, balance_amount: 15000,
  is_high_diff: false, payment_status: 'pending', payment_mode: null, payment_reference: null, notes: null, ...o,
})
const noRate = deal({ bill_id: 'u', qty: 30, sauda_rate: null, difference: null, total_amount: null, balance_amount: null, paid_amount: 0 })

describe('shared rules', () => {
  it('only an absent value is "no rate"; 0 is a rate', () => {
    expect([null, undefined, '', NaN, 'x'].map(toRateOrNull)).toEqual([null, null, null, null, null])
    expect([0, '0', 40, '40.5'].map(toRateOrNull)).toEqual([0, 0, 40, 40.5])
  })
  it('amount due is null, not 0, when unrated', () => {
    expect([bill(), unrated, zero].map(amountDue)).toEqual([20000, null, -380000])
    expect([bill(), unrated, zero].map(isUnrated)).toEqual([false, true, false])
  })
  it('paying needs both rates, whatever the status', () => {
    for (const payment_status of ['pending', 'partial', 'paid'] as const) expect(payBlock(bill({ ...unrated, payment_status }))).toMatch(/agreed rate/i)
    expect(payBlock(bill({ actual_rate: 0, billing_type: 'unrated' }))).toMatch(/agreed rate/i) // how a stored 0 loads
    expect(payBlock(bill({ bill_rate: null }))).toMatch(/invoice rate/i)
    expect(payBlock(bill())).toBeNull()
  })
  it('the note says how many were left out, and is empty for none', () => {
    expect(excludedNote(0)).toBe('')
    expect(excludedNote(1)).toBe('1 not rated, left out')
    expect(excludedNote(3)).toBe('3 not rated, left out')
  })
})

describe('bill form', () => {
  it('Admin may leave the rate blank on a new bill or an unrated one, and not otherwise', () => {
    expect(agreedRateProblem(true, undefined, true)).toBeNull()
    expect(agreedRateProblem(true, undefined)).toBe('Enter the agreed rate')
  })
  it('a blank rate is not sent; an entered 0 is', () => {
    expect(agreedRateToSend(true, undefined)).toBeUndefined()
    expect(agreedRateToSend(true, '')).toBeUndefined()
    expect(agreedRateToSend(true, 0)).toBe(0)
    expect(agreedRateToSend(false, 40)).toBeUndefined()
  })
  it('contract and grade defaults never fill the rate of an unrated bill being edited', () => {
    expect(mayAutofillAgreedRate(true, true)).toBe(false)
    expect(mayAutofillAgreedRate(true, false)).toBe(true)
    expect(mayAutofillAgreedRate(false, false)).toBe(false)
  })
})

describe('bill exports', () => {
  it('Admin rows say "Not available" in all three rate columns; a real 0 stays 0', () => {
    const [u, z] = prepareBillExportRows([unrated, zero], true) as Record<string, unknown>[]
    expect([u.actual_rate, u.rate_difference, u.rtgs_amount]).toEqual(['Not available', 'Not available', 'Not available'])
    expect([z.actual_rate, z.rate_difference, z.rtgs_amount]).toEqual([0, -38, -380000])
    expect((getBillCSVData([unrated], true).data[0] as Record<string, unknown>).rtgs_amount).toBe('Not available')
  })
  it('register totals never add unrated bills in, and name them at the invoice rate', () => {
    const xl = getBillExcelConfig([bill(), unrated], undefined, undefined, true)
    expect(xl.totalsRow).toEqual({ date: 'TOTALS', quantity_mt: 20, to_pay: 20000, to_receive: 0 })
    expect(xl.summaryData).toContainEqual({ label: 'Not rated, at invoice rate', value: '1 bill, ₹3,80,000.00' })
    expect(getBillPDFConfig([bill(), unrated], undefined, undefined, true).summaryItems).toContainEqual({ label: 'Not rated, at invoice rate', value: '1 bill, ₹3,80,000.00' })
  })
  it('the bank payment list drops unrated bills and names them at the invoice rate', () => {
    const xl = getPendingRTGSExcelConfig([bill(), unrated], true)
    expect(xl.data).toHaveLength(1)
    expect(xl.totalsRow).toMatchObject({ rtgs_amount: 20000, quantity_mt: 10 })
    expect(xl.summaryData).toContainEqual({ label: 'Not rated, at invoice rate', value: '1 bill, ₹3,80,000.00' })
    const pdf = getPendingRTGSPDFConfig([bill(), unrated], true)
    expect(pdf.data).toHaveLength(1)
    expect(pdf.summaryItems).toContainEqual({ label: 'Not rated, at invoice rate', value: '1 bill, ₹3,80,000.00' })
  })
  it('nothing is mentioned when every bill is rated, or to other roles', () => {
    expect(JSON.stringify(getBillExcelConfig([bill()], undefined, undefined, true))).not.toContain('Not available')
    expect(JSON.stringify(getBillExcelConfig([unrated], undefined, undefined, false))).not.toContain('Not available')
  })
})

describe('rate difference report', () => {
  it('money totals and the average leave unrated deals out; weight and deals keep them', () => {
    expect(summarizeDeals([deal(), noRate])).toEqual({ totalQty: 40, toPay: 15000, toReceive: 0, paid: 5000, received: 0, weightedAvgDiff: 2, highDiffCount: 0, unratedCount: 1 })
  })
  it('with no rated deal the average is null, not 0', () => {
    expect(summarizeDeals([noRate])).toMatchObject({ weightedAvgDiff: null, unratedCount: 1 })
  })
  it('by supplier', () => {
    expect(groupDealsByParty([deal(), noRate])[0]).toMatchObject({ totalDeals: 2, totalQty: 40, toPay: 15000, toReceive: 0, paid: 5000, received: 0, unratedCount: 1 })
  })
  it('by grade: the agreed average uses rated weight only', () => {
    expect(summarizeDealsByItem([deal(), noRate])[0]).toMatchObject({ totalDeals: 2, avgBillRate: 38, weightedAvgSaudaRate: 40, weightedAvgDiff: 2, totalDiffAmount: 20000, unratedCount: 1 })
    expect(summarizeDealsByItem([noRate])[0]).toMatchObject({ weightedAvgSaudaRate: null, weightedAvgDiff: null })
  })
  it('a real 0 still counts in the average', () => {
    expect(summarizeDealsByItem([deal(), deal({ sauda_rate: 0, difference: -38, total_amount: -380000 })])[0]).toMatchObject({ weightedAvgSaudaRate: 20, unratedCount: 0 })
  })
  it('matrix cells, rows and columns count unrated deals', () => {
    const m = buildPartyItemMatrix([deal(), noRate, { ...noRate, item_name: 'Turning' }])
    expect(m.rows[0].items).toEqual({ HMS: { toPay: 15000, toReceive: 0, paid: 5000, received: 0, qty: 40, rated: 1 }, Turning: { toPay: 0, toReceive: 0, paid: 0, received: 0, qty: 30, rated: 0 } })
    expect(m.columnTotals.Turning).toEqual({ toPay: 0, toReceive: 0, paid: 0, received: 0, qty: 30, rated: 0 })
    expect(m.grand).toEqual({ toPay: 15000, toReceive: 0, paid: 5000, received: 0, qty: 70, rated: 1 })
  })
  it('the supplier statement and CSV say "Not available" and never show 0 or null', () => {
    const text = statementLines(groupDealsByParty([deal(), noRate])[0], '2026-12-01', '2026-12-31').join('\n')
    expect(text).toContain('Agreed: Not available')
    expect(text).toContain('1 not rated, left out')
    expect(text).not.toMatch(/null|NaN/)
    expect(dealExportRows([noRate])[0]).toMatchObject({ 'Agreed rate (INR)': 'Not available', 'Difference (INR)': 'Not available', 'Total Amount (INR)': 'Not available', 'Balance (INR)': 'Not available' })
  })
  it('the statement of a supplier with no rated deal shows no ₹0 total', () => {
    const text = statementLines(groupDealsByParty([noRate])[0], '2026-12-01', '2026-12-31').join('\n')
    expect(text).toContain('*To pay (BRS pays you):* Not available')
    expect(text).toContain('*To receive (you pay BRS):* Not available')
    expect(text).toContain('*Paid:* Not available')
    expect(text).toContain('*Received:* Not available')
  })
  it('sorting puts unrated deals last in both directions', () => {
    for (const dir of ['asc', 'desc'] as const) {
      expect([noRate, deal()].sort((a, b) => compareDeals(a, b, 'sauda_rate', dir)).map((d) => d.bill_id)).toEqual(['r', 'u'])
    }
  })
})

describe('agreed rate report', () => {
  const d = (sauda_rate: number | null, qty = 10) => toAgreedRateDeal({ bill_date: '2026-12-01', quality_grade_id: 'q', item_name: 'HMS', hsn_code: '7204', qty, sauda_rate })
  it('lowest, highest, average and value ignore unrated deals', () => {
    const [r] = aggregateAgreedRates([d(40), d(44), d(null, 80)])
    expect(r).toMatchObject({ totalDeals: 3, totalVolumeMt: 100, minSaudaRate: 40, maxSaudaRate: 44, weightedAvgSaudaRate: 42, totalTurnoverValue: 840000, unratedDeals: 1 })
    expect(agreedRateTotals([r])).toEqual({ totalDeals: 3, totalVolume: 100, weightedAvgSaudaRate: 42, totalTurnover: 840000, unratedDeals: 1 })
  })
  it('a grade with no rated deal has no figures', () => {
    const rows = aggregateAgreedRates([d(null)])
    expect(rows[0]).toMatchObject({ minSaudaRate: null, maxSaudaRate: null, weightedAvgSaudaRate: null })
    expect(agreedRateTotals(rows).weightedAvgSaudaRate).toBeNull()
    expect(agreedRateExportRows(rows)[0]).toMatchObject({ 'Lowest agreed rate (INR/kg)': 'Not available', 'Average agreed rate (INR/kg)': 'Not available', 'Not rated (left out)': 1 })
  })
  it('a real 0 is still the lowest rate', () => {
    expect(aggregateAgreedRates([d(40), d(0)])[0]).toMatchObject({ minSaudaRate: 0, weightedAvgSaudaRate: 20, unratedDeals: 0 })
  })
})

describe('Bills page, from a database row', () => {
  const item = (o = {}, admin = true) => mapRowToBillEntry({ id: 'h-000000', bill_date: '2026-12-01', lorry_no: 'L1', party_id: 'p', quality_grade_id: null, quantity_mt: 10, quantity_kg: 10000, actual_rate: 40, bill_rate: 38, payment_status: 'pending', ...o } as never, admin)
  const csv = (o = {}, admin = true) => getBillCSVData([item(o, admin)], admin).data[0]
  it('difference and amount', () => {
    expect(item()).toMatchObject({ billing_type: 'under', rate_difference: 2, rtgs_amount: 20000 })
    expect(item({ actual_rate: null })).toMatchObject({ billing_type: 'unrated', rate_difference: null })
    expect(item({ actual_rate: 0 })).toMatchObject({ billing_type: 'unrated', rate_difference: null })
    expect(item({ bill_rate: 0 })).toMatchObject({ bill_rate: null, rate_difference: null })
  })
  it('export', () => {
    expect(csv({ actual_rate: null })).toMatchObject({ actual_rate: 'Not available', rate_difference: 'Not available', rtgs_amount: 'Not available' })
    expect(csv()).toMatchObject({ actual_rate: 40, rate_difference: 2, rtgs_amount: 20000 })
    expect(csv({ actual_rate: 0 })).toMatchObject({ rate_difference: 'Not available', rtgs_amount: 'Not available' })
    expect(JSON.stringify(csv({ actual_rate: null }, false))).not.toMatch(/Not rated|Not available|actual_rate/)
  })
})
