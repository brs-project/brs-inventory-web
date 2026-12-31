// @vitest-environment jsdom
/** A list that could not load is an error with Retry: Masters, Transports, Users, the bill form and Add inward. Never 0, never empty. */
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderApp, seedMasterData } from '../test/harness'
import { failReads, fixtures, resetStub } from '../test/supabaseStub'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.mock('sonner', () => ({ toast: { error: () => {}, success: () => {}, info: () => {}, warning: () => {} } }))

import { MasterHub } from '../pages/master/MasterHub'
import { Transports } from '../pages/master/Transports'
import { UserManagement } from '../pages/settings/UserManagement'
import { AddBillEntry } from '../pages/billing/AddBillEntry'
import { AddTransaction } from '../pages/inventory/AddTransaction'

vi.setConfig({ testTimeout: 30_000 })

const page = () => document.body.textContent ?? ''
const lost = { message: 'connection lost' }
const alertText = async () => (await screen.findByRole('alert')).textContent
const retry = () => { failReads.clear(); fireEvent.click(screen.getByRole('button', { name: /Retry|Try again/ })) }

beforeEach(() => { resetStub(); seedMasterData() })
afterEach(cleanup)

describe('Masters', () => {
  it('while loading, no tab or filter says 0', async () => {
    renderApp(createElement(MasterHub), 'admin', '/master?tab=parties')
    expect(page()).not.toMatch(/\(0\)/)
    await waitFor(() => expect(page()).toMatch(/Parties \([1-9]/))
  })
  it('grades whose rates could not be read are an error, not a rate of 0', async () => {
    failReads.set('quality_grade_rates', lost)
    renderApp(createElement(MasterHub), 'admin', '/master?tab=grades')
    expect(await alertText()).toMatch(/could not be loaded/)
    expect(page()).not.toMatch(/ZZSEED-HMS1/)
    retry()
    await waitFor(() => expect(page()).toMatch(/ZZSEED-HMS1/))
  })
})

describe('Transports', () => {
  const lorry = { id: 't1', vehicle_number: 'ZZ01AA0001', is_active: true }
  it.each(['transports', 'transport_rates'])('if %s cannot load: error with Retry, no counts, no Export or Add', async (table) => {
    fixtures['transports'] = [lorry]
    failReads.set(table, lost)
    renderApp(createElement(Transports), 'admin')
    expect(await alertText()).toMatch(/could not be loaded/)
    expect(page()).not.toMatch(/Total Fleet|No transport vehicles|\(0\)|ZZ01AA0001/)
    expect(screen.queryByRole('button', { name: /Export|Add Transport/ })).toBeNull()
    retry()
    await waitFor(() => expect(page()).toContain('ZZ01AA0001'))
    expect(page()).toContain('Total Fleet')
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('while loading, it does not say 0', () => {
    renderApp(createElement(Transports), 'admin')
    expect(page()).not.toMatch(/Total Fleet0|\(0\)/)
  })
})

it('Users: error with Retry, not "No users yet"', async () => {
  fixtures['user_profiles'] = [{ id: 'u1', full_name: 'ZZSEED Ravi', role: 'operator', email: 'u1@example.test', phone: null, is_active: true, created_at: '2026-01-01T00:00:00Z' }]
  failReads.set('user_profiles', lost)
  renderApp(createElement(UserManagement), 'admin')
  expect(await alertText()).toMatch(/Could not load the users.*connection lost/)
  expect(page()).not.toMatch(/No users/)
  retry()
  await waitFor(() => expect(page()).toContain('ZZSEED Ravi'))
})

describe('Add bill', () => {
  it.each(['parties', 'quality_grades', 'quality_grade_rates'])('if %s cannot load: error with Retry, and typed values stay', async (table) => {
    failReads.set(table, lost)
    renderApp(createElement(AddBillEntry), 'admin')
    const no = screen.getByPlaceholderText('e.g. INV-2451') as HTMLInputElement
    fireEvent.change(no, { target: { value: 'ZZ-77' } })
    expect(await alertText()).toMatch(/Could not load the lists for this form.*connection lost/)
    expect(screen.queryByRole('button', { name: /Save bill/ })).toBeNull()
    retry()
    expect(await screen.findByRole('button', { name: /Save bill/ })).toBeTruthy()
    expect((screen.getByPlaceholderText('e.g. INV-2451') as HTMLInputElement).value).toBe('ZZ-77')
  })
})

describe('Add inward', () => {
  it.each(['parties', 'quality_grades', 'view_transporters_with_trips'])('if %s cannot load: error with Retry, no Save, and typed values stay', async (table) => {
    // A lorry whose usual transporter is known would otherwise be saved as "own lorry".
    fixtures['transports'] = [{ vehicle_number: 'ZZ01AA0001', transporter_name: 'ZZSEED Roadways' }]
    failReads.set(table, lost)
    const { container } = renderApp(createElement(AddTransaction), 'operator')
    fireEvent.change(container.querySelector('[data-seq="3"]') as HTMLInputElement, { target: { value: 'ZZ01AA0001' } })
    expect(await alertText()).toMatch(/Could not load the lists for this form/)
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull()
    retry()
    expect(await screen.findByRole('button', { name: /^Save$/ })).toBeTruthy()
    expect((container.querySelector('[data-seq="3"]') as HTMLInputElement).value).toBe('ZZ01AA0001')
  })
  it('an Operator can still weigh when only the rates cannot be read', async () => {
    failReads.set('quality_grade_rates', lost)
    renderApp(createElement(AddTransaction), 'operator')
    await waitFor(() => expect(screen.getByRole('button', { name: /^Save$/ })).toBeTruthy())
    await new Promise((r) => setTimeout(r, 100))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
