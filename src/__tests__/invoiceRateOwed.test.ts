// @vitest-environment jsdom
/**
 * Bills with no agreed rate are owed at the invoice rate, once the ledger SQL is in the database. Made-up figures, no network.
 * "new" answers carry no_rate and at_invoice; "old" ones do not, and the old wording stays true for them.
 */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedMasterData, signInAs } from '../test/harness'
import { fixtures, resetStub } from '../test/supabaseStub'
import { supplierCsv, supplierLedgerCsv } from '@lib/payables'
import { getBillExcelConfig, getBillPDFConfig, getPendingRTGSExcelConfig, getPendingRTGSPDFConfig } from '@lib/reportConfigs'
import { SupplierLedgerReport } from '../pages/reports/SupplierLedgerReport'
import { DirectorOverview } from '@components/dashboard/DirectorOverview'
import { BillTable } from '@components/billing/BillTable'
import type { BillEntry } from '@types'
import type { SupplierLedger, SupplierRow } from '../types/payables'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

const S1 = '00000000-0000-4000-8000-0000000000a1'
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const OUT = /left out|leaves out|not included|not in net/i
const put = (name: string, value: unknown) => { fixtures[name] = value as unknown[] }
const show = (page: Parameters<typeof createElement>[0], search = '') => {
  signInAs('admin')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } } })
  return render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, { initialEntries: [`/x${search}`] }, createElement(page))))
}
const rowOf = (text: string) => screen.getAllByText(text).map((e) => e.closest('tr')).find(Boolean) as HTMLElement

// 4,00,000 is at the invoice rate: 2,90,000 of it over 30 days.
const figures = { bills: 2, mt: 20, c_mt: 20, nc_mt: 0, not_set_mt: 0, invoice_value: 800000, no_invoice_rate: 0, agreed_value: 380000, no_agreed_rate: 1, diff_to_pay: 0, diff_to_recover: 0, diff_paid: 0, diff_received: 0, paid: 0,
  open_balance: 780000, open_bills: 2, to_15: 380000, to_30: 110000, over_30: 290000, oldest_days: 40, advance: 0, no_rate: 0, at_invoice: 400000, at_invoice_15: 0, at_invoice_30: 110000, at_invoice_over_30: 290000 }
const row = (o: Record<string, unknown>) => ({ party_id: S1, code: 'ZZ1', party_name: 'ZZ Mixed', city: 'Pune', ...figures, ...o })
const only = row({ party_id: 'p2', code: 'ZZ2', party_name: 'ZZ Only invoice', bills: 1, mt: 10, c_mt: 10, agreed_value: null, invoice_value: 400000, open_balance: 400000, open_bills: 1, to_15: 0 })
const none = row({ party_id: 'p3', code: 'ZZ3', party_name: 'ZZ No rates', bills: 1, mt: 5, c_mt: 5, agreed_value: null, invoice_value: null, no_invoice_rate: 1, no_rate: 1, open_balance: 0, open_bills: 0, to_15: 0, to_30: 0, over_30: 0, oldest_days: null,
  at_invoice: 0, at_invoice_30: 0, at_invoice_over_30: 0 })
const aging = (rows: unknown[], totals: Record<string, unknown>) => ({ as_on: today, totals: { parties: rows.length, ...figures, ...totals }, rows, checks: { dispatch_bills: 0, customer_bills: 0, customers: [] } })
const older = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'no_rate' && !k.startsWith('at_invoice')))

const entry = (o: Record<string, unknown>) => ({ date: today, kind: 'BILL', id: 'b1', bill_id: 'b1', lorry_no: 'ZZ-L1', grade: 'ZZ-HMS', bill_type: 'C', bill_type_reason: null, change: 380000, balance: 380000, payment_mode: null, utr: null, note: null, reversed: false,
  mt: 10, bill_rate: 40, agreed_rate: 38, invoice_value: 400000, agreed_value: 380000, diff_value: null, paid: 0, paid_chosen: 0, open_balance: 380000, age_days: 3, ...o })
const ledger = { party: { id: S1, code: 'ZZ1', name: 'ZZ Mixed', city: 'Pune' }, from: null, to: today, opening: 0, closing: 780000, open_balance: 780000, advance: 0, no_agreed_rate: 2, no_rate: 1, at_invoice: 400000, moved: [],
  entries: [entry({}), entry({ id: 'b2', bill_id: 'b2', lorry_no: 'ZZ-L2', change: 400000, balance: 780000, agreed_rate: null, agreed_value: null, open_balance: 400000 }),
    entry({ id: 'b3', bill_id: 'b3', lorry_no: 'ZZ-L3', change: null, balance: 780000, bill_rate: null, agreed_rate: null, invoice_value: null, agreed_value: null, open_balance: null })] }

beforeEach(() => { resetStub(); seedMasterData(); for (const m of ['warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {}) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('Supplier Ledger, all suppliers', () => {
  const go = async (data: unknown, name: string) => { put('rpc:get_supplier_aging', data); show(SupplierLedgerReport); await waitFor(() => expect(rowOf(name)).toBeTruthy()) }
  it('names the part at the invoice rate beside the amount and each age group, and leaves nothing out', async () => {
    await go(aging([row({})], {}), 'ZZ Mixed')
    const t = rowOf('ZZ Mixed').textContent!
    expect(t).toContain('₹7,80,000.00₹4,00,000.00 at invoice rate')
    expect(t).toContain('₹1,10,000.00at invoice rate')
    expect(t).toContain('₹2,90,000.00at invoice rate')
    expect(t).not.toContain('₹3,80,000.00at invoice rate')
    expect(document.body.textContent).not.toMatch(OUT)
  })
  it('a supplier with only such bills: agreed value "Not available", the amount at the invoice rate, never 0', async () => {
    await go(aging([only], { agreed_value: null, bills: 1, open_balance: 400000, to_15: 0 }), 'ZZ Only invoice')
    const cells = [...rowOf('ZZ Only invoice').querySelectorAll('td')].map((c) => c.textContent!)
    expect(cells[3]).toContain('Not available')
    expect(cells[6]).toBe('₹4,00,000.00at invoice rate')
  })
  it('with neither rate the amount is "Not available", never 0, and only that bill is named as missing', async () => {
    await go(aging([none], { ...older(none), no_rate: 1, at_invoice: 0, at_invoice_30: 0, at_invoice_over_30: 0 }), 'ZZ No rates')
    const t = rowOf('ZZ No rates').textContent!
    expect(t).not.toMatch(/₹0\.00|at invoice rate/)
    expect(document.body.textContent).toContain('1 bill with no rate yet, not included')
  })
  it('before the ledger SQL is run the old wording stays, because those bills really are left out', async () => {
    await go({ ...aging([older(row({}))], {}), totals: { parties: 1, ...older(figures) } }, 'ZZ Mixed')
    expect(document.body.textContent).toContain('Leaves out 1 bill without an agreed rate')
    expect(document.body.textContent).not.toContain('at invoice rate')
  })
  it('CSV: a column beside each amount says how much is at the invoice rate', () => {
    const [a, b, c] = supplierCsv([row({}), only, none] as unknown as SupplierRow[])
    expect(a).toMatchObject({ net_payable: 780000, at_invoice: 400000, over_30: 290000, at_invoice_over_30: 290000, to_15: 380000, at_invoice_15: 0 })
    expect(b).toMatchObject({ agreed: 'Not available', net_payable: 400000, at_invoice: 400000 })
    expect(c).toMatchObject({ net_payable: 'Not available', at_invoice: 'Not available' })
    expect(supplierCsv([older(row({}))] as unknown as SupplierRow[])[0].at_invoice).toBe('')
  })
})

describe('Supplier Ledger, one supplier', () => {
  it('marks the amounts at the invoice rate, and only the bill with no rate is unknown', async () => {
    put('rpc:get_supplier_ledger', ledger)
    show(SupplierLedgerReport, `?supplier=${S1}`)
    await waitFor(() => expect(screen.getByText('ZZ-L2')).toBeTruthy())
    expect(rowOf('ZZ-L2').textContent!.match(/₹4,00,000\.00at invoice rate/g)).toHaveLength(2)
    expect(rowOf('ZZ-L1').textContent).not.toContain('at invoice rate')
    expect(rowOf('ZZ-L3').textContent).toContain('Not available: No agreed or invoice rate')
    expect(document.body.textContent).toContain('₹4,00,000.00 at invoice rate')
    expect(document.body.textContent).toContain('1 bill with no rate yet, not included')
    expect(document.body.textContent).not.toMatch(/leaves out|left out/i)
  })
  const unrated = entry({ id: 'b3', bill_id: 'b3', lorry_no: 'ZZ-L3', change: null, balance: 0, bill_rate: null, agreed_rate: null, invoice_value: null, agreed_value: null, open_balance: null })
  const payment = entry({ kind: 'PAYMENT', id: 'p1', bill_id: null, lorry_no: null, change: -5000, balance: -5000, open_balance: undefined })
  const noRates = { ...ledger, opening: 0, closing: 0, open_balance: 0, no_agreed_rate: 1, no_rate: 1, at_invoice: 0, entries: [unrated] }
  const card = (label: string) => screen.getByText(label).parentElement!.textContent!
  it.each([['no payment', noRates], ['a payment', { ...noRates, closing: -5000, advance: 5000, entries: [unrated, payment] }]])('only bills with no rate, %s: what is owed is "Not available", never 0', async (_, l) => {
    put('rpc:get_supplier_ledger', l)
    show(SupplierLedgerReport, `?supplier=${S1}`)
    await waitFor(() => expect(screen.getByText('ZZ-L3')).toBeTruthy())
    for (const label of ['Net payable', 'Net payable less advance']) { expect(card(label)).toContain('Not available'); expect(card(label)).not.toContain('₹') }
    for (const text of ['ZZ-L3', 'Closing balance']) expect(rowOf(text).textContent).not.toContain('₹')
    expect(rowOf('Opening balance').textContent).toContain('₹0.00')
    expect(supplierLedgerCsv(l as unknown as SupplierLedger).map((r) => r.balance)).toEqual([0, ...l.entries.map(() => 'Not available'), 'Not available'])
  })
  it('a bill with no rate before the first date: the opening balance is unknown too', async () => {
    const l = { ...noRates, from: today, entries: [] }
    put('rpc:get_supplier_ledger', l)
    show(SupplierLedgerReport, `?supplier=${S1}&from=${today}`)
    await waitFor(() => expect(rowOf('Opening balance').textContent).toContain('Not available'))
    expect(card('Net payable')).toContain('Not available')
    expect(supplierLedgerCsv(l as unknown as SupplierLedger).map((r) => r.balance)).toEqual(['Not available', 'Not available'])
  })
  it('CSV names the rate used for each bill', () => {
    expect(supplierLedgerCsv(ledger as unknown as SupplierLedger).map((r) => r.rate_used)).toEqual(['', 'Agreed rate', 'Invoice rate', 'Not available', ''])
  })
  it('the payment window marks a bill offered at the invoice rate', async () => {
    put('rpc:get_supplier_ledger', ledger)
    show(SupplierLedgerReport, `?supplier=${S1}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Record payment' }))
    const box = await screen.findByRole('dialog')
    await waitFor(() => expect(box.textContent).toContain('ZZ-L2'))
    expect(box.textContent!.match(/at invoice rate/g)).toHaveLength(1)
  })
})

describe('Director Overview', () => {
  const months = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((m) => ({ month: `${m}-01`, until: `${m}-28`, bills: 2, invoice_value: 800000, agreed_value: 380000, paid: 0, payable: 780000, no_agreed_rate: 2, no_rate: 1 }))
  const overview = {
    as_at: '2026-12-30T06:00:00Z', from: '2026-12-01', to: '2026-12-30',
    purchases: { bills: 3, mt: 25, invoice_value: 800000, no_invoice_rate: 1, agreed_value: 380000, no_agreed_rate: 2, agreed_without_invoice: 0, invoice_without_agreed: 400000 },
    variance: { to_pay: 0, to_recover: 20000, bills_compared: 1 }, not_purchases: { bills: 0, to_pay: 0, to_recover: 0 }, paid: { suppliers: 0, diff_paid: 0, diff_received: 0 },
    payable: { open_balance: 780000, open_bills: 2, advance: 0, bills: 3, no_agreed_rate: 2, no_rate: 1, at_invoice: 400000 },
    freight: { trips: 0, pending: 0, extra_paid: 0, no_transporter_trips: 0, no_transporter_amount: 0, no_freight_trips: 0, no_freight_mt: 0 },
    aging: [{ bucket: '0-15', amount: 380000, bills: 1, at_invoice: 0 }, { bucket: '16-30', amount: 110000, bills: 1, at_invoice: 110000 }, { bucket: '30+', amount: 290000, bills: 1, at_invoice: 290000 }],
    top_suppliers: [{ id: S1, name: 'ZZ Mixed', amount: 780000, oldest_days: 40, at_invoice: 400000 }], top_transporters: [],
    types: [], trend: months, checks: [],
    attention: [{ key: 'OVERDUE', count: 1, amount: 290000, mt: 10, no_value: 0 }, { key: 'NO_AGREED_RATE', count: 2, amount: 400000, mt: 15, no_value: 1 }],
  }
  const Page = () => createElement(DirectorOverview, null)
  const box = (name: string) => screen.findByRole('group', { name })
  it('card, age groups, top suppliers, six months and Needs attention all count the invoice rate', async () => {
    put('rpc:get_director_financial_overview', overview)
    show(Page)
    const card = (await box('Net Supplier Payable')).textContent!
    expect(card).toContain('₹7,80,000.00')
    expect(card).toContain('₹4,00,000.00 at invoice rate')
    expect(card).toContain('1 bill with no rate yet, not included')
    const ages = (await box('Payable by age')).textContent!
    expect(ages.match(/at invoice rate/g)).toHaveLength(2)
    expect((await box('Top suppliers by payable')).textContent).toContain('₹4,00,000.00 at invoice rate')
    expect((await box('Six months')).textContent).toContain('1 bill is counted at the invoice rate. 1 bill has no rate yet, so payable is lower than it should be.')
    const attention = await box('Needs attention')
    expect(within(attention).getByRole('listitem', { name: 'Bills without an agreed rate' }).textContent).toContain('Counted in Net Supplier Payable at invoice rate')
    expect(within(attention).getByRole('listitem', { name: 'Over 30 days unpaid' }).textContent).not.toContain('agreed rate')
    expect(document.body.textContent).not.toMatch(/without an agreed rate, not included|not in net/i)
  })
  it('only bills with no rate at all: "Not available", never 0', async () => {
    put('rpc:get_director_financial_overview', { ...overview, payable: { open_balance: 0, open_bills: 0, advance: 0, bills: 2, no_agreed_rate: 2, no_rate: 2, at_invoice: 0 }, top_suppliers: [] })
    show(Page)
    const card = (await box('Net Supplier Payable')).textContent!
    expect(card).toContain('Not available')
    expect(card).not.toContain('₹0.00')
  })
  it('only bills at the invoice rate: the amount is known', async () => {
    put('rpc:get_director_financial_overview', { ...overview, payable: { open_balance: 400000, open_bills: 1, advance: 0, bills: 1, no_agreed_rate: 1, no_rate: 0, at_invoice: 400000 } })
    show(Page)
    expect((await box('Net Supplier Payable')).textContent).toContain('₹4,00,000.00')
  })
})

describe('Bills: To pay and To receive are rate differences, so the invoice value stands beside them and is never added in', () => {
  const bill = (o: Partial<BillEntry>) => ({ id: 'x', bill_date: '2026-12-01', party_code: 'ZZ1', lorry_number: 'L1', quantity_mt: 10, quantity_kg: 10000, bill_rate: 36, actual_rate: 38, rate_difference: 2, rtgs_amount: 20000, billing_type: 'under', payment_status: 'pending', amount_paid: 0, ...o }) as BillEntry
  const unrated = { bill_rate: 40, actual_rate: null, rate_difference: null, rtgs_amount: 0, billing_type: 'unrated' } as Partial<BillEntry>
  const bills = [bill({}), bill({ id: 'y', ...unrated }), bill({ id: 'z', ...unrated, bill_rate: null })]
  const hidden = [bill({ balance: { owed: 20000, left: 20000, direction: 'PAY' } }), bill({ id: 'y', ...unrated, billing_type: 'exact', balance: { owed: null, left: null, direction: null } })]
  const foot = (data: BillEntry[], role: 'admin' | 'manager') => {
    signInAs(role)
    render(createElement(MemoryRouter, null, createElement(BillTable, { data, onView: () => {}, onEdit: () => {}, onDelete: () => {} })))
    return screen.getByTestId('billing-totals').textContent!
  }
  it('Admin: the foot', () => {
    const t = foot(bills, 'admin')
    expect(t).toContain('To pay ₹20,000.00')
    expect(t).toContain('1 not rated, ₹4,00,000.00 at invoice rate')
    expect(t).toContain('1 without an invoice rate, left out')
    expect(t).not.toContain('not rated, left out')
  })
  it('others are told to ask, not what is missing', () => {
    const t = foot(hidden, 'manager')
    expect(t).toContain('1 needs Admin check')
    expect(t).not.toMatch(/agreed|rated|left out/i)
  })
  it.each([['register Excel', getBillExcelConfig(bills, undefined, undefined, true).summaryData], ['register PDF', getBillPDFConfig(bills, undefined, undefined, true).summaryItems],
    ['bank Excel', getPendingRTGSExcelConfig(bills, true).summaryData], ['bank PDF', getPendingRTGSPDFConfig(bills, true).summaryItems]])('%s', (_name, items) => {
    expect(items).toContainEqual({ label: 'Not rated, at invoice rate', value: '1 bill, ₹4,00,000.00' })
    expect(items).toContainEqual({ label: 'No invoice rate (left out)', value: '1' })
    expect(JSON.stringify(items)).not.toMatch(/Not rated \(left out/)
  })
  it('bank list, others: no word of a rate that is missing', () => {
    expect(getPendingRTGSExcelConfig(hidden, false).summaryData).toContainEqual({ label: 'Needs Admin check', value: '1' })
  })
})
