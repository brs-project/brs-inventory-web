// @vitest-environment jsdom
/** Director Overview on the Admin dashboard. Made-up figures. */
import { createElement } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ALL_ROLES, seedMasterData, signInAs, type Role } from '../test/harness'
import { fixtures, resetStub, rpcCalls, writes } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'

const h = vi.hoisted(() => ({ errors: {} as Record<string, { code?: string; message: string }> }))
vi.mock('@/services/supabaseClient', async () => {
  const { stub } = await import('../test/supabaseStub')
  const client = { ...stub, rpc: (name: string, args?: unknown) => { const q = stub.rpc(name, args); return h.errors[name] ? Promise.resolve({ data: null, error: h.errors[name] }) : q } }
  return { default: client, supabase: client }
})

import { Dashboard } from '../pages/dashboard/Dashboard'
import { attentionLink, periodFromAddress, periodRange } from '@lib/directorOverview'
import { parseUrlState, toRpcFilters, toUrlParams } from '@lib/rateVariance'
import type { DirectorOverview } from '../types/directorOverview'

vi.setConfig({ testTimeout: 60_000 })

const S1 = '00000000-0000-4000-8000-0000000000d1'
const T1 = '00000000-0000-4000-8000-0000000000e1'
const att = (key: string, count: number, amount: number | null, mt = 1, no_value = 0) => ({ key, count, amount, mt, no_value })
const overview = {
  as_at: '2026-12-30T06:00:00Z', from: '2026-12-01', to: '2026-12-30',
  purchases: { bills: 4, mt: 21, invoice_value: 680000, no_invoice_rate: 1, agreed_value: 700000, no_agreed_rate: 1, agreed_without_invoice: 120000, invoice_without_agreed: 80000 },
  variance: { to_pay: 5000, to_recover: 20000, bills_compared: 2 },
  not_purchases: { bills: 1, to_pay: 10000, to_recover: 0 },
  paid: { suppliers: 193000, diff_paid: 5000, diff_received: 8000 },
  payable: { open_balance: 853000, open_bills: 3, advance: 30000, bills: 5, no_agreed_rate: 1 },
  freight: { trips: 1, pending: 3500, extra_paid: 0, no_transporter_trips: 1, no_transporter_amount: 2000, no_freight_trips: 1, no_freight_mt: 4 },
  aging: [{ bucket: '0-15', amount: 200000, bills: 1 }, { bucket: '16-30', amount: 388000, bills: 1 }, { bucket: '30+', amount: 265000, bills: 2 }],
  top_suppliers: [{ id: S1, name: 'ZZ Supplier One', amount: 853000, oldest_days: 49 }],
  top_transporters: [{ id: T1, name: 'ZZ Roadways', amount: 3500, oldest_days: 15 }],
  types: [
    { type: 'C', bills: 1, mt: 5, invoice_value: 200000, agreed_value: 200000, no_invoice_rate: 0, no_agreed_rate: 0 },
    { type: 'NC', bills: 1, mt: 4, invoice_value: null, agreed_value: 120000, no_invoice_rate: 1, no_agreed_rate: 0 },
    { type: 'NOT_SET', bills: 2, mt: 12, invoice_value: 480000, agreed_value: 380000, no_invoice_rate: 0, no_agreed_rate: 1 },
  ],
  trend: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].map((m, i) => ({ month: `${m}-01`, until: `${m}-28`, bills: i, invoice_value: i * 100000, agreed_value: i * 100000, paid: i * 50000, payable: i * 40000, no_agreed_rate: i === 5 ? 1 : 0 })),
  attention: [att('OVERDUE', 2, 265000), att('DIFF_TO_PAY', 1, 15000), att('DIFF_TO_RECOVER', 1, 12000), att('NO_AGREED_RATE', 1, 80000), att('MISMATCH', 1, 200000), att('NO_CONTRACT', 3, 620000, 9, 1), att('TYPE_NOT_SET', 3, 880000), att('TRIP_NO_FREIGHT', 1, null, 4), att('TRIP_NO_TRANSPORTER', 0, 0, 0), att('STOCK', 1, null, 5)],
  checks: [
    { key: 'STOCK', ok: false, left: 10, right: 15 }, { key: 'PAYABLE_AGING', ok: true, left: 853000, right: 853000 },
    { key: 'SUPPLIER_LEDGER', ok: true, left: 823000, right: 823000 }, { key: 'TRANSPORT_LEDGER', ok: true, left: 5500, right: 5500 },
  ],
} as DirectorOverview
const grade = { grade_id: 'g', grade_name: 'ZZ Grade', opening_mt: 0, opening_as_of: null, inward_mt: 10, out_mt: 0, adjustments_mt: 0, computed_mt: 10, system_mt: 15, difference_mt: 5, status: 'DIFFERENT', early_entries: 0, early_net_mt: 0, avg_cost: 41.5, stock_value: 415000 }
const stock = { as_at: '', rows: [grade, { ...grade, grade_id: 'g2', grade_name: 'ZZ Below', computed_mt: -2, stock_value: null }], totals: { opening_mt: 0, inward_mt: 10, out_mt: 0, adjustments_mt: 0, computed_mt: 8, system_mt: 15, not_matching: 1, below_zero: 1, with_early_entries: 0, stock_value: 415000, not_valued: 1 } }

const put = (name: string, v: unknown) => { fixtures[`rpc:${name}`] = v as unknown[] }
const OVERVIEW = 'get_director_financial_overview'
const asked = (name: string) => rpcCalls.filter((c) => c.name === name)
function Where() { const l = useLocation(); return createElement('output', { 'data-testid': 'where' }, l.pathname + l.search) }
function open(role: Role = 'admin', search = '') {
  signInAs(role)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } } })
  return render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, { initialEntries: [`/dashboard${search}`] }, createElement(Dashboard), createElement(Where))))
}
const box = async (name: string) => (await screen.findByRole('group', { name })) as HTMLElement
const href = (e: HTMLElement) => decodeURIComponent(e.getAttribute('href') ?? '')

beforeEach(() => { resetStub(); seedMasterData(); h.errors = {}; put(OVERVIEW, overview); put('get_stock_reconciliation', stock) })
afterEach(() => { cleanup(); expect(writes).toEqual([]) })
afterAll(() => expectNoNetwork(expect))

describe('Periods', () => {
  it.each([
    ['today', '2026-12-30', '2026-12-30', '2026-12-30'],
    ['week', '2026-12-30', '2026-12-28', '2026-12-30'],   // Monday
    ['week', '2026-12-27', '2026-12-21', '2026-12-27'],   // a Sunday belongs to the week before it
    ['mtd', '2026-12-30', '2026-12-01', '2026-12-30'],
    ['last', '2027-01-15', '2026-12-01', '2026-12-31'],   // over the new year
    ['last', '2028-03-31', '2028-02-01', '2028-02-29'],   // leap year
    ['fy', '2026-12-30', '2026-04-01', '2026-12-30'],
    ['fy', '2027-03-31', '2026-04-01', '2027-03-31'],
    ['fy', '2027-04-01', '2027-04-01', '2027-04-01'],
  ] as const)('%s on %s is %s to %s', (kind, today, from, to) => {
    expect(periodRange(kind, today)).toEqual({ from, to })
  })
  it('a broken address falls back to this month', () => {
    const get = (o: Record<string, string>) => (k: string) => o[k] ?? null
    const month = { kind: 'mtd', from: '2026-12-01', to: '2026-12-30' }
    const broken: Record<string, string>[] = [{}, { period: 'x' }, { period: 'custom' }, { period: 'custom', from: '2026-12-10', to: '2026-12-01' }, { period: 'custom', from: '2026-02-31', to: '2026-03-01' }, { period: 'custom', from: '2026-12-01', to: '2999-01-01' }]
    for (const bad of broken) expect(periodFromAddress(get(bad), '2026-12-30')).toEqual(month)
    expect(periodFromAddress(get({ period: 'custom', from: '2026-10-01', to: '2026-10-09' }), '2026-12-30')).toEqual({ kind: 'custom', from: '2026-10-01', to: '2026-10-09' })
  })
})

describe('Director Overview: who sees it', () => {
  it.each(ALL_ROLES.filter((r) => r !== 'admin'))('%s: nothing is asked for and nothing is shown', async (role) => {
    const { container } = open(role)
    await waitFor(() => expect(container.textContent).toContain('50.000'))
    expect(asked(OVERVIEW)).toHaveLength(0)
    expect(asked('get_stock_reconciliation')).toHaveLength(0)
    expect(container.textContent).not.toMatch(/₹|agreed|payable|freight|needs attention/i)
  })
  it('Admin: asks once, for this month', async () => {
    open()
    await box('Purchase Value')
    expect(asked(OVERVIEW)).toHaveLength(1)
    expect(Object.keys(asked(OVERVIEW)[0].args as object).sort()).toEqual(['p_from', 'p_to'])
    expect((asked(OVERVIEW)[0].args as { p_from: string }).p_from).toMatch(/-01$/)
  })
})

describe('Director Overview: the cards', () => {
  it('shows each figure, what is missing from it, and where it goes', async () => {
    open()
    const p = await box('Purchase Value')
    expect(p.textContent).toContain('₹6,80,000.00')
    expect(p.textContent).toContain('1 without an invoice rate')
    expect((await box('Agreed Value')).textContent).toContain('−₹15,000.00 against the invoices')
    expect((await box('Agreed Value')).textContent).toContain('1 without an agreed rate')
    const paid = (await box('Paid to Suppliers')).textContent!
    expect(paid).toContain('₹1,93,000.00')
    expect(paid).toContain('Rate difference: paid ₹5,000.00, received ₹8,000.00')
    const net = (await box('Net Supplier Payable')).textContent!
    expect(net).toContain('₹8,53,000.00')
    expect(net).toContain('Advance ₹30,000.00, not deducted')
    expect((await box('Freight Pending')).textContent).toContain('₹3,500.00')
    const v = (await box('Net Rate Variance')).textContent!
    expect(v).toContain('−₹15,000.00')
    expect(v).toContain('Recover −₹20,000.00 · Pay ₹5,000.00')
    expect(href(within(p).getByRole('link'))).toBe('/reports/rate-diff-qty?from=2026-12-01&to=2026-12-30')
    expect(href(within(await box('Net Supplier Payable')).getByRole('link'))).toBe('/reports/supplier-ledger?asOn=2026-12-30&open=1')
    expect(href(within(await box('Freight Pending')).getByRole('link'))).toBe('/reports/transport-payments?to=2026-12-30')
  })
  it('every card explains its formula, also to a screen reader', async () => {
    open()
    for (const n of ['Purchase Value', 'Agreed Value', 'Paid to Suppliers', 'Net Supplier Payable', 'Freight Pending', 'Net Rate Variance']) {
      const b = within(await box(n)).getByRole('button', { name: `How ${n} is worked out` })
      expect(document.getElementById(b.getAttribute('aria-describedby')!)!.textContent!.length).toBeGreaterThan(20)
    }
  })
  it('a figure nobody can work out says "Not available", never 0', async () => {
    put(OVERVIEW, { ...overview, purchases: { ...overview.purchases, invoice_value: null, agreed_value: null, no_invoice_rate: 4, no_agreed_rate: 4 }, variance: { to_pay: 0, to_recover: 0, bills_compared: 0 }, payable: { open_balance: 0, open_bills: 0, advance: 0, bills: 5, no_agreed_rate: 5 } })
    open()
    for (const n of ['Purchase Value', 'Agreed Value', 'Net Supplier Payable', 'Net Rate Variance']) {
      expect((await box(n)).textContent).toContain('Not available')
      expect((await box(n)).textContent).not.toContain('₹0.00')
    }
    expect((await box('Payable by age')).textContent).toContain('Not available')
    expect(within(await box('Six months')).getByRole('row', { name: /Dec 2026/ }).textContent).toContain('Not available')
  })
  it('a period without bills says so', async () => {
    put(OVERVIEW, { ...overview, purchases: { bills: 0, mt: 0, invoice_value: 0, no_invoice_rate: 0, agreed_value: 0, no_agreed_rate: 0, agreed_without_invoice: 0, invoice_without_agreed: 0 }, variance: { to_pay: 0, to_recover: 0, bills_compared: 0 } })
    open()
    expect((await box('Purchase Value')).textContent).toContain('No bills in this period')
    expect((await box('Net Rate Variance')).textContent).toContain('₹0.00')
  })
})

describe('Director Overview: the breakdowns', () => {
  it('aging groups have amount, bills and a link that keeps the plus sign', async () => {
    open()
    const a = await box('Payable by age')
    const old = within(a).getByRole('link', { name: /Over 30 days/ })
    expect(old.textContent).toContain('₹2,65,000.00')
    expect(old.textContent).toContain('2 bills')
    expect(new URLSearchParams(old.getAttribute('href')!.split('?')[1]).get('bucket')).toBe('30+')
  })
  it('the top lists open that supplier and that transporter', async () => {
    open()
    const s = within(await box('Top suppliers by payable')).getByRole('link', { name: /ZZ Supplier One/ })
    expect(s.textContent).toContain('49 days')
    expect(href(s)).toBe(`/reports/supplier-ledger?supplier=${S1}&asOn=2026-12-30`)
    expect(href(within(await box('Top transporters by freight')).getByRole('link', { name: /ZZ Roadways/ }))).toBe(`/reports/transport-payments?transporter=${T1}&to=2026-12-30`)
  })
  it('Not set is always shown, and a missing invoice value is not 0', async () => {
    open()
    const t = await box('Bill type')
    expect(within(t).getByRole('row', { name: /Not set/ }).textContent).toContain('12.000')
    const nc = within(t).getByRole('row', { name: /Without bill/ }).textContent!
    expect(nc).toContain('Not available')
    expect(nc).not.toContain('₹0.00')
    expect(href(within(t).getByRole('link', { name: /Not set/ }))).toContain('type=NOT_SET')
  })
  it('the six months can be read as a table', async () => {
    open()
    const t = await box('Six months')
    expect(within(t).getAllByRole('row')).toHaveLength(7)
    expect(within(t).getByRole('row', { name: /Dec 2026/ }).textContent).toContain('₹5,00,000.00')
    expect(t.textContent).toContain('1 bill has no agreed rate')
  })
  it('stock by grade has cost and value, with a reason where there is none', async () => {
    open()
    const t = await box('Stock value by grade')
    await waitFor(() => expect(within(t).getByRole('row', { name: /ZZ Grade/ }).textContent).toContain('₹4,15,000.00'))
    expect(within(t).getByRole('row', { name: /ZZ Grade/ }).textContent).toContain('₹41.50')
    expect(within(t).getByRole('row', { name: /ZZ Below/ }).textContent).toContain('Stock is below zero')
  })
})

describe('Director Overview: needs attention and the books', () => {
  it('each row has a count, the money at stake and a filtered report', async () => {
    open()
    const a = await box('Needs attention')
    const row = (n: RegExp) => within(a).getByRole('listitem', { name: n })
    expect(row(/Over 30 days unpaid/).textContent).toContain('₹2,65,000.00')
    expect(row(/no contract/i).textContent).toContain('1 of them has no rate')
    expect(row(/without freight/i).textContent).toContain('Not available')
    expect(row(/Stock/).textContent).toContain('5.000 MT')
    expect(within(a).queryByRole('listitem', { name: /without a transporter/i })).toBeNull()
    expect(a.textContent).toContain('Clear: trips without a transporter')
    expect(within(a).getAllByRole('link')).toHaveLength(9)
    // These two open a report that cannot filter by direction, so the row says what it opens.
    expect(row(/to pay/).textContent).toContain('Opens all pending bills, these first')
    expect(a.textContent).toContain('also lists customer and dispatch bills')
  })
  it('the links carry the filters, and cover bills of any age', () => {
    const at = (k: Parameters<typeof attentionLink>[0]) => decodeURIComponent(attentionLink(k, '2026-12-30'))
    expect(at('MISMATCH')).toBe('/reports/rate-diff-qty?from=2000-01-01&to=2026-12-30&contract=MISMATCH')
    expect(at('NO_CONTRACT')).toContain('contract=NO_CONTRACT')
    expect(at('TYPE_NOT_SET')).toContain('type=NOT_SET')
    expect(at('DIFF_TO_RECOVER')).toContain('status=Pending&sort=variance_amount&dir=asc')
    expect(at('TRIP_NO_FREIGHT')).toBe('/reports/transport-payments?to=2026-12-30&view=missing')
    expect(at('STOCK')).toBe('/reports/stock-reconciliation?only=check')
  })
  it('a red check opens with both sides and the difference; green ones stay closed', async () => {
    open()
    const b = await box('Books check')
    expect(b.textContent).toContain('1 of 4 does not agree')
    const all = [...b.querySelectorAll('details')]
    expect(all.map((d) => d.open)).toEqual([true, false, false, false])
    expect(all[0].textContent).toContain('10.000 MT')
    expect(all[0].textContent).toContain('+5.000 MT')
  })
  it('all green', async () => {
    put(OVERVIEW, { ...overview, attention: overview.attention.map((x) => ({ ...x, count: 0, amount: 0 })), checks: overview.checks.map((c) => ({ ...c, ok: true })) })
    open()
    expect((await box('Books check')).textContent).toContain('All 4 agree')
    expect((await box('Needs attention')).textContent).toContain('Nothing needs attention')
  })
})

describe('Director Overview: loading, errors and the period', () => {
  it('changing the period asks again and stays in the address', async () => {
    open()
    await box('Purchase Value')
    fireEvent.click(screen.getByRole('button', { name: 'Last month' }))
    await waitFor(() => expect(asked(OVERVIEW)).toHaveLength(2))
    expect(screen.getByTestId('where').textContent).toBe('/dashboard?period=last')
    expect(screen.getByRole('button', { name: 'Last month' }).getAttribute('aria-pressed')).toBe('true')
  })
  it('before the database update is run it says so, and the other cards still work', async () => {
    h.errors[OVERVIEW] = { code: 'PGRST202', message: 'Could not find the function' }
    const { container } = open()
    expect((await screen.findAllByText(/database update that has not been run yet/)).length).toBe(1)
    await waitFor(() => expect(container.textContent).toContain('50.000'))
    expect(screen.queryByRole('group', { name: 'Purchase Value' })).toBeNull()
  })
  it('a failed load can be tried again', async () => {
    h.errors[OVERVIEW] = { message: 'offline' }
    open()
    const again = await screen.findByRole('button', { name: 'Retry' })
    h.errors = {}
    fireEvent.click(again)
    await box('Purchase Value')
  })
})

describe('Rate Variance: one kind of contract', () => {
  it('a link can ask for mismatch or no contract, and it reaches the database', () => {
    const d = { dateFrom: '2026-12-01', dateTo: '2026-12-30' }
    const s = parseUrlState(new URLSearchParams('contract=MISMATCH'), d)
    expect(toRpcFilters(s.filters).contract_status).toBe('MISMATCH')
    expect(toUrlParams(s, d).toString()).toBe('contract=MISMATCH')
    expect(toRpcFilters(parseUrlState(new URLSearchParams('contract=MATCHED'), d).filters).contract_status).toBeUndefined()
  })
})
