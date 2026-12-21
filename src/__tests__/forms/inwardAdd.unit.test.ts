// @vitest-environment jsdom
/**
 * Phase 1 characterization of the rate unit on Inward add (no source change):
 *  - setting unreadable -> the form shows the hardcoded fallback "₹/kg" (usePartyRates.ts, InwardQuickForm.tsx)
 *  - setting "₹/MT" -> Bill rate is labelled and converted per MT, but Basic rate and Agreed rate stay labelled ₹/kg
 * and the per-MT golden case end to end: 44,500 vs 44,000, 4.000 MT = +2,000.00 Under-billed.
 */
import { createElement } from 'react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import { fixtures, resetStub, writesTo } from '../../test/supabaseStub'
import { renderApp, seedMasterData, type Role } from '../../test/harness'
import { expectNoNetwork } from '../../test/net'
import { fillInwardBase, openRates, saveInward } from '../../test/fill'
import { calculateBillEntry } from '../../lib/billCalculations'
import { VARIANCE_LABEL } from '../../lib/rateVariance'

vi.mock('@/services/supabaseClient', async () => (await import('../../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => { resetStub(); seedMasterData() })
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

const inputOf = (labelText: string) => (screen.getByText(labelText).closest('.space-y-1\\.5') as HTMLElement).querySelector('input') as HTMLInputElement

async function open(role: Role) {
  const user = userEvent.setup()
  const out = renderApp(createElement((await import('../../pages/inventory/AddTransaction')).AddTransaction), role)
  await waitFor(() => expect(screen.getByText('Lorry no.')).toBeTruthy())
  return { user, ...out }
}

describe('Inward add: rate unit', () => {
  it('setting unreadable: labels show the hardcoded fallback ₹/kg', async () => {
    const { user } = await open('admin')
    await openRates(user)
    expect(screen.getByLabelText('Bill rate (₹/kg)')).toBeTruthy()
    expect(screen.getByText('Basic rate (₹/kg)')).toBeTruthy()
    expect(screen.getByText('Agreed rate (₹/kg)')).toBeTruthy()
  })

  it('setting ₹/MT: Bill rate follows it (label and per-kg storage); Basic and Agreed rate stay labelled ₹/kg', async () => {
    fixtures['app_settings'] = [{ id: 'default', rate_unit: '₹/MT' }]
    const { user, container } = await open('admin')
    await waitFor(() => expect(screen.getByLabelText('Bill rate (₹/MT)')).toBeTruthy())
    await openRates(user)
    expect(screen.getByText('Basic rate (₹/kg)')).toBeTruthy()
    expect(screen.getByText('Agreed rate (₹/kg)')).toBeTruthy()
    await fillInwardBase(user, container)
    await user.type(screen.getByLabelText('Bill rate (₹/MT)'), '44000') // invoice 44,000 per MT
    await user.type(inputOf('Agreed rate (₹/kg)'), '44.5') // actual 44,500 per MT, typed per kg
    await saveInward(user)
    await waitFor(() => expect(writesTo('bill_settlements', 'insert')).toHaveLength(1))
    const bill = writesTo('bill_settlements', 'insert')[0].payload as { bill_rate: number; actual_rate: number; quantity_mt: number }
    expect(bill).toMatchObject({ bill_rate: 44, actual_rate: 44.5, quantity_mt: 4 })
    // Golden: 44,500 vs 44,000 per MT, 4.000 MT = +2,000.00 Under-billed
    const r = calculateBillEntry(bill.quantity_mt, bill.bill_rate, bill.actual_rate)
    expect(r.rtgs_amount).toBe(2000)
    expect(VARIANCE_LABEL[r.billing_type === 'under' ? 'UNDER' : 'OVER']).toBe('Under-billed')
  })

  it('setting ₹/MT: a contract rate fills the Agreed rate box per kg (contract is read in the setting unit)', async () => {
    fixtures['app_settings'] = [{ id: 'default', rate_unit: '₹/MT' }]
    fixtures['rpc:get_party_rate'] = [{ contract_id: '00000000-0000-4000-8000-0000000000d1', actual_rate: 44500, over_billing_rate: 44000 }]
    const { user, container } = await open('admin')
    await fillInwardBase(user, container)
    await openRates(user)
    await waitFor(() => expect(inputOf('Agreed rate (₹/kg)').value).toBe('44.5'), { timeout: 4000 })
  })
})
