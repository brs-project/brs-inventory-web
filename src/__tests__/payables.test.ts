// @vitest-environment jsdom
/** Supplier Ledger (/reports/supplier-ledger) and Transport Payments (/reports/transport-payments). Admin only. Made-up figures. */
import { createElement, type ComponentType } from 'react'
import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { signInAs, type Role } from '../test/harness'
import { fixtures, resetStub, rpcCalls, writes } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'

const h = vi.hoisted(() => ({ csv: [] as Record<string, unknown>[], errors: {} as Record<string, { code?: string; message: string }> }))
vi.mock('@lib/exportCSV', () => ({ exportToCSV: (rows: Record<string, unknown>[]) => { h.csv = rows } }))
vi.mock('@/services/supabaseClient', async () => {
  const { stub } = await import('../test/supabaseStub')
  const client = {
    ...stub,
    rpc: (name: string, args?: unknown) => {
      const q = stub.rpc(name, args)
      return h.errors[name] ? Promise.resolve({ data: null, error: h.errors[name] }) : q
    },
  }
  return { default: client, supabase: client }
})

import { SupplierLedgerReport } from '../pages/reports/SupplierLedgerReport'
import { TransportPaymentsReport } from '../pages/reports/TransportPaymentsReport'
import { freightFigures, supplierLedgerCsv } from '@lib/payables'
import { statementLines } from '@lib/transportStatement'
import type { SupplierLedger, TripLedger, TripRow } from '../types/payables'

vi.setConfig({ testTimeout: 60_000 })

const S1 = '00000000-0000-4000-8000-0000000000a1'
const S2 = '00000000-0000-4000-8000-0000000000a2'
const T1 = '00000000-0000-4000-8000-0000000000c1'
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const put = (name: string, value: unknown) => { fixtures[name] = value as unknown[] }
const calls = (name: string) => rpcCalls.filter((c) => c.name === name).map((c) => c.args as Record<string, unknown>)

function open(page: ComponentType, search = '', role: Role = 'admin') {
  signInAs(role)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } } })
  return render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, { initialEntries: [`/x${search}`] }, createElement(page))))
}
const rowOf = (text: string) => screen.getAllByText(text).map((e) => e.closest('tr')).find(Boolean) as HTMLElement

const supplier = (o: Record<string, unknown>) => ({
  party_id: S1, code: 'ZZ1', party_name: 'ZZSEED Metals', city: 'Pune', bills: 3, mt: 25, c_mt: 10, nc_mt: 10, not_set_mt: 5, invoice_value: 820000, no_invoice_rate: 0,
  agreed_value: 970000, no_agreed_rate: 1, diff_to_pay: 20000, diff_to_recover: 15000, diff_paid: 5000, diff_received: 0, paid: 125000, open_balance: 840000, open_bills: 3,
  to_15: 150000, to_30: 290000, over_30: 400000, oldest_days: 40, advance: 0, ...o,
})
const aging = {
  as_on: today,
  totals: { parties: 2, bills: 4, mt: 26, c_mt: 10, nc_mt: 10, not_set_mt: 6, invoice_value: 820000, agreed_value: 970000, diff_to_pay: 20000, diff_to_recover: 15000, diff_paid: 5000, diff_received: 0,
    paid: 125000, open_balance: 840000, open_bills: 3, to_15: 150000, to_30: 290000, over_30: 400000, oldest_days: 40, advance: 0, no_invoice_rate: 1, no_agreed_rate: 2 },
  rows: [supplier({}), supplier({ party_id: S2, code: 'ZZ2', party_name: 'ZZSEED Unrated', bills: 1, mt: 1, c_mt: 0, nc_mt: 0, not_set_mt: 1, invoice_value: null, no_invoice_rate: 1, agreed_value: null,
    no_agreed_rate: 1, diff_to_pay: 0, diff_to_recover: 0, diff_paid: 0, paid: 0, open_balance: 0, open_bills: 0, to_15: 0, to_30: 0, over_30: 0, oldest_days: null })],
  checks: { dispatch_bills: 2, customer_bills: 1, customers: ['ZZSEED Buyer'] },
}
const entry = (o: Record<string, unknown>) => ({ date: today, kind: 'BILL', id: 'b1', bill_id: 'b1', lorry_no: 'ZZ-L1', grade: 'ZZSEED-HMS1', bill_type: null, bill_type_reason: 'BLANK', change: 400000, balance: 400000,
  payment_mode: null, utr: null, note: null, reversed: false, mt: 10, bill_rate: 42, agreed_rate: 40, invoice_value: 420000, agreed_value: 400000, diff_value: -20000, paid: 0, paid_chosen: 0, open_balance: 400000, age_days: 40, ...o })
const ledger = {
  party: { id: S1, code: 'ZZ1', name: 'ZZSEED Metals', city: 'Pune' }, from: null, to: today, opening: 0, closing: 250000, open_balance: 250000, advance: 0, no_agreed_rate: 1,
  entries: [
    entry({}),
    entry({ id: 'b4', bill_id: 'b4', lorry_no: 'ZZ-L4', change: null, agreed_rate: null, agreed_value: null, diff_value: null, open_balance: null }),
    entry({ kind: 'PAYMENT', id: 'pay1', bill_id: null, lorry_no: null, grade: null, bill_type_reason: null, change: -150000, balance: 250000, payment_mode: 'RTGS', utr: 'ZZUTR9' }),
  ],
}
const trip = (o: Record<string, unknown>) => ({ trip_id: 't1', freight_id: 'f1', direction: 'Inward', date: today, lorry_no: 'ZZ-T1', party: 'ZZSEED Metals', grade: 'ZZSEED-HMS1', mt: 10, payer: 'US', basis: 'PER_MT',
  rate: 500, freight: 5000, hamali: 200, weighment: 100, advance: 300, owed: 5000, paid: 1000, open_balance: 4000, state: 'PART', age_days: 40, ...o })
const tripLedger = {
  transporter: { id: T1, name: 'ZZSEED Roadways', city: 'Pune', phone: null, gstin: null }, from: null, to: today, opening: 0, closing: 4000,
  trips: [trip({}), trip({ trip_id: 't2', freight_id: null, lorry_no: 'ZZ-T2', payer: null, basis: null, rate: null, freight: null, hamali: null, weighment: null, advance: null, owed: null, paid: null, open_balance: null, state: 'NO_FREIGHT' }),
    trip({ trip_id: 't3', freight_id: 'f3', lorry_no: 'ZZ-T3', payer: 'SUPPLIER', basis: null, rate: null, freight: null, hamali: 0, weighment: 0, advance: 0, owed: null, paid: null, open_balance: null, state: 'NOT_OURS' })],
  payments: [{ id: 'tp1', kind: 'PAYMENT', date: today, amount: 1000, payment_mode: 'Cash', utr: null, note: null, reversed: false }],
}
const transport = {
  from: null, to: today,
  totals: { transporters: 1, trips: 2, mt: 15, freight: 8000, hamali: 200, weighment: 100, trip_advance: 300, paid: 1000, open_balance: 7000, older_open: 2500, to_15: 0, to_30: 3000, over_30: 4000, oldest_days: 40, extra_paid: 0 },
  rows: [{ transporter_id: T1, transporter: 'ZZSEED Roadways', trips: 2, mt: 15, avg_per_mt: 533.33, freight: 8000, hamali: 200, weighment: 100, trip_advance: 300, paid: 1000, open_balance: 7000, older_open: 2500,
    to_15: 0, to_30: 3000, over_30: 4000, oldest_days: 40, extra_paid: 0 }],
  unassigned: { trips: 1, mt: 8, open_balance: 1000 }, missing: { trips: 4, mt: 33 }, not_ours: { trips: 1, mt: 20 },
}

beforeEach(() => {
  resetStub()
  h.csv = []; h.errors = {}
  put('parties', [{ id: S1, code: 'ZZ1', name: 'ZZSEED Metals', city: 'Pune', types: ['SELLER'] }, { id: S2, code: 'ZZ3', name: 'ZZSEED Buyer', city: 'Pune', types: ['BUYER'] }])
  put('quality_grades', [{ id: 'g1', name: 'ZZSEED-HMS1' }])
  put('transporters', [{ id: T1, name: 'ZZSEED Roadways' }])
  put('rpc:get_supplier_aging', aging); put('rpc:get_supplier_ledger', ledger)
  put('rpc:get_transport_payment_summary', transport); put('rpc:get_transport_trip_ledger', tripLedger)
})
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

describe('Supplier Ledger, all suppliers', () => {
  it('shows weights in three decimals, money in Indian grouping, pay and recover apart, and each age bucket', async () => {
    open(SupplierLedgerReport)
    await waitFor(() => expect(rowOf('ZZSEED Metals')).toBeTruthy())
    const t = rowOf('ZZSEED Metals').textContent!
    for (const x of ['25.000', 'C 10.000', 'NC 10.000', 'Not set 5.000', '₹9,70,000.00', 'Pay ₹20,000.00', 'Recover ₹15,000.00', '₹1,25,000.00', '₹8,40,000.00', '₹1,50,000.00', '₹2,90,000.00', '₹4,00,000.00', '40 days']) expect(t).toContain(x)
    expect(t).not.toContain('₹5,000.00 net')
    expect(t).toContain('1 bill without an agreed rate')
  })
  it('never shows ₹0 for a supplier whose bills have no agreed rate', async () => {
    open(SupplierLedgerReport)
    await waitFor(() => expect(rowOf('ZZSEED Unrated')).toBeTruthy())
    const t = rowOf('ZZSEED Unrated').textContent!
    expect(t).toContain('Not available')
    expect(t).not.toContain('₹0.00')
  })
  it('says which bills are left out', async () => {
    open(SupplierLedgerReport)
    expect((await screen.findByText(/left out of these figures/)).textContent).toMatch(/2 dispatch bills.*1 bill of buyers only \(ZZSEED Buyer\)/)
  })
  it('sends the filters in the address to the database, and ignores broken ones', async () => {
    open(SupplierLedgerReport, '?asOn=2026-12-01&type=NOT_SET&bucket=30%2B&open=1&sort=mt&dir=asc&page=2&grade=nonsense')
    await waitFor(() => expect(calls('get_supplier_aging')).toHaveLength(1))
    expect(calls('get_supplier_aging')[0]).toMatchObject({ p_as_on: '2026-12-01', p_bill_type: 'NOT_SET', p_bucket: '30+', p_only_open: true, p_sort: 'mt', p_desc: false, p_offset: 25, p_limit: 25, p_grade_id: null })
  })
  it('a date after today falls back to today', async () => {
    open(SupplierLedgerReport, '?asOn=2999-01-01')
    await waitFor(() => expect(calls('get_supplier_aging')).toHaveLength(1))
    expect(calls('get_supplier_aging')[0].p_as_on).toBe(today)
  })
  it('exports plain numbers, and words where a figure is missing', async () => {
    open(SupplierLedgerReport)
    await waitFor(() => expect(rowOf('ZZSEED Metals')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }))
    await waitFor(() => expect(h.csv).toHaveLength(2))
    expect(h.csv[0]).toMatchObject({ net_payable: 840000, diff_to_pay: 20000, diff_to_recover: 15000 })
    expect(h.csv[1].net_payable).toBe('Not available')
  })
  it('before the database update is run it says so', async () => {
    h.errors.get_supplier_aging = { code: 'PGRST202', message: 'Could not find the function public.get_supplier_aging' }
    open(SupplierLedgerReport)
    expect(await screen.findByText(/database update that has not been run yet/)).toBeTruthy()
  })
})

describe('Supplier Ledger, one supplier', () => {
  const go = async () => { open(SupplierLedgerReport, `?supplier=${S1}`); await waitFor(() => expect(screen.getByText('ZZ-L1')).toBeTruthy()) }
  it('runs from opening to closing, with the payment reference and the missing rate in words', async () => {
    await go()
    expect(screen.getByText('Opening balance').closest('tr')!.textContent).toContain('₹0.00')
    expect(screen.getByText('Closing balance').closest('tr')!.textContent).toContain('₹2,50,000.00')
    expect(rowOf('ZZUTR9').textContent).toContain('RTGS')
    expect(rowOf('ZZ-L1').textContent).toContain('Recover ₹20,000.00')
    expect(rowOf('ZZ-L1').textContent).toContain('Not set')
    expect(rowOf('ZZ-L4').textContent).toContain('No agreed rate')
    expect(screen.getByText(/bills you choose first, then the oldest/)).toBeTruthy()
  })
  it('records a payment for the chosen bill, once', async () => {
    await go()
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    const box = await screen.findByRole('dialog')
    fireEvent.click(await within(box).findByRole('checkbox', { name: /ZZ-L1/ }))
    expect((within(box).getByLabelText('Amount paid (₹)') as HTMLInputElement).value).toBe('400000')
    expect(within(box).queryByRole('checkbox', { name: /ZZ-L4/ })).toBeNull()
    fireEvent.click(within(box).getByRole('button', { name: 'Record payment' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls('record_supplier_payment')).toHaveLength(1)
    expect(calls('record_supplier_payment')[0]).toMatchObject({ p_party_id: S1, p_amount: 400000, p_paid_on: today, p_mode: 'RTGS', p_bill_ids: ['b1'] })
    expect(writes).toEqual([])
  })
  it('says before saving when part of the money will be an advance', async () => {
    await go()
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    const box = await screen.findByRole('dialog')
    await within(box).findByRole('checkbox', { name: /ZZ-L1/ })
    fireEvent.change(within(box).getByLabelText('Amount paid (₹)'), { target: { value: '450000' } })
    expect(within(box).getByText(/₹50,000.00 is more than is owed/)).toBeTruthy()
  })
  it('keeps the form open and shows the reason when the database refuses', async () => {
    h.errors.record_supplier_payment = { code: '23514', message: 'A chosen bill is already covered by other payments.' }
    await go()
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    const box = await screen.findByRole('dialog')
    await within(box).findByRole('checkbox', { name: /ZZ-L1/ })
    fireEvent.change(within(box).getByLabelText('Amount paid (₹)'), { target: { value: '10' } })
    fireEvent.click(within(box).getByRole('button', { name: 'Record payment' }))
    expect((await within(box).findByRole('alert')).textContent).toBe('A chosen bill is already covered by other payments.')
  })
  it('reverses only with a reason', async () => {
    await go()
    fireEvent.click(screen.getByRole('button', { name: /^Reverse/ }))
    const box = await screen.findByRole('dialog')
    fireEvent.click(within(box).getByRole('button', { name: 'Confirm reversal' }))
    expect(within(box).getByRole('alert').textContent).toBe('Enter a reason.')
    expect(calls('reverse_supplier_payment')).toHaveLength(0)
    fireEvent.change(within(box).getByLabelText('Reason'), { target: { value: 'typed twice' } })
    fireEvent.click(within(box).getByRole('button', { name: 'Confirm reversal' }))
    await waitFor(() => expect(calls('reverse_supplier_payment')[0]).toMatchObject({ p_payment_id: 'pay1', p_reason: 'typed twice' }))
  })
  it('the export keeps the type reason and leaves no figure for a missing rate', () => {
    const rows = supplierLedgerCsv(ledger as unknown as SupplierLedger)
    expect(rows[1]).toMatchObject({ bill_type: 'Not set (Type blank)', adds: 400000, balance: 400000 })
    expect(rows[2]).toMatchObject({ adds: 'Not available', agreed_rate: 'Not available' })
  })
})

describe('Transport Payments', () => {
  it('shows each transporter, and older money apart', async () => {
    open(TransportPaymentsReport)
    await waitFor(() => expect(rowOf('ZZSEED Roadways')).toBeTruthy())
    const t = rowOf('ZZSEED Roadways').textContent!
    for (const x of ['15.000', '₹533.33', '₹8,000.00', '₹200.00', '₹100.00', '₹300.00', '₹1,000.00', '₹7,000.00', '₹2,500.00 from before', '₹3,000.00', '₹4,000.00', '40 days']) expect(t).toContain(x)
  })
  it('never drops trips without freight or transporter', async () => {
    open(TransportPaymentsReport)
    expect((await screen.findByText(/no freight entered/)).textContent).toMatch(/4 trips \(33.000 MT\)/)
    expect(screen.getByText(/no transporter/).textContent).toMatch(/1 trip .*₹1,000.00/)
    fireEvent.click(screen.getByRole('button', { name: 'Show these trips' }))
    await waitFor(() => expect(calls('get_transport_trip_ledger')[0]).toMatchObject({ p_transporter_id: null }))
    await waitFor(() => expect(rowOf('ZZ-T2').textContent).toContain('No freight entered'))
  })
  it('while no trip has freight, the cards say so instead of 0', async () => {
    put('rpc:get_transport_payment_summary', { ...transport, rows: [], totals: { ...transport.totals, transporters: 0, trips: 0, mt: 0, freight: 0, hamali: 0, weighment: 0, trip_advance: 0, paid: 0, open_balance: 0, older_open: 0 } })
    const { container } = open(TransportPaymentsReport)
    await screen.findByText('Pending', { selector: 'p' })
    expect(container.textContent).not.toContain('₹0.00')
    expect(screen.getByText('Pending', { selector: 'p' }).parentElement!.textContent).toContain('Not available')
  })
  it('one transporter: missing freight is not 0, and a trip somebody else pays carries no money', async () => {
    open(TransportPaymentsReport, `?transporter=${T1}`)
    await waitFor(() => expect(rowOf('ZZ-T1')).toBeTruthy())
    expect(rowOf('ZZ-T1').textContent).toContain('₹500.00 per MT')
    expect(rowOf('ZZ-T1').textContent).toContain('₹4,000.00')
    expect(rowOf('ZZ-T2').textContent).toContain('Not available until freight is entered')
    expect(rowOf('ZZ-T2').textContent).not.toContain('₹')
    expect(rowOf('ZZ-T3').textContent).toContain('Supplier pays')
    expect(rowOf('ZZ-T3').textContent).not.toContain('₹')
  })
  it('saves freight with the worked-out total on screen', async () => {
    open(TransportPaymentsReport, `?transporter=${T1}`)
    await waitFor(() => expect(rowOf('ZZ-T2')).toBeTruthy())
    fireEvent.click(within(rowOf('ZZ-T2')).getByRole('button', { name: /Enter freight/ }))
    const box = await screen.findByRole('dialog')
    fireEvent.change(within(box).getByLabelText('Rate (₹ per MT)'), { target: { value: '512.5' } })
    fireEvent.change(within(box).getByLabelText('Hamali (₹)'), { target: { value: '100' } })
    expect(box.textContent).toContain('₹5,225.00')
    fireEvent.click(within(box).getByRole('button', { name: 'Save freight' }))
    await waitFor(() => expect(calls('save_trip_freight')[0]).toMatchObject({ p_trip_id: 't2', p_payer: 'US', p_basis: 'PER_MT', p_rate: 512.5, p_hamali: 100, p_weighment: 0, p_advance: 0 }))
  })
  it('sends no money when somebody else pays', async () => {
    open(TransportPaymentsReport, `?transporter=${T1}`)
    await waitFor(() => expect(rowOf('ZZ-T2')).toBeTruthy())
    fireEvent.click(within(rowOf('ZZ-T2')).getByRole('button', { name: /Enter freight/ }))
    const box = await screen.findByRole('dialog')
    fireEvent.change(within(box).getByLabelText('Hamali (₹)'), { target: { value: '100' } })
    fireEvent.change(within(box).getByLabelText('Who pays the freight'), { target: { value: 'CUSTOMER' } })
    fireEvent.click(within(box).getByRole('button', { name: 'Save freight' }))
    await waitFor(() => expect(calls('save_trip_freight')[0]).toMatchObject({ p_payer: 'CUSTOMER', p_basis: null, p_rate: null, p_hamali: 0, p_weighment: 0, p_advance: 0 }))
  })
  it('editing freight keeps the note already on it', async () => {
    put('trip_freight', [{ note: 'ZZ keep me' }])
    open(TransportPaymentsReport, `?transporter=${T1}`)
    await waitFor(() => expect(rowOf('ZZ-T1')).toBeTruthy())
    fireEvent.click(within(rowOf('ZZ-T1')).getByRole('button', { name: /Edit freight/ }))
    const box = await screen.findByRole('dialog')
    await waitFor(() => expect((within(box).getByLabelText('Note (optional)') as HTMLInputElement).value).toBe('ZZ keep me'))
    fireEvent.click(within(box).getByRole('button', { name: 'Save freight' }))
    await waitFor(() => expect(calls('save_trip_freight')[0]).toMatchObject({ p_note: 'ZZ keep me', p_rate: 500 }))
  })
  it('freight sums match the database rule: rate x MT rounded, plus charges, less the advance', () => {
    expect(freightFigures({ basis: 'PER_MT', rate: 33.33, hamali: 10, weighment: 5, advance: 2 }, 12.345)).toEqual({ freight: 411.46, owed: 424.46 })
    expect(freightFigures({ basis: 'PER_TRIP', rate: 3000, hamali: 0, weighment: 0, advance: 0 }, 12.345)).toEqual({ freight: 3000, owed: 3000 })
  })
  it('the printed statement holds only trips we pay for, and counts the rest', () => {
    const s = statementLines(tripLedger as unknown as TripLedger)
    expect(s.trips.map((r) => r[1])).toEqual(['ZZ-T1'])
    expect(s.notes.join(' ')).toMatch(/1 trip has no freight entered/)
    expect(JSON.stringify(s)).not.toContain('₹') // the PDF font has no rupee sign
    expect((tripLedger.trips as unknown as TripRow[]).length).toBe(3)
  })
})

/*
 * On a laptop the lesser columns are stacked into one cell. What is hidden there must be readable in the stack, and the
 * amount, paid and balance columns are never among the hidden ones. Widths are measured in the browser, not here.
 */
describe('laptop width', () => {
  const hiddenOnLaptop = (e: Element) => /max-width:1799px\)\]:hidden/.test(e.className)
  const onlyOnLaptop = (e: Element) => /max-width:1799px\)\]:table-cell/.test(e.className)
  it.each([
    ['all suppliers', '', SupplierLedgerReport, ['Invoice value', 'Agreed value', 'Paid', 'Net payable'], ['0–15 days', '16–30 days', 'Over 30 days', 'Oldest unpaid']],
    ['all transporters', '', TransportPaymentsReport, ['Freight', 'Paid', 'Pending'], ['0–15 days', '16–30 days', 'Over 30 days', 'Oldest unpaid']],
    ['one transporter', `?transporter=${T1}`, TransportPaymentsReport, ['Freight', 'Paid', 'Balance'], ['Status', 'Hamali', 'Weighment', 'Advance']],
  ] as const)('%s', async (_name, search, Page, kept, stacked) => {
    open(Page, search)
    await waitFor(() => expect(document.querySelector('table tbody td')).toBeTruthy())
    const table = document.querySelector('table')!
    const heads = [...table.tHead!.rows[0].cells]
    expect(heads.filter(hiddenOnLaptop).map((h) => h.textContent)).toEqual(stacked)
    for (const name of kept) expect(heads.some((h) => h.textContent === name && !hiddenOnLaptop(h) && !onlyOnLaptop(h))).toBe(true)
    for (const row of [...table.tBodies[0].rows]) {
      const shown = [...row.querySelectorAll('*')].filter(onlyOnLaptop).map((e) => e.textContent).join(' ')
      for (const cell of [...row.cells].filter(hiddenOnLaptop)) expect(shown, cell.textContent!).toContain(cell.textContent)
    }
  })
})

describe('Admin only', () => {
  const others: Role[] = ['manager', 'accountant', 'auditor', 'operator', 'viewer']
  it.each(others)('%s: neither page asks the database for anything', async (role) => {
    for (const page of [SupplierLedgerReport, TransportPaymentsReport]) { open(page, '', role); await new Promise((r) => setTimeout(r, 30)); cleanup() }
    expect(rpcCalls).toEqual([])
  })
  it('both addresses are behind the Admin guard', () => {
    const app = readFileSync('src/App.tsx', 'utf8')
    for (const p of ['supplier-ledger', 'transport-payments']) expect(app).toMatch(new RegExp(`path="/reports/${p}" element=\\{<ProtectedRoute allowedRoles=\\{\\['admin'\\]\\}>`))
  })
})
