// @vitest-environment jsdom
/** Edit inward and Edit dispatch: only stored fields, today is allowed, a load is not "not found", nothing is wiped. */
import { createElement } from 'react'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getISTTodayDateString } from '@lib/dateUtils'
import { IDS, renderApp, seedMasterData } from '../../test/harness'
import { expectNoNetwork } from '../../test/net'
import { failReads, fixtures, resetStub, writesTo } from '../../test/supabaseStub'

const toasts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock('sonner', () => ({ toast: toasts }))
vi.mock('@/services/supabaseClient', async () => (await import('../../test/supabaseStub')).moduleMock)

import { EditBillEntry } from '../../pages/billing/EditBillEntry'
import { EditDispatch } from '../../pages/dispatch/EditDispatch'
import { EditTransaction } from '../../pages/inventory/EditTransaction'

const ID = '00000000-0000-4000-8000-0000000000e1'
const today = getISTTodayDateString()
const joined = {
  parties: { id: IDS.party, name: 'ZZSEED Metals Pvt Ltd', code: 'ZZS1', city: 'Pune' },
  quality_grades: { id: IDS.grade, name: 'ZZSEED-HMS1', hsn_code: '7204' },
  created_at: '2026-01-02T05:00:00Z', updated_at: '2026-01-02T05:00:00Z',
}
const inward = (o: object = {}) => ({
  id: ID, transaction_date: '2026-12-20', invoice_no: 'ZZSEED-IN-1', party_id: IDS.party, quality_grade_id: IDS.grade, lorry_number: 'ZZ01AA0001',
  transporter_id: null, transporters: null, weight_mt: 5, weight_kg: 5000, transaction_type: 'INWARD', status: 'Completed', ...joined, ...o,
})
const dispatch = () => ({
  id: ID, dispatch_date: '2026-12-20', quality_grade_id: IDS.grade, party_id: IDS.party, lorry_no: 'ZZ01AA0002', bill_wt_mt: 4, purchase_bill_no: 'ZZSEED-PB-1',
  outward_bill_no: 'ZZSEED-DB-1', status: 'dispatched', transporter_id: null, transporter: null, trip_id: null, ...joined,
})
const open = (Page: () => React.ReactNode, path: string) =>
  renderApp(createElement(Routes, null, createElement(Route, { path: `${path}/:id`, element: createElement(Page) }), createElement(Route, { path: '*', element: 'ANOTHER PAGE' })), 'admin', `${path}/${ID}`)
const openInward = () => open(EditTransaction, '/inventory/edit')
const openDispatch = () => open(EditDispatch, '/dispatch/edit')

beforeEach(() => {
  Object.values(toasts).forEach((t) => t.mockClear())
  resetStub()
  seedMasterData()
  fixtures['inventory_transactions'] = [inward()]
  fixtures['dispatch_records'] = [dispatch()]
})
afterEach(() => { cleanup(); vi.useRealTimers() })
afterAll(() => expectNoNetwork(expect))

describe('B4: Edit inward has no field that is not saved', () => {
  it('no remarks, godown, outward lorry or outward weight, in the form or the preview', async () => {
    const { container } = openInward()
    await screen.findAllByRole('button', { name: /Update Transaction/ })
    expect(container.textContent).toContain('Inward weight (MT)')
    expect(container.textContent).not.toMatch(/remarks|godown|outward|out lorry|storage yard|gate discrepancy|step 2|dispatch details/i)
    expect(container.querySelector('textarea')).toBeNull()
  })
})

describe('B5: Edit dispatch has no field that is not saved', () => {
  it('no remarks', async () => {
    const { container } = openDispatch()
    await screen.findAllByRole('button', { name: /Update Dispatch/ })
    expect(container.textContent).not.toMatch(/remarks|gate notes/i)
    expect(container.querySelector('textarea')).toBeNull()
  })
})

describe('B6: an entry can be dated today, at any hour in India', () => {
  it.each(['03:00', '05:31', '23:50'])('saves today at %s', async (hour) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${today}T${hour}:00+05:30`) })
    fixtures['inventory_transactions'] = [inward()]
    const user = userEvent.setup()
    openInward()
    await screen.findAllByRole('button', { name: /Update Transaction/ })
    await user.click(screen.getByRole('button', { name: '[Today]' }))
    await user.click(screen.getAllByRole('button', { name: /Update Transaction/ })[0])
    await waitFor(() => expect(writesTo('inventory_transactions', 'update')).toHaveLength(1))
    expect(writesTo('inventory_transactions', 'update')[0].payload).toMatchObject({ transaction_date: today })
    expect(toasts.error).not.toHaveBeenCalled()
  })
})

describe('B8: a slow or failed load is not "not found"', () => {
  it.each([
    ['inward', openInward, 'inventory_transactions', /not found/i],
    ['dispatch', openDispatch, 'dispatch_records', /not found/i],
    ['bill', () => open(EditBillEntry, '/billing/edit'), 'bill_settlements', /not found/i],
  ] as const)('%s: loading, then the reason and Retry', async (_n, openIt, table, missing) => {
    failReads.set(table, { message: 'connection lost' })
    failReads.set('rpc:get_bill_settlements_admin', { message: 'connection lost' })
    const { container } = openIt()
    expect(container.textContent).not.toMatch(missing)
    expect(screen.getByRole('status').textContent).toMatch(/loading/i)
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not load/i)
    expect(container.textContent).not.toMatch(missing)
    const retry = screen.getByRole('button', { name: 'Retry' })
    failReads.clear()
    fireEvent.click(retry)
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
  it('an entry that is really gone still says so', async () => {
    fixtures['inventory_transactions'] = []
    openInward()
    expect(await screen.findByText(/not found/i)).toBeTruthy()
  })
})

describe('B15: Edit inward cannot be wiped, and never gets a made-up bill number', () => {
  it('has no Clear Form', async () => {
    openInward()
    await screen.findAllByRole('button', { name: /Update Transaction/ })
    expect(screen.queryByRole('button', { name: /clear form/i })).toBeNull()
  })
  it('an entry without a bill number is saved without one', async () => {
    fixtures['inventory_transactions'] = [inward({ invoice_no: null })]
    const user = userEvent.setup()
    const { container } = openInward()
    await user.click((await screen.findAllByRole('button', { name: /Update Transaction/ }))[0])
    await waitFor(() => expect(writesTo('inventory_transactions', 'update')).toHaveLength(1))
    expect((writesTo('inventory_transactions', 'update')[0].payload as { invoice_no?: unknown }).invoice_no ?? null).toBeNull()
    expect(container.textContent).not.toMatch(/auto-generate/)
  })
})
