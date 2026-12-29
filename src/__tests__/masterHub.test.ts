// @vitest-environment jsdom
/** Masters page: rows, an empty list and a failed query must each look different, and none may take the page down. No network. */
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectNoNetwork } from '../test/net'

type Answer = { data: unknown; error: unknown }
const s = vi.hoisted(() => ({ role: 'operator', tables: {} as Record<string, { data: unknown; error: unknown }> }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }))
vi.mock('@hooks/useAuth', () => ({ useAuth: () => ({ user: { role: s.role } }) }))
vi.mock('@/services/supabaseClient', () => {
  const ask = (table: string): unknown => new Proxy(() => {}, {
    get: (_t, key) => key === 'then'
      ? (ok: (v: Answer) => unknown) => Promise.resolve(s.tables[table] ?? { data: [], error: null }).then(ok)
      : () => ask(table),
  })
  const client = { from: ask }
  return { default: client, supabase: client }
})
import { ErrorBoundary } from '@components/common/ErrorBoundary'
import { MasterHub } from '../pages/master/MasterHub'

const party = { id: 'p1', code: 'C-1', name: 'Asha Metals', types: ['BUYER'], gstin: null, contact_person: 'x', phone: '9999999999', city: 'Pune', state: 'Maharashtra', is_active: true }
const transporter = { id: 't1', name: 'Om Carriers', contact_person: null, phone: null, city: null, state: null, gstin: null, inward_trips: 2, dispatch_trips: 0, is_active: true }
const grade = { id: 'g1', name: 'HMS Test', hsn_code: '7204', is_active: true, inventory_stocks: [{ current_stock_kg: 1000, current_stock_mt: 1 }] }
const TABS = [
  { tab: 'parties', label: 'Parties', table: 'parties', row: party, shown: 'Asha Metals', empty: 'No parties yet.', failed: /The parties could not be loaded/ },
  { tab: 'transporters', label: 'Transporters', table: 'view_transporters_with_trips', row: transporter, shown: 'Om Carriers', empty: 'No transporters yet.', failed: /The transporters could not be loaded/ },
  { tab: 'grades', label: 'Grades', table: 'quality_grades', row: grade, shown: 'HMS Test', empty: 'No grades yet.', failed: /The grades could not be loaded/ },
]
const denied: Answer = { data: null, error: { code: '42501', message: 'permission denied' } }
const open = (tab: string) => render(createElement(MemoryRouter, { initialEntries: [`/master?tab=${tab}`] },
  createElement(ErrorBoundary, null, createElement(MasterHub))))

beforeEach(() => { s.role = 'operator'; s.tables = {}; vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })
afterAll(() => expectNoNetwork(expect))

describe.each(TABS)('Operator on $label', ({ tab, label, table, row, shown, empty, failed }) => {
  it('sees the rows, with no edit actions and no rates', async () => {
    s.tables[table] = { data: [row], error: null }
    open(tab)
    expect((await screen.findAllByText(shown)).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /^Add |^Actions for/ })).toBeNull()
    expect(document.body.textContent).not.toMatch(/Default rate|₹/)
  })

  it.each([['an empty list', []], ['null', null]])('%s says there is nothing yet, and is not an error', async (_, data) => {
    s.tables[table] = { data, error: null }
    open(tab)
    expect(await screen.findByText(empty)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('tab', { name: `${label} (0)` })).toBeTruthy()
  })

  it('a row with every other column empty does not take the page down', async () => {
    s.tables[table] = { data: [{ ...Object.fromEntries(Object.keys(row).map((k) => [k, null])), id: 'x' }], error: null }
    open(tab)
    await waitFor(() => expect(screen.getByRole('tab', { name: `${label} (1)` })).toBeTruthy())
    expect(screen.queryByText('Something broke')).toBeNull()
  })

  it('a refused or failed query shows a message, not an empty list or a count of 0', async () => {
    s.tables[table] = denied
    open(tab)
    expect((await screen.findByRole('alert')).textContent).toMatch(failed)
    expect(screen.queryByText(empty)).toBeNull()
    expect(screen.queryByText('Something broke')).toBeNull()
    expect(screen.getByRole('tab', { name: label })).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/of 0 records|All \(0\)/)
  })

  it('"Try again" loads the list', async () => {
    s.tables[table] = denied
    open(tab)
    const again = await screen.findByRole('button', { name: 'Try again' })
    s.tables[table] = { data: [row], error: null }
    fireEvent.click(again)
    expect((await screen.findAllByText(shown)).length).toBeGreaterThan(0)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('one failed list', () => {
  it('leaves the other tabs working', async () => {
    s.tables = { parties: denied, quality_grades: { data: [grade], error: null } }
    open('parties')
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('tab', { name: 'Grades (1)' }))
    expect((await screen.findAllByText('HMS Test')).length).toBeGreaterThan(0)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it.each(TABS)('an Admin cannot add to $label while it is not loaded, because the next code would be wrong', async ({ tab, table }) => {
    s.role = 'admin'
    s.tables[table] = denied
    open(tab)
    await screen.findByRole('alert')
    expect(screen.queryByRole('button', { name: /^Add / })).toBeNull()
  })
})
