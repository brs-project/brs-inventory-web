// @vitest-environment jsdom
/** Deleting an Inward entry says so once, on both screens that can do it. */
import { createElement } from 'react'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getISTTodayDateString } from '@lib/dateUtils'
import { IDS, renderApp, seedMasterData } from '../test/harness'
import { expectNoNetwork } from '../test/net'
import { fixtures, resetStub, writesTo } from '../test/supabaseStub'

const toasts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock('sonner', () => ({ toast: toasts }))
vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)

import { InventoryHub } from '../pages/inventory/InventoryHub'
import { ViewTransactions } from '../pages/inventory/ViewTransactions'

beforeEach(() => {
  Object.values(toasts).forEach((t) => t.mockClear())
  resetStub()
  seedMasterData()
  fixtures['inventory_transactions'] = [{
    id: '00000000-0000-4000-8000-0000000000d1', transaction_date: getISTTodayDateString(), created_at: '2026-01-02T05:00:00Z', updated_at: '2026-01-02T05:00:00Z',
    invoice_no: 'ZZSEED-IN-1', party_id: IDS.party, quality_grade_id: IDS.grade, lorry_number: 'ZZ01AA0001', transporter_id: null, weight_mt: 5, weight_kg: 5000,
    transaction_type: 'INWARD', status: 'Completed', parties: { id: IDS.party, name: 'ZZSEED Metals Pvt Ltd', code: 'ZZS1', city: 'Pune' }, quality_grades: { id: IDS.grade, name: 'ZZSEED-HMS1', hsn_code: '7204' }, transporters: null,
  }]
})
afterEach(cleanup)
afterAll(() => expectNoNetwork(expect))

it.each([
  ['Inward entries', ViewTransactions, 'Delete transaction', /yes, delete/i],
  ['Operations', InventoryHub, 'Delete inward entry', /^(yes, )?delete/i],
] as const)('%s: one success message', async (_screen, Page, button, confirm) => {
  renderApp(createElement(Page), 'manager')
  fireEvent.click((await screen.findAllByTitle(button, {}, { timeout: 10_000 }))[0])
  const yes = (await screen.findAllByRole('button', { name: confirm })).filter((b) => b.title !== button)
  fireEvent.click(yes[yes.length - 1])
  await waitFor(() => expect(toasts.success).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 50)) // a second message would come straight after
  expect(writesTo('inventory_transactions', 'delete')).toHaveLength(1)
  expect(toasts.success.mock.calls).toEqual([['Inward entry deleted']])
  expect(toasts.error).not.toHaveBeenCalled()
}, 30_000)
