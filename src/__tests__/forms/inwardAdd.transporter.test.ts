// @vitest-environment jsdom
/**
 * Inward add: which transporter is filled in for the user.
 * The lorry's last transporter wins over the supplier's, in either fill order. What the user picks or clears stays.
 */
import { createElement } from 'react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { IDS, renderApp, seedMasterData } from '../../test/harness'
import { fixtures, resetStub } from '../../test/supabaseStub'
import { expectNoNetwork } from '../../test/net'
import { fillInwardBase, pickOption, saveInward } from '../../test/fill'

vi.mock('@/services/supabaseClient', async () => (await import('../../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

const T = { supplier: 'ZZSEED Supplier Roadways', lorry: 'ZZSEED Lorry Roadways', other: 'ZZSEED Other Roadways' }
const ID = { supplier: IDS.transporter, lorry: '00000000-0000-4000-8000-0000000000c2', other: '00000000-0000-4000-8000-0000000000c3' }
let n = 0
const trip = (o: object) => ({
  id: `00000000-0000-4000-8000-0000000001${String(++n).padStart(2, '0')}`, transaction_date: '2026-12-01', transaction_type: 'INWARD', status: 'Completed',
  party_id: IDS.party, quality_grade_id: IDS.grade, lorry_number: 'ZZSEED-OLD', weight_mt: 3, bill_type: null, bill_to: null, bill_to_target: null,
  transporter_id: null, invoice_no: 'ZZSEED-SLIP', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...o,
})
/** The stub returns the first row as the supplier's last entry, so that row is always the supplier's. */
const supplierLast = trip({ transporter_id: ID.supplier })
const KNOWN = 'MH12ZZ0001'

beforeEach(() => {
  resetStub(); seedMasterData()
  const base = { created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', is_active: true, city: 'Pune', inward_trips: 0, dispatch_trips: 0 }
  fixtures['view_transporters_with_trips'] = (['supplier', 'lorry', 'other'] as const).map((k) => ({ ...base, id: ID[k], name: T[k] }))
  fixtures['inventory_transactions'] = [supplierLast, trip({ lorry_number: 'MH12 ZZ0001', transporter_id: ID.lorry })]
})
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

async function open() {
  const user = userEvent.setup()
  const { container } = renderApp(createElement((await import('../../pages/inventory/AddTransaction')).AddTransaction), 'operator')
  await waitFor(() => expect(screen.getByText('Lorry no.')).toBeTruthy())
  return Object.assign(user, { container })
}
const list = () => document.querySelector('#inward-transporter') as HTMLButtonElement
const shown = () => (list().textContent || '').replace(/\(Pune\)/, '').trim()
const EMPTY = 'Search transporter'
const lorry = async (user: UserEvent, plate: string) => {
  const input = screen.getByPlaceholderText('MH12AB1234')
  await user.clear(input)
  await user.type(input, plate)
}
/** Picks the supplier and waits until its last entry has been applied (it also fills the grade). */
const supplier = async (user: UserEvent) => {
  await pickOption(user, 'Search supplier', /ZZSEED Metals/)
  await waitFor(() => expect(screen.queryByText('Search grade')).toBeNull(), { timeout: 4000 })
}
const pickOther = async (user: UserEvent) => {
  await user.click(list())
  await user.click(await screen.findByRole('option', { name: new RegExp(T.other) }))
}
const clearByHand = (user: UserEvent) => user.click(within(list()).getByTitle('Clear selection'))

describe('Inward add transporter: the lorry comes before the supplier', () => {
  it('supplier first, then lorry: ends on the lorry’s last transporter', async () => {
    const user = await open()
    await supplier(user)
    expect(shown()).toBe(T.supplier)
    await lorry(user, KNOWN)
    await waitFor(() => expect(shown()).toBe(T.lorry))
  })
  it('lorry first, then supplier: stays on the lorry’s last transporter', async () => {
    const user = await open()
    await lorry(user, KNOWN)
    await waitFor(() => expect(shown()).toBe(T.lorry))
    await supplier(user)
    expect(shown()).toBe(T.lorry)
  })
  it.each(['supplier first', 'lorry first'])('a lorry with no history uses the supplier’s (%s)', async (order) => {
    const user = await open()
    if (order === 'lorry first') await lorry(user, 'MH99NEW1')
    await supplier(user)
    if (order === 'supplier first') await lorry(user, 'MH99NEW1')
    await waitFor(() => expect(shown()).toBe(T.supplier))
  })
  it('correcting the lorry to one with no history goes back to the supplier’s', async () => {
    const user = await open()
    await supplier(user)
    await lorry(user, KNOWN)
    await waitFor(() => expect(shown()).toBe(T.lorry))
    await lorry(user, 'MH99NEW1')
    await waitFor(() => expect(shown()).toBe(T.supplier))
  })
  it('correcting the lorry to one with no history leaves nothing behind when there is no supplier either', async () => {
    const user = await open()
    await lorry(user, KNOWN)
    await waitFor(() => expect(shown()).toBe(T.lorry))
    await lorry(user, 'MH99NEW1')
    await waitFor(() => expect(shown()).toBe(EMPTY))
  })
})

describe('Inward add transporter: what counts as the lorry’s last one', () => {
  it('the latest completed inward trip that has a transporter', async () => {
    fixtures['inventory_transactions'] = [
      supplierLast,
      trip({ lorry_number: KNOWN, transporter_id: ID.other, transaction_date: '2026-11-01', created_at: '2026-12-09T00:00:00Z' }), // entered late
      trip({ lorry_number: KNOWN, transporter_id: ID.lorry, transaction_date: '2026-12-05' }),
      trip({ lorry_number: KNOWN, transporter_id: ID.other, transaction_date: '2026-12-06', status: 'Cancelled' }),
      trip({ lorry_number: KNOWN, transporter_id: ID.other, transaction_date: '2026-12-07', transaction_type: 'OUTWARD' }),
      trip({ lorry_number: KNOWN, transaction_date: '2026-12-08' }),
    ]
    const user = await open()
    await lorry(user, KNOWN)
    await waitFor(() => expect(shown()).toBe(T.lorry))
  })
  it('the trip just saved counts for the next entry of the same lorry', async () => {
    const user = await open()
    await fillInwardBase(user, user.container) // lorry ZZSEED-LORRY-1, never seen before
    await pickOther(user)
    // What the database would return once the trip is saved.
    fixtures['inventory_transactions'] = [supplierLast, trip({ lorry_number: 'ZZSEED-LORRY-1', transporter_id: ID.other, transaction_date: '2026-12-20' })]
    await saveInward(user)
    await waitFor(() => expect(shown()).toBe(EMPTY))
    await lorry(user, 'ZZSEED-LORRY-1')
    await waitFor(() => expect(shown()).toBe(T.other))
  })
  it('its trips come before its Master Hub record', async () => {
    fixtures['transports'] = [{ vehicle_number: KNOWN, transporter_name: T.other, default_tare_weight_mt: null }]
    const user = await open()
    await lorry(user, KNOWN)
    await waitFor(() => expect(shown()).toBe(T.lorry))
  })
  it('its Master Hub record is used when no trip names a transporter', async () => {
    fixtures['inventory_transactions'] = [supplierLast]
    fixtures['transports'] = [{ vehicle_number: KNOWN, transporter_name: T.lorry, default_tare_weight_mt: null }]
    const user = await open()
    await supplier(user)
    await lorry(user, KNOWN)
    await waitFor(() => expect(shown()).toBe(T.lorry))
  })
})

describe('Inward add transporter: the user’s own choice is never replaced', () => {
  /** Long enough for the supplier look-up (300 ms) and every effect after it. */
  const settle = () => new Promise((r) => setTimeout(r, 450))

  it('picked by hand first: neither the lorry nor the supplier changes it', async () => {
    const user = await open()
    await pickOther(user)
    await lorry(user, KNOWN)
    await supplier(user)
    await settle()
    expect(shown()).toBe(T.other)
  })
  it('picked by hand over an auto-filled one: a later lorry change does not replace it', async () => {
    const user = await open()
    await supplier(user)
    await pickOther(user)
    await lorry(user, KNOWN)
    await settle()
    expect(shown()).toBe(T.other)
  })
  it('cleared by hand after the supplier filled it: the lorry does not fill it again', async () => {
    const user = await open()
    await supplier(user)
    await clearByHand(user)
    await lorry(user, KNOWN)
    await settle()
    expect(shown()).toBe(EMPTY)
  })
  it('cleared by hand after the lorry filled it: the supplier does not fill it again', async () => {
    const user = await open()
    await lorry(user, KNOWN)
    await waitFor(() => expect(shown()).toBe(T.lorry))
    await clearByHand(user)
    await supplier(user)
    await settle()
    expect(shown()).toBe(EMPTY)
  })
  it('Clear starts fresh: the next lorry is filled in again', async () => {
    const user = await open()
    await pickOther(user)
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(shown()).toBe(EMPTY)
    await lorry(user, KNOWN)
    await waitFor(() => expect(shown()).toBe(T.lorry))
  })
})
