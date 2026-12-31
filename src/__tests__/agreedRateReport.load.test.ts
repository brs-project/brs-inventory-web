// @vitest-environment jsdom
/**
 * The Agreed rate report must load through the Admin-only function. The view behind it is closed to every signed-in
 * user (20261222000000), so reading the view directly fails for Admin too. The stub refuses the view the same way.
 */
import { createElement } from 'react'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import { renderApp } from '../test/harness'
import { fixtures, resetStub, rpcCalls, writes } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'

const h = vi.hoisted(() => ({ tables: [] as string[], fnError: null as null | { code?: string; message: string }, toasts: [] as unknown[][] }))

vi.mock('sonner', () => ({ toast: { error: (...a: unknown[]) => h.toasts.push(a), success: () => {}, info: () => {} } }))
vi.mock('@/services/supabaseClient', async () => {
  const { stub } = await import('../test/supabaseStub')
  const refused = (error: unknown) => {
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'order', 'eq']) q[m] = () => q
    q.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve({ data: null, error }).then(ok, no)
    return q
  }
  const client = {
    ...stub,
    from: (table: string) => {
      h.tables.push(table)
      return table.startsWith('view_') ? refused({ code: '42501', message: `permission denied for view ${table}` }) : stub.from(table)
    },
    rpc: (name: string, args?: unknown) => {
      const q = stub.rpc(name, args)
      return h.fnError ? refused(h.fnError) : q
    },
  }
  return { default: client, supabase: client }
})

import { SaudaRateReport } from '../pages/reports/SaudaRateReport'

vi.setConfig({ testTimeout: 60_000 })

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const row = (o: Record<string, unknown>) => ({
  bill_id: 'zz', bill_date: today, party_id: 'p', party_name: 'ZZSEED Metals', quality_grade_id: 'g1', item_name: 'ZZSEED-HMS1', hsn_code: '7204',
  qty: 10, bill_rate: 38, paid_amount: 0, payment_status: 'pending', ...o,
})

async function open() {
  const out = renderApp(createElement(SaudaRateReport), 'admin')
  await waitFor(() => expect(out.container.querySelector('.animate-spin')).toBeNull())
  return out
}

beforeEach(() => {
  resetStub()
  h.tables.length = 0
  h.toasts.length = 0
  h.fnError = null
  fixtures['quality_grades'] = [{ id: 'g1', name: 'ZZSEED-HMS1' }]
  fixtures['rpc:get_rate_difference_details'] = [row({ sauda_rate: 40 }), row({ sauda_rate: 44 }), row({ sauda_rate: null, qty: 5 })]
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

it('Admin: loads through get_rate_difference_details and never reads the closed view', async () => {
  const { container } = await open()
  await waitFor(() => expect(container.querySelector('tbody')?.textContent ?? '').toContain('ZZSEED-HMS1'))
  expect(rpcCalls.map((c) => c.name)).toEqual(['get_rate_difference_details'])
  expect(h.tables).toEqual(['quality_grades'])
  expect(h.toasts).toEqual([])
  expect(writes).toEqual([])
})

it('Admin: the figures come from the loaded bills, and a bill with no agreed rate is left out of the rates', async () => {
  const { container } = await open()
  await waitFor(() => expect(container.querySelector('tbody')?.textContent ?? '').toContain('ZZSEED-HMS1'))
  const text = container.querySelector('tbody')!.textContent!
  expect(text).toContain('40.00')
  expect(text).toContain('44.00')
  expect(text).toContain('42.00') // (10 MT x 40 + 10 MT x 44) / 20 MT; the unrated 5 MT is not counted as 0
  expect(container.textContent).toMatch(/1 not rated, left out/)
})

it('the function fails: the user is told, and nothing falls back to the view', async () => {
  h.fnError = { code: '57014', message: 'canceling statement due to statement timeout' }
  await open()
  // On the page, with Retry, and not only a message that goes away.
  expect((await screen.findByRole('alert')).textContent).toBe('Could not load the reportcanceling statement due to statement timeoutRetry')
  expect(h.tables).not.toContain('view_rate_difference_details')
  expect(screen.queryByText(/permission denied/)).toBeNull()
})
