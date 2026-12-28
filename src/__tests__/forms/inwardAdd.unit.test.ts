// @vitest-environment jsdom
/**
 * Phase 1 characterization of the rate unit on Inward add (no source change):
 *  - setting unreadable -> the form shows the hardcoded fallback "₹/kg" (usePartyRates.ts, InwardQuickForm.tsx)
 *  - setting "₹/MT" -> Bill rate is labelled and converted per MT, but Basic rate stays labelled ₹/kg
 * The golden variance cases are in rateMap.characterization.test.ts.
 */
import { createElement } from 'react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import { fixtures, resetStub, writesTo } from '../../test/supabaseStub'
import { renderApp, seedMasterData, type Role } from '../../test/harness'
import { expectNoNetwork } from '../../test/net'
import { fillInwardBase, openRates, saveInward } from '../../test/fill'

vi.mock('@/services/supabaseClient', async () => (await import('../../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => { resetStub(); seedMasterData() })
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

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
  })

  it('setting ₹/MT: Bill rate follows it (label and per-kg storage); Basic rate stays labelled ₹/kg', async () => {
    fixtures['app_settings'] = [{ id: 'default', rate_unit: '₹/MT' }]
    const { user, container } = await open('admin')
    await waitFor(() => expect(screen.getByLabelText('Bill rate (₹/MT)')).toBeTruthy())
    await openRates(user)
    expect(screen.getByText('Basic rate (₹/kg)')).toBeTruthy()
    await fillInwardBase(user, container)
    await user.type(screen.getByLabelText('Bill rate (₹/MT)'), '44000') // invoice 44,000 per MT
    await saveInward(user)
    await waitFor(() => expect(writesTo('bill_settlements', 'insert')).toHaveLength(1))
    expect(writesTo('bill_settlements', 'insert')[0].payload).toMatchObject({ bill_rate: 44, quantity_mt: 4 })
  })
})
