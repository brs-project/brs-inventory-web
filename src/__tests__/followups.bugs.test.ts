// @vitest-environment jsdom
/** Leftovers of the screen audit: the cancelled inward slip, the inward Edit button, and lists that fail on the edit forms. */
import { createElement } from 'react'
import { Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { getISTTodayDateString } from '@lib/dateUtils'
import { IDS, renderApp, seedMasterData } from '../test/harness'
import { failReads, fixtures, heldReads, resetStub, writes } from '../test/supabaseStub'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.mock('sonner', () => ({ toast: { error: () => {}, success: () => {}, info: () => {}, warning: () => {} } }))

import { InventoryHub } from '../pages/inventory/InventoryHub'
import { ViewTransactions } from '../pages/inventory/ViewTransactions'
import { EditTransaction } from '../pages/inventory/EditTransaction'
import { EditDispatch } from '../pages/dispatch/EditDispatch'

vi.setConfig({ testTimeout: 30_000 })

const ID = '00000000-0000-4000-8000-0000000000e1'
const today = getISTTodayDateString()
const joined = {
  parties: { id: IDS.party, name: 'ZZSEED Metals Pvt Ltd', code: 'ZZS1', city: 'Pune' },
  quality_grades: { id: IDS.grade, name: 'ZZSEED-HMS1', hsn_code: '7204' },
  created_at: '2026-01-02T05:00:00Z', updated_at: '2026-01-02T05:00:00Z',
}
const inward = (o: object = {}) => ({
  id: ID, transaction_date: today, invoice_no: 'ZZIN-1', party_id: IDS.party, quality_grade_id: IDS.grade, lorry_number: 'ZZ01AA0001', transporter_id: null,
  transporters: null, weight_mt: 5, weight_kg: 5000, transaction_type: 'INWARD', status: 'Completed', bill_to: 'Godown', bill_to_target: 'Bay 2', ...joined, ...o,
})
const dispatch = () => ({
  id: ID, dispatch_date: today, quality_grade_id: IDS.grade, party_id: IDS.party, lorry_no: 'ZZ01AA0002', bill_wt_mt: 4, purchase_bill_no: 'ZZPB-1',
  outward_bill_no: 'ZZDB-1', status: 'dispatched', transporter_id: null, transporter: null, trip_id: null, ...joined,
})
const at = (Page: () => React.ReactNode, path: string, role: 'admin' | 'manager' | 'operator' | 'accountant' | 'auditor' | 'viewer' = 'admin') =>
  renderApp(createElement(Routes, null, createElement(Route, { path: path.replace(ID, ':id').split('?')[0], element: createElement(Page) })), role, path)

beforeEach(() => {
  resetStub()
  seedMasterData()
  fixtures['inventory_transactions'] = [inward()]
  fixtures['dispatch_records'] = [dispatch()]
})
afterEach(cleanup)

describe('The slip of a cancelled inward entry says CANCELLED', () => {
  it.each([['Cancelled', 1], ['Completed', 0], ['Draft', 0]])('%s', async (status, marks) => {
    fixtures['inventory_transactions'] = [inward({ status })]
    at(InventoryHub, '/inventory?tab=inward')
    fireEvent.click(await screen.findByRole('button', { name: /View slip/ }))
    const slip = document.getElementById('printable-weighbridge-slip') as HTMLElement
    expect(within(slip).queryAllByText('CANCELLED')).toHaveLength(marks)
    expect(slip.textContent).toContain('5.000 MT')
  })
})

describe('Inward details: Edit only for the roles that can edit', () => {
  it.each([['admin', 1], ['manager', 1], ['operator', 1], ['accountant', 0], ['auditor', 0], ['viewer', 0]] as const)('%s', async (role, links) => {
    at(ViewTransactions, `/inventory/list?open=${ID}`, role)
    await screen.findByText('Weighbridge Transaction')
    expect(screen.queryAllByRole('link', { name: 'Edit Entry' })).toHaveLength(links)
    expect(screen.getByRole('button', { name: /Print Chit/ })).toBeTruthy()
  })
})

describe('Edit forms: a list that could not load is an error, and nothing can be saved', () => {
  const lost = { message: 'connection lost' }
  it.each([
    ['inward', 'parties'], ['inward', 'quality_grades'],
    ['dispatch', 'parties'], ['dispatch', 'quality_grades'], ['dispatch', 'view_transporters_with_trips'],
  ] as const)('Edit %s, %s: error with Retry; typed values stay', async (form, table) => {
    failReads.set(table, lost)
    let fail = () => {}
    heldReads.set(table, new Promise<void>((r) => { fail = r }))
    if (form === 'inward') at(EditTransaction, `/inventory/edit/${ID}`)
    else at(EditDispatch, `/dispatch/edit/${ID}`)
    // Typed before the list has failed
    const weight = () => document.querySelector<HTMLInputElement>('input[type=number]:not([readonly])')
    await waitFor(() => expect(weight()).not.toBeNull())
    fireEvent.change(weight() as HTMLInputElement, { target: { value: '3.21' } })
    fail()
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not load the lists for this form/)
    expect(screen.queryAllByRole('button', { name: /Update|Save/ })).toHaveLength(0)
    expect(writes).toEqual([])
    failReads.clear()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Update/ }).length).toBeGreaterThan(0))
    expect(Number(weight()?.value)).toBe(3.21)
  })
})
