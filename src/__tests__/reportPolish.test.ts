// @vitest-environment jsdom
/** Rate Variance (/reports/rate-diff-qty) and Agreed Rate (/reports/sauda): signs, "Not set", totals, drill-downs. Admin only. */
import { createElement } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderApp } from '../test/harness'
import { fixtures, resetStub, rpcCalls, writes } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'
import { aggregateAgreedRates, agreedRateExportRows, partySplit, toAgreedRateDeal, varianceFigures } from '@lib/agreedRateReport'
import { BILL_TYPE_FILTER_LABEL, buildVarianceCsv, describeFilters, parseUrlState, toRpcFilters, toUrlParams } from '@lib/rateVariance'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

import { RateVarianceReport } from '../pages/reports/RateVarianceReport'
import { SaudaRateReport } from '../pages/reports/SaudaRateReport'

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const row = (o: Record<string, unknown>) => ({
  id: 'b1', txn_date: today, lorry_no: 'ZZ-OVER', party_id: 'p1', party_code: 'ZZ1', party_name: 'ZZSEED Metals', party_city: 'Pune', grade_id: 'g1', grade_name: 'ZZSEED-HMS1',
  bill_type: 'C', bill_type_reason: null, settlement_status: 'Pending', qty_kg: 4000, qty_mt: 4, rate_unit: '₹/kg', actual_rate: 40, bill_rate: 42, rate_diff: -2,
  variance_amount: -8000, variance_type: 'OVER', contract_status: 'MATCH', valued_not_billed: false, unbilled_value: null, ...o,
})
const rows = [
  row({}),
  row({ id: 'b2', lorry_no: 'ZZ-UNDER', actual_rate: 44.5, bill_rate: 42, rate_diff: 2.5, variance_amount: 10000, variance_type: 'UNDER', bill_type: null, bill_type_reason: 'NO_ENTRY' }),
  row({ id: 'b3', lorry_no: 'ZZ-SAME', actual_rate: 42, rate_diff: 0, variance_amount: 0, variance_type: 'MATCHED', bill_type: null, bill_type_reason: 'BLANK' }),
]
const summary = (row_count: number) => [{ row_count, total_qty_kg: 12000, total_qty_mt: 12, over_billed_total: -123450, under_billed_total: 234500, no_contract_count: 0, mismatch_count: 0 }]
const bill = { id: 'b1', party_id: 'p1', bill_date: today, quantity_mt: 4, quantity_kg: 4000, actual_rate: 40, bill_rate: 42, rate_diff: -2, rtgs_amount: -8000, payment_status: 'pending', amount_paid: 0, lorry_no: 'ZZ-OVER', created_at: `${today}T05:00:00Z`, parties: { id: 'p1', name: 'ZZSEED Metals', code: 'ZZ1' }, quality_grades: { id: 'g1', name: 'ZZSEED-HMS1' } }

beforeEach(() => {
  resetStub()
  fixtures['rpc:get_rate_variance_report'] = rows
  fixtures['rpc:get_rate_variance_summary'] = summary(29)
  fixtures['rpc:get_bill_settlements_admin'] = [bill]
})
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

async function openVariance() {
  const out = renderApp(createElement(RateVarianceReport), 'admin')
  await waitFor(() => expect(screen.getByText('ZZ-OVER')).toBeTruthy())
  return out
}
const cells = (lorry: string) => [...screen.getByText(lorry).closest('tr')!.querySelectorAll('td')].map((c) => c.textContent)

describe('Rate Variance page', () => {
  it('over-billed carries a minus, under-billed a plus, and no difference neither', async () => {
    await openVariance()
    expect(screen.getAllByText('Over-billed')[0].parentElement!.textContent).toContain('−₹1,23,450.00')
    expect(screen.getAllByText('Under-billed')[0].parentElement!.textContent).toContain('+₹2,34,500.00')
    expect(cells('ZZ-OVER')[8]).toBe('−2.00')
    expect(cells('ZZ-UNDER')[8]).toBe('+2.50')
    expect(cells('ZZ-SAME')[8]).toBe('0.00')
    expect(cells('ZZ-UNDER')[6]).toBe('44.50') // a rate itself carries no sign
    expect(cells('ZZ-OVER')[5]).toContain('4.000 MT')
  })

  it('"Not set" is shown with its reason', async () => {
    await openVariance()
    expect(cells('ZZ-UNDER')[4]).toBe('Not setNo matching inward')
    expect(cells('ZZ-SAME')[4]).toBe('Not setType blank')
  })

  it('the filter offers Not set and its two reasons, and sends them to the database', async () => {
    await openVariance()
    const select = screen.getByLabelText('Bill type') as HTMLSelectElement
    expect([...select.options].map((o) => o.value)).toEqual(['all', 'NC', 'C', 'NOT_SET', 'NO_ENTRY', 'BLANK'])
    fireEvent.change(select, { target: { value: 'NOT_SET' } })
    await waitFor(() => expect(rpcCalls.some((c) => (c.args as { p_filters?: { bill_type?: string } })?.p_filters?.bill_type === 'NOT_SET')).toBe(true))
    expect(screen.queryByText(/not set are left out/i)).toBeNull()
    fireEvent.change(select, { target: { value: 'NC' } })
    await waitFor(() => expect(screen.getByText(/not set are left out/i)).toBeTruthy())
  })

  it('totals say they cover every page only when there is more than one', async () => {
    await openVariance()
    expect(screen.getByText('All 29 filtered bills (not just this page)')).toBeTruthy()
    cleanup()
    fixtures['rpc:get_rate_variance_summary'] = summary(3)
    await openVariance()
    expect(screen.getByText('All 3 filtered bills')).toBeTruthy()
  })

  it('a row opens the bill drawer, by mouse or keyboard, with nothing to edit or pay', async () => {
    await openVariance()
    fireEvent.click(screen.getByText('ZZ-OVER').closest('tr')!)
    const drawer = await screen.findByRole('dialog')
    expect(drawer.textContent).toContain('Recover ₹8,000.00')
    expect(within(drawer).queryByRole('button', { name: /Edit rates|Record payment|Delete/ })).toBeNull()
    expect(writes).toEqual([])
    fireEvent.click(within(drawer).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'Open bill ZZ-OVER' })).toBeTruthy()
  })

  it('the filter bar covers the page padding when it sticks, so no row shows above it', async () => {
    await openVariance()
    const c = screen.getByRole('search').className
    expect(c).toMatch(/md:sticky/); expect(c).toMatch(/md:-top-6/); expect(c).toMatch(/bg-white/); expect(c).toMatch(/z-30/)
  })
})

describe('Rate Variance address, filters and export', () => {
  const d = { dateFrom: '2026-12-01', dateTo: '2026-12-29' }
  it.each(['NC', 'C', 'NOT_SET', 'NO_ENTRY', 'BLANK'] as const)('%s survives the page address and reaches the database', (t) => {
    const s = parseUrlState(new URLSearchParams(`type=${t}`), d)
    expect(s.filters.billType).toBe(t)
    expect(toUrlParams(s, d).get('type')).toBe(t)
    expect(toRpcFilters(s.filters).bill_type).toBe(t)
    expect(describeFilters(s.filters, { party: '', grade: '' }, (x) => x)).toContain(`Bill type: ${BILL_TYPE_FILTER_LABEL[t]}`)
  })
  it('an unknown type in the address means all', () => expect(parseUrlState(new URLSearchParams('type=zz'), d).filters.billType).toBe('all'))
  it('the CSV says Not set and why, never an empty cell', () => {
    const csv = buildVarianceCsv({ rows: rows as never, filterLines: [], generatedOn: '', rateUnit: '₹/kg', fmtDate: (x) => x })
    expect(csv).toContain('"Not set (No matching inward)"')
    expect(csv).toContain('"Not set (Type blank)"')
  })
})

const src = (o: Record<string, unknown>) => ({
  bill_id: 'zz1', bill_date: today, party_id: 'p1', party_name: 'ZZSEED Metals', quality_grade_id: 'g1', item_name: 'ZZSEED-HMS1', hsn_code: '7204', lorry_no: 'ZZL1',
  qty: 10, bill_rate: 42, sauda_rate: 40, paid_amount: 0, payment_status: 'pending', ...o,
})
const DEALS = [src({}), src({ bill_id: 'zz2', lorry_no: 'ZZL2', party_id: 'p2', party_name: 'ZZSEED Steel', qty: 30, bill_rate: 41, sauda_rate: 44.1234 }), src({ bill_id: 'zz3', lorry_no: 'ZZL3', bill_rate: null })]

describe('Agreed Rate report', () => {
  const open = async () => {
    fixtures['rpc:get_rate_difference_details'] = DEALS
    fixtures['quality_grades'] = [{ id: 'g1', name: 'ZZSEED-HMS1' }]
    const out = renderApp(createElement(SaudaRateReport), 'admin')
    await waitFor(() => expect(screen.getByRole('button', { name: /ZZSEED-HMS1/ })).toBeTruthy())
    return out
  }

  it('shows two decimals everywhere, the new label, and the two new columns', async () => {
    const { container } = await open()
    const head = [...container.querySelectorAll('thead')][0].textContent!
    for (const t of ['Wtd Avg (₹/kg)', 'Avg Billed (₹/kg)', 'Net Variance (₹)']) expect(head).toContain(t)
    const tds = [...screen.getByRole('button', { name: /ZZSEED-HMS1/ }).closest('tr')!.querySelectorAll('td')].map((c) => c.textContent!)
    expect(tds[5]).toBe('44.12')
    expect(tds[6]).toBe('42.47') // (10x40 + 30x44.1234 + 10x40) / 50
    expect(tds[7]).toContain('41.25') // (10x42 + 30x41) / 40; the bill with no invoice rate is left out, not counted as 0
    expect(tds[7]).toContain('1 without an invoice rate, left out')
    // both sides stay visible beside the net
    expect(tds[8]).toContain('+₹73,702.00'); expect(tds[8]).toContain('Under-billed ₹93,702.00'); expect(tds[8]).toContain('Over-billed ₹20,000.00')
  })

  it('a grade opens to its party split and deals, and closes again', async () => {
    await open()
    const toggle = screen.getByRole('button', { name: /ZZSEED-HMS1/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    const parties = screen.getByRole('table', { name: 'ZZSEED-HMS1 by party' })
    expect(parties.textContent).toContain('ZZSEED Metals'); expect(parties.textContent).toContain('ZZSEED Steel')
    expect(within(screen.getByRole('table', { name: 'ZZSEED-HMS1 deals' })).getAllByRole('row')).toHaveLength(4)
    fireEvent.click(toggle)
    expect(screen.queryByRole('table', { name: 'ZZSEED-HMS1 deals' })).toBeNull()
  })
})

describe('Agreed Rate figures', () => {
  const deals = DEALS.map((x) => toAgreedRateDeal(x as never))
  it('the party split adds up to the grade', () => {
    const [g] = aggregateAgreedRates(deals)
    const split = partySplit(deals)
    expect(split.reduce((t, p) => t + p.volumeMt, 0)).toBe(g.totalVolumeMt)
    expect(split.reduce((t, p) => t + (p.netVariance ?? 0), 0)).toBe(varianceFigures(deals).netVariance)
  })
  it('no bill with both rates: the variance is empty, not 0', () => {
    expect(varianceFigures([toAgreedRateDeal(src({ bill_rate: null }) as never)])).toMatchObject({ avgBillRate: null, netVariance: null, noInvoiceRate: 1 })
    expect(varianceFigures([toAgreedRateDeal(src({ sauda_rate: null }) as never)])).toMatchObject({ avgBillRate: 42, netVariance: null })
  })
  it('the export has the new columns as plain numbers', () => {
    expect(agreedRateExportRows(aggregateAgreedRates(deals), deals)[0]).toMatchObject({ 'Average billed rate (INR/kg)': '41.25', 'Net variance (INR)': '73702.00', 'Under-billed (INR)': '93702.00', 'Over-billed (INR)': '20000.00' })
  })
})
