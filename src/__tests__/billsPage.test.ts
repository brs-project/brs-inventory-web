// @vitest-environment jsdom
/** The Bills page, in place of Billing and All bills. Opened in the real app where the address matters. No network. */
import { createElement } from 'react'
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ALL_ROLES, IDS, renderApp, seedMasterData, signInAs, type Role } from '../test/harness'
import { fixtures, resetStub, rpcCalls, stub, writes, writesTo } from '../test/supabaseStub'
import { useAuthStore } from '@store/authStore'
import { useDashboard } from '@hooks/useDashboard'
import { getBillCSVData } from '@lib/reportConfigs'
import { billState, isOpenBill } from '@lib/billStatus'
import { fetchBillSettlements } from '@/services/billingService'
import { ViewBills } from '../pages/billing/ViewBills'
import App from '../App'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

const MONEY_ROLES: Role[] = ['admin', 'manager', 'accountant', 'auditor']
const EDITORS: Role[] = ['admin', 'manager', 'accountant']
/** kg, invoice rate, agreed rate, paid, status */
const BILLS = {
  PENDING: [12345, 33.33, 35.35, 0, 'pending'],
  PART: [10000, 34, 36, 5000, 'partial'],
  RECOVER: [10000, 36, 35, 0, 'pending'],
  'NO-INVOICE': [9000, null, 35, 0, 'pending'],
  'NO-CHECK': [8000, 34, null, 0, 'pending'],
  'NO-RATES': [7000, null, null, 0, 'pending'],
  EQUAL: [6000, 35, 35, 0, 'pending'],
  PAID: [5000, 34, 36, 10000, 'paid'],
} as const
type Name = keyof typeof BILLS
const NAMES = Object.keys(BILLS) as Name[]
const OPEN = NAMES.filter((n) => n !== 'EQUAL' && n !== 'PAID')
const MISSING = 'Needs agreed rate'
const CHECK = 'Needs Admin check'

/** The database's own answers. Only Admin's has an agreed rate, a difference or a signed amount. */
function seedBills() {
  const rows = NAMES.map((n) => {
    const [kg, inv, agreed, paid, status] = BILLS[n]
    const signed = inv !== null && agreed !== null ? Math.round((agreed - inv) * kg * 100) / 100 : null
    const safe = { id: n, dispatch_id: null, party_id: IDS.party, bill_date: '2026-11-02', quantity_mt: kg / 1000, quantity_kg: kg, bill_rate: inv, payment_status: status, bank_utr: `UTR-${n}`, payment_mode: null, notes: null, settled_at: null, settled_by: null, created_at: null, quality_grade_id: IDS.grade, lorry_no: `L-${n}`, amount_paid: paid }
    return { safe, agreed, signed, paid }
  })
  fixtures['rpc:get_bill_settlements_admin'] = rows.map((r) => ({ ...r.safe, actual_rate: r.agreed, rate_diff: r.signed === null ? null : Number((r.agreed! - r.safe.bill_rate!).toFixed(2)), rtgs_amount: r.signed, parties: { id: IDS.party, name: 'ZZSEED Metals', code: 'ZZS1' }, quality_grades: { id: IDS.grade, name: 'ZZSEED-HMS1' } }))
  fixtures['rpc:get_bill_settlements_billing'] = rows.map((r) => ({ ...r.safe, party_name: 'ZZSEED Metals', party_code: 'ZZS1', quality_name: 'ZZSEED-HMS1' }))
  fixtures['rpc:get_bill_balances'] = rows.map((r) => ({ bill_id: r.safe.id, owed: r.signed === null ? null : Math.abs(r.signed), amount_left: r.signed === null ? null : Math.max(0, Math.abs(r.signed) - r.paid), direction: r.signed === null ? null : r.signed < 0 ? 'RECEIVE' : 'PAY' }))
  fixtures['rpc:get_unbilled_tickets'] = [{ id: 't1', transaction_date: '2026-12-01', invoice_no: 'WB-1', party_name: 'ZZSEED Metals', grade_name: 'HMS', lorry_number: 'L-WAIT', weight_mt: 4, may_be_billed: false }]
}
const rowOf = (n: Name) => [...document.querySelectorAll('tbody tr')].find((r) => r.textContent!.includes(`L-${n}`)) as HTMLElement
const shown = () => NAMES.filter((n) => rowOf(n))
const tab = (name: RegExp) => screen.getByRole('tab', { name })
const openBills = async (role: Role, all = false) => {
  renderApp(createElement(ViewBills), role)
  await waitFor(() => expect(rowOf('PENDING')).toBeTruthy())
  if (all) fireEvent.click(tab(/^All/))
}
const openApp = (role: Role, path: string) => {
  window.history.pushState({}, '', path)
  signInAs(role)
  useAuthStore.setState((s) => ({ user: s.user && { ...s.user, is_active: true } }))
  render(createElement(App))
}
const address = () => window.location.pathname + window.location.search

beforeEach(() => {
  resetStub(); seedMasterData(); seedBills()
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('tabs and Status filter', () => {
  it.each(MONEY_ROLES)('%s: Open is first and has everything not fully paid; All has the rest too', async (role) => {
    await openBills(role)
    expect(tab(/^Open/).getAttribute('aria-selected')).toBe('true')
    expect(shown()).toEqual(OPEN)
    expect([tab(/^Open/).textContent, tab(/^All/).textContent]).toEqual(['Open (6)', 'All (8)'])
    fireEvent.click(tab(/^All/))
    expect(shown()).toEqual(NAMES)
  })
  it('the Status filter narrows the list, offers only what the tab can hold, and is cleared by changing tab', async () => {
    await openBills('admin')
    const filter = () => screen.getByLabelText('Status') as HTMLSelectElement
    const options = () => [...filter().options].map((o) => o.text)
    expect(options()).toEqual(['Any status', 'Needs invoice rate', MISSING, 'Pending', 'Part paid'])
    fireEvent.change(filter(), { target: { value: 'part' } })
    expect(shown()).toEqual(['PART'])
    fireEvent.click(tab(/^All/))
    expect(shown()).toEqual(NAMES)
    expect(options()).toEqual(['Any status', 'Needs invoice rate', MISSING, 'Pending', 'Part paid', 'Settled', 'Nothing to pay'])
    fireEvent.change(filter(), { target: { value: 'nothing' } })
    expect(shown()).toEqual(['EQUAL'])
  })
  it.each([['zzseed-hms1', NAMES.length - 2], ['L-PART', 1], ['UTR-RECOVER', 1], ['bill-pending', 1], ['ZZS1', NAMES.length - 2]])('search finds "%s"', async (q, n) => {
    await openBills('manager')
    fireEvent.change(screen.getByPlaceholderText(/^Search/), { target: { value: q } })
    expect(shown()).toHaveLength(n)
  })
})

describe('1 and 2: the one main button', () => {
  const main = (n: Name) => within(rowOf(n)).getAllByRole('button').map((b) => b.textContent!.trim()).filter(Boolean)
  it.each(EDITORS)('%s: Record payment where there is an amount, Add rate where this role has the missing rate', async (role) => {
    await openBills(role, true)
    const rate = (own: boolean) => (own ? ['Add rate'] : [])
    const want: Record<Name, string[]> = {
      PENDING: ['Record payment'], PART: ['Record payment'], RECOVER: ['Record payment'], EQUAL: [], PAID: [],
      'NO-INVOICE': rate(true), 'NO-RATES': rate(true), 'NO-CHECK': rate(role === 'admin'),
    }
    for (const n of NAMES) expect([n, main(n)]).toEqual([n, want[n]])
    expect(document.body.textContent).not.toContain('Mark settled')
  })
  it('auditor: only View details', async () => {
    await openBills('auditor', true)
    for (const n of NAMES) expect([n, main(n)]).toEqual([n, []])
    fireEvent.click(within(rowOf('PENDING')).getByRole('button', { name: 'More actions' }))
    expect(screen.getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['View details'])
    expect(screen.queryByRole('button', { name: 'Add bill' })).toBeNull()
  })
  it('Record payment opens with the full amount left, to the paise', async () => {
    fixtures['rpc:get_bill_payments'] = { owed: 24936.9, paid: 0, left: 24936.9, earlier: 0, direction: 'PAY', status: 'pending', blocked: null, entries: [] } as never
    await openBills('manager')
    fireEvent.click(within(rowOf('PENDING')).getByRole('button', { name: 'Record payment' }))
    await waitFor(() => expect((screen.getByLabelText(/^Amount paid/) as HTMLInputElement).value).toBe('24936.90'))
    expect(writes).toEqual([])
  })
  it('Add rate, Manager: only the invoice rate, no payment button, and only that rate is saved', async () => {
    await openBills('manager')
    fireEvent.click(within(rowOf('NO-INVOICE')).getByRole('button', { name: 'Add rate' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add rate' })
    expect(within(dialog).queryByRole('button', { name: 'Record payment' })).toBeNull()
    expect(dialog.textContent).not.toMatch(/agreed/i)
    fireEvent.change(within(dialog).getByLabelText(/^Invoice rate/), { target: { value: '34.5' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rates' }))
    await waitFor(() => expect(writesTo('bill_settlements', 'update').map((w) => w.payload)).toEqual([{ bill_rate: 34.5, notes: null }]))
  })
  it('Add rate, Admin: the agreed rate can be entered', async () => {
    await openBills('admin')
    fireEvent.click(within(rowOf('NO-CHECK')).getByRole('button', { name: 'Add rate' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add rate' })
    fireEvent.change(within(dialog).getByLabelText(/^Agreed rate/), { target: { value: '36' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rates' }))
    await waitFor(() => expect(writesTo('bill_settlements', 'update').map((w) => w.payload)).toEqual([{ bill_rate: 34, actual_rate: 36, notes: null }]))
  })
})

describe('3: a missing agreed rate', () => {
  it('Admin is told what is missing', async () => {
    await openBills('admin')
    expect(rowOf('NO-CHECK').textContent).toContain(MISSING)
    expect(document.body.textContent).not.toContain(CHECK)
  })
  it.each(['manager', 'accountant', 'auditor'] as Role[])('%s: "Needs Admin check" everywhere, and no word of the agreed rate', async (role) => {
    await openBills(role, true)
    expect(rowOf('NO-CHECK').textContent).toContain(CHECK)
    expect(rowOf('NO-RATES').textContent).toContain('Needs invoice rate')
    expect([...(screen.getByLabelText('Status') as HTMLSelectElement).options].map((o) => o.text)).toContain(CHECK)
    fireEvent.click(rowOf('NO-CHECK').querySelector('td')!)
    expect((await screen.findByRole('dialog', { name: /^BILL-/ })).textContent).toContain(CHECK)
    expect(document.body.textContent).not.toMatch(/agreed|not rated|not available|sauda|difference \(/i)
    const bills = await fetchBillSettlements()
    expect(JSON.stringify(getBillCSVData(bills, false))).not.toMatch(/agreed|not rated|not available|actual_rate|rate_difference|rtgs_amount/i)
    expect(rpcCalls.map((c) => c.name)).not.toContain('get_bill_settlements_admin')
  })
  it('when the amounts could not be read, nothing is claimed about the rate', async () => {
    fixtures['rpc:get_bill_balances'] = []
    await openBills('manager')
    for (const n of OPEN) expect(rowOf(n).textContent).not.toContain(CHECK)
    expect(rowOf('PENDING').textContent).toContain('Pending')
  })
})

describe('4: amounts to the paise', () => {
  it('Admin: what is left', async () => {
    await openBills('admin')
    expect(rowOf('PENDING').textContent).toContain('24,936.90')
    expect(screen.getByTestId('billing-totals').textContent).toContain('To pay ₹39,936.90')
  })
  it.each(MONEY_ROLES)('%s: bills with no amount are named beside the totals', async (role) => {
    await openBills(role)
    const foot = screen.getByTestId('billing-totals').textContent
    if (role === 'admin') expect(foot).toContain('1 not rated, ₹2,72,000.00 at invoice rate · 2 without an invoice rate, left out')
    else expect(foot).toContain('1 needs Admin check · 2 without an invoice rate, left out')
  })
  it.each(['manager', 'accountant', 'auditor'] as Role[])('%s: the invoice amount is not rounded to the rupee, in the list, the total and the CSV', async (role) => {
    await openBills(role)
    expect(rowOf('PENDING').textContent).toContain('4,11,458.85')
    expect(screen.getByTestId('billing-totals').textContent).toContain('13,83,458.85')
    const csv = getBillCSVData(await fetchBillSettlements(), false)
    expect(csv.headers.map((h) => h.label)).toContain('Invoice amount')
    expect(csv.data.find((r) => r.lorry_number === 'L-PENDING')).toMatchObject({ invoice_amount: 411458.85 })
    expect(csv.data.find((r) => r.lorry_number === 'L-NO-INVOICE')).toMatchObject({ invoice_amount: '—' })
  })
})

describe('5: nothing to pay, and the Dashboard', () => {
  it.each(MONEY_ROLES)('%s: equal rates are only in All, and the Dashboard count is the Open count', async (role) => {
    await openBills(role)
    expect(rowOf('EQUAL')).toBeUndefined()
    fireEvent.click(tab(/^All/))
    expect(rowOf('EQUAL').textContent).toContain('Nothing to pay')
    const open = tab(/^Open/).textContent
    const { result } = renderHook(() => useDashboard(), { wrapper: ({ children }) => createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, children) })
    await waitFor(() => expect(result.current.data.kpis.pendingBills).not.toBeNull())
    expect(`Open (${result.current.data.kpis.pendingBills})`).toBe(open)
  })
  it.each(['operator', 'viewer'] as Role[])('%s: the Dashboard does not ask for bills', async (role) => {
    signInAs(role)
    const { result } = renderHook(() => useDashboard(), { wrapper: ({ children }) => createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, children) })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(rpcCalls.map((c) => c.name).filter((n) => /bill/.test(n))).toEqual([])
  })
  it('bills that cannot be read are "Not available" on the Dashboard, never 0', async () => {
    const real = stub.rpc
    vi.spyOn(stub, 'rpc').mockImplementation((name: string, args?: unknown) => (name === 'get_bill_settlements_billing' ? Promise.resolve({ data: null, error: { message: 'offline' } }) as never : real(name, args)))
    openApp('manager', '/dashboard')
    const card = (await screen.findByText('Pending Bills', {}, { timeout: 10_000 })).closest('a, div[class*="rounded"]')!
    await waitFor(() => expect(card.textContent).toContain('Not available'), { timeout: 10_000 })
  })
  it('more than 1,000 bills are all read, for the list, the count and the amounts', async () => {
    const one = fixtures['rpc:get_bill_settlements_billing'][0] as Record<string, unknown>
    const all = Array.from({ length: 1203 }, (_, i) => ({ ...one, id: `B${i}` }))
    const balances = all.map((b) => ({ bill_id: b.id, owed: 10, amount_left: 10, direction: 'PAY' }))
    signInAs('manager')
    vi.spyOn(stub, 'rpc').mockImplementation((name: string) => {
      const rows = name === 'get_bill_balances' ? balances : all
      const q = { from: 0, order: () => q, range: (from: number) => { q.from = from; return q }, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows.slice(q.from, q.from + 1000), error: null }).then(ok) }
      return q as never
    })
    const bills = await fetchBillSettlements()
    expect(new Set(bills.map((b) => b.id)).size).toBe(1203)
    expect(bills.every((b) => b.balance?.left === 10)).toBe(true)
  })
  it('a paid bill is never open, whatever its rates are', async () => {
    signInAs('admin')
    const paid = (await fetchBillSettlements()).find((b) => b.id === 'PAID')!
    for (const b of [paid, { ...paid, actual_rate: null, rate_difference: null, billing_type: 'unrated' as const }]) {
      expect(billState(b, true)).toBe('settled')
      expect(isOpenBill(b, true)).toBe(false)
    }
  })
})

describe('6: loads waiting for a bill', () => {
  it.each(MONEY_ROLES)('%s', async (role) => {
    await openBills(role)
    fireEvent.click(await screen.findByRole('button', { name: /1 load waiting for a bill/ }))
    expect(screen.getByText('L-WAIT')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Create bill' }) !== null).toBe(role !== 'auditor')
    expect(screen.queryByLabelText(/^Invoice rate/) !== null).toBe(role !== 'auditor')
  })
})

describe('one Export button', () => {
  it.each(MONEY_ROLES)('%s', async (role) => {
    await openBills(role)
    fireEvent.click(screen.getByRole('button', { name: 'Export' }))
    const items = screen.getAllByRole('menuitem').map((b) => b.textContent)
    expect(items.map((t) => /^Export (CSV|unpaid for bank)/.exec(t!)?.[0])).toEqual(role === 'auditor' ? ['Export CSV'] : ['Export CSV', 'Export unpaid for bank'])
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menuitem')).toBeNull()
  })
})

describe('addresses, in the real app', () => {
  it.each([['/inventory?tab=bills', '/bills', /^Open/], ['/billing/list', '/bills?tab=all', /^All/], ['/billing/sheet', '/bills?tab=all', /^All/]] as const)('the old address %s opens %s', async (old, now, selected) => {
    openApp('accountant', old)
    await waitFor(() => expect(tab(selected).getAttribute('aria-selected')).toBe('true'), { timeout: 10_000 })
    expect(address()).toBe(now)
  })
  it('the menu has one item, and Operations keeps Inward and Dispatch only', async () => {
    openApp('admin', '/inventory?tab=dispatch')
    await waitFor(() => expect(screen.getAllByRole('tab').map((t) => t.textContent!.split(' ')[0])).toEqual(['Inward', 'Dispatch']), { timeout: 10_000 })
    expect(screen.getAllByRole('link').map((a) => a.textContent!.trim()).filter((t) => /^(Bills|Billing|All bills)$/.test(t))).toEqual(['Bills'])
  })
  it.each(ALL_ROLES.filter((r) => !MONEY_ROLES.includes(r)))('%s: the page and the old addresses show no bills and ask for none', async (role) => {
    for (const path of ['/bills', '/billing/list', '/billing/sheet']) {
      openApp(role, path)
      expect(await screen.findByText('You do not have access to this page', {}, { timeout: 10_000 })).toBeTruthy()
      cleanup()
    }
    openApp(role, '/inventory?tab=bills')
    await waitFor(() => expect(tab(/^Inward/).getAttribute('aria-selected')).toBe('true'), { timeout: 10_000 })
    expect(rpcCalls.map((c) => c.name).filter((n) => /bill/.test(n))).toEqual([])
  })
})
