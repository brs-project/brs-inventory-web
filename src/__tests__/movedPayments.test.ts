// @vitest-environment jsdom
/** Supplier Ledger: money that moved off a bill, or became an advance. Which bill, how much, why, which day, and Reverse. Made-up figures, no network. */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { seedMasterData, signInAs, type Role } from '../test/harness'
import { fixtures, resetStub, rpcCalls } from '../test/supabaseStub'
import { SupplierLedgerReport } from '../pages/reports/SupplierLedgerReport'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

const S1 = '00000000-0000-4000-8000-0000000000a1'
const P1 = '00000000-0000-4000-8000-0000000000b1'
const P2 = '00000000-0000-4000-8000-0000000000b2'
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const pay = (id: string, amount: number) => ({ id, date: '2026-12-05', amount, payment_mode: 'RTGS', utr: `UTR-${amount}` })
const moved = (o: Record<string, unknown>) => ({ bill_id: 'b1', bill_date: '2026-11-20', lorry_no: 'ZZ-L1', amount: 20000, reason: 'AGREED_RATE', on_day: '2026-12-10', payments: [pay(P1, 400000)], ...o })
const ledger = (list?: unknown[]) => ({ party: { id: S1, code: 'ZZ1', name: 'ZZ Metals', city: 'Pune' }, from: null, to: today, opening: 0, closing: -20000, open_balance: 0, advance: 20000, no_agreed_rate: 0, no_rate: 0, at_invoice: 0, entries: [], ...(list ? { moved: list } : {}) })
const show = async (list?: unknown[], role: Role = 'admin') => {
  fixtures['rpc:get_supplier_ledger'] = ledger(list) as never
  signInAs(role)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } } })
  render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, { initialEntries: [`/x?supplier=${S1}`] }, createElement(SupplierLedgerReport))))
  if (role === 'admin') await screen.findByText('Closing balance')
}
const section = () => screen.getByRole('region', { name: 'Payments moved off a bill' })

beforeEach(() => { resetStub(); seedMasterData() })
afterEach(() => cleanup())

it('names the bill, the amount, the reason and the day', async () => {
  await show([moved({})])
  const t = within(section()).getAllByRole('row')[1].textContent!
  for (const x of ['ZZ-L1', '20 Nov 2026', '₹20,000.00', 'The agreed rate was entered later and is less than what was paid', '10 Dec 2026', '₹4,00,000.00', '05 Dec 2026', 'UTR-400000']) expect(t).toContain(x)
})
it.each([
  ['RATE_REMOVED', 'The bill no longer has a rate'], ['DIFF_PAID', 'The rate difference on this bill was also settled'], ['BILL_CHANGED', 'The weight or rate of this bill was changed'], ['BILL_DELETED', 'The bill was deleted'],
  ['OTHER_SUPPLIER', 'The bill was changed to another supplier'], ['PAID_MORE', 'The payment was more than the chosen bills needed'], ['NO_BILL', 'No bill was chosen for this payment'],
])('%s is said in plain words', async (reason, words) => {
  await show([moved({ reason })])
  expect(section().textContent).toContain(words)
})
it('a day that was not recorded is "Not available", and a deleted bill has no made-up details', async () => {
  await show([moved({ reason: 'BILL_DELETED', on_day: null, bill_date: null, lorry_no: null })])
  const cells = [...within(section()).getAllByRole('row')[1].querySelectorAll('td')].map((c) => c.textContent!)
  expect(cells[0]).toBe('Deleted bill')
  expect(cells[3]).toBe('Not available: The day was not recorded')
})
it('nothing is shown when nothing moved, or before the ledger SQL is run', async () => {
  await show([])
  expect(screen.queryByText('Payments moved off a bill')).toBeNull()
  cleanup()
  await show()
  expect(screen.queryByText('Payments moved off a bill')).toBeNull()
})
describe('Reverse', () => {
  it('reverses the payment behind it, once, after saying that all of it is reversed', async () => {
    await show([moved({})])
    fireEvent.click(within(section()).getByRole('button', { name: 'Reverse ₹4,00,000.00 of 05 Dec 2026' }))
    const box = await screen.findByRole('dialog', { name: 'Reverse payment' })
    expect(box.textContent).toContain('This reverses the whole payment of ₹4,00,000.00, not only the ₹20,000.00 that moved.')
    fireEvent.click(within(box).getByRole('button', { name: 'Confirm reversal' }))
    expect(within(box).getByRole('alert').textContent).toBe('Enter a reason.')
    fireEvent.change(within(box).getByLabelText('Reason'), { target: { value: 'wrong bill' } })
    fireEvent.click(within(box).getByRole('button', { name: 'Confirm reversal' }))
    await waitFor(() => expect(rpcCalls.filter((c) => c.name === 'reverse_supplier_payment')).toHaveLength(1))
    expect(rpcCalls.find((c) => c.name === 'reverse_supplier_payment')!.args).toMatchObject({ p_payment_id: P1, p_reason: 'wrong bill' })
  })
  it('a bill paid in two parts offers each payment', async () => {
    await show([moved({ payments: [pay(P1, 300000), pay(P2, 100000)] })])
    expect(within(section()).getAllByRole('button', { name: /^Reverse/ })).toHaveLength(2)
  })
  it('others get no ledger at all', async () => {
    await show([moved({})], 'manager')
    expect(rpcCalls.filter((c) => c.name === 'get_supplier_ledger')).toEqual([])
    expect(screen.queryByText('Payments moved off a bill')).toBeNull()
  })
})
