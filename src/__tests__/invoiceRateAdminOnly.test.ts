// @vitest-environment jsdom
/** With no agreed rate, the invoice rate decides what is owed, so only Admin may change it. The others are not told why. No network. */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDS, seedMasterData, signInAs, type Role } from '../test/harness'
import { fixtures, resetStub, writes, writesTo } from '../test/supabaseStub'
import { useAuthStore } from '@store/authStore'
import App from '../App'

const h = vi.hoisted(() => ({ refuse: '' }))
vi.mock('@/services/supabaseClient', async () => {
  const { stub } = await import('../test/supabaseStub')
  const client = {
    ...stub,
    from: (table: string) => {
      const q = stub.from(table) as { update: (v: unknown) => unknown }
      if (!h.refuse || table !== 'bill_settlements') return q
      return Object.assign(Object.create(q), { update: () => ({ eq: () => Promise.resolve({ data: null, error: { code: '42501', message: h.refuse } }) }) })
    },
  }
  return { default: client, supabase: client }
})
vi.setConfig({ testTimeout: 60_000 })
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

const NOTE = 'Only an Admin can change the invoice rate on this bill.'
/** kg, invoice rate, agreed rate */
const BILLS = { HALF: [8000, 34, null], BOTH: [9000, 34, 36], BLANK: [7000, null, null] } as const

beforeEach(() => {
  resetStub(); seedMasterData(); h.refuse = ''
  const rows = Object.entries(BILLS).map(([id, [kg, inv, agreed]]) => ({
    agreed,
    safe: { id, dispatch_id: null, party_id: IDS.party, quality_grade_id: IDS.grade, bill_date: '2026-11-02', quantity_mt: kg / 1000, quantity_kg: kg, bill_rate: inv, payment_status: 'pending', bank_utr: null, payment_mode: null, notes: null, settled_at: null, settled_by: null, created_at: '2026-11-02T05:00:00Z', lorry_no: `L-${id}`, amount_paid: 0, payment_reference: null },
  }))
  const due = (r: (typeof rows)[number]) => (r.safe.bill_rate !== null && r.agreed !== null ? (r.agreed - r.safe.bill_rate) * r.safe.quantity_kg : null)
  fixtures['rpc:get_bill_settlements_admin'] = rows.map((r) => ({ ...r.safe, actual_rate: r.agreed, rate_diff: r.agreed === null ? null : 2, rtgs_amount: due(r), parties: { id: IDS.party, name: 'ZZSEED Metals', code: 'ZZS1' }, quality_grades: { id: IDS.grade, name: 'ZZSEED-HMS1' } }))
  fixtures['rpc:get_bill_settlements_billing'] = rows.map((r) => ({ ...r.safe, party_name: 'ZZSEED Metals', party_code: 'ZZS1', quality_name: 'ZZSEED-HMS1' }))
  fixtures['rpc:get_bill_balances'] = rows.map((r) => ({ bill_id: r.safe.id, owed: due(r), amount_left: due(r), direction: due(r) === null ? null : 'PAY' }))
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const openApp = (role: Role, path: string) => {
  window.history.pushState({}, '', path)
  signInAs(role)
  useAuthStore.setState((s) => ({ user: s.user && { ...s.user, is_active: true } }))
  render(createElement(App))
}
const edit = async (role: Role, id: string) => {
  openApp(role, `/billing/edit/${id}`)
  return (await screen.findByLabelText(/^Invoice rate/, {}, { timeout: 20_000 })) as HTMLInputElement
}

describe('Edit bill', () => {
  it.each(['manager', 'accountant'] as Role[])('%s: the invoice rate is shown but cannot be changed where nothing is agreed', async (role) => {
    const rate = await edit(role, 'HALF')
    expect(rate.value).toBe('34')
    expect(rate.readOnly).toBe(true)
    expect(document.getElementById(rate.getAttribute('aria-describedby')!)!.textContent).toBe(NOTE)
    expect(document.body.textContent).not.toMatch(/agreed|not rated/i)
  })
  it.each(['manager', 'accountant'] as Role[])('%s: it can be changed where a rate is agreed', async (role) => {
    expect((await edit(role, 'BOTH')).readOnly).toBe(false)
    expect(document.body.textContent).not.toContain(NOTE)
  })
  it('Admin can change it either way', async () => {
    expect((await edit('admin', 'HALF')).readOnly).toBe(false)
    expect(document.body.textContent).not.toContain(NOTE)
  })
})

it('Add rate on a bill with no invoice rate: when the database refuses, its reason is shown and the typed rate is kept', async () => {
  h.refuse = 'Only an Admin can change the invoice rate on this bill. Ask an Admin to check it.'
  openApp('manager', '/billing/list')
  const row = await waitFor(() => { const r = [...document.querySelectorAll('tbody tr')].find((x) => x.textContent!.includes('L-BLANK')); expect(r).toBeTruthy(); return r as HTMLElement }, { timeout: 20_000 })
  fireEvent.click(within(row).getByRole('button', { name: 'Add rate' }))
  const dialog = await screen.findByRole('dialog', { name: 'Add rate' })
  fireEvent.change(within(dialog).getByLabelText(/^Invoice rate/), { target: { value: '34.5' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save rates' }))
  expect(await screen.findByText(h.refuse)).toBeTruthy()
  expect((within(dialog).getByLabelText(/^Invoice rate/) as HTMLInputElement).value).toBe('34.5')
  expect(writes.concat(writesTo('bill_settlements', 'update'))).toEqual([])
})
