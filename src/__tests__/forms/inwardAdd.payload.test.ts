// @vitest-environment jsdom
/**
 * Phase 1 characterization: what the Inward add form SENDS, per role. Records today's behaviour.
 * Roles that can open /inventory/add (WEIGHT_ROLES): admin, manager, operator.
 * Supabase is stubbed; the network blocker in src/test/setup.ts proves no request is made.
 * Basic rate is recorded as it is: OTHER - owner decision pending (not moved, renamed or reclassified).
 */
import { createElement } from 'react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, cleanup } from '@testing-library/react'
import { IDS, renderApp, seedMasterData, type Role } from '../../test/harness'
import { fixtures, resetStub, rpcCalls, writes, writesTo } from '../../test/supabaseStub'
import { expectNoNetwork } from '../../test/net'
import { FORBIDDEN_KEYS, fillInwardBase, openRates, saveInward } from '../../test/fill'
import { WEIGHT_ROLES } from '@lib/permissions'

vi.mock('@/services/supabaseClient', async () => (await import('../../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

const logged: string[] = []
beforeEach(() => {
  resetStub()
  seedMasterData()
  logged.length = 0
  for (const m of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logged.push(a.map((x) => { try { return JSON.stringify(x) } catch { return String(x) } }).join(' ')) })
  }
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })
afterAll(() => expectNoNetwork(expect as never))

const inputOf = (labelText: string) => (screen.getByText(labelText).closest('.space-y-1\\.5') as HTMLElement).querySelector('input') as HTMLInputElement

async function submit(role: Role, rates: { basic?: string; bill?: string }) {
  const user = userEvent.setup()
  const { container } = renderApp(createElement((await import('../../pages/inventory/AddTransaction')).AddTransaction), role)
  await waitFor(() => expect(screen.getByText('Lorry no.')).toBeTruthy())
  await fillInwardBase(user, container)
  await openRates(user)
  if (rates.bill) await user.type(screen.getByLabelText(/^Bill rate/), rates.bill)
  if (rates.basic) await user.type(inputOf('Basic rate (₹/kg)'), rates.basic)
  await saveInward(user)
  await waitFor(() => expect(writesTo('bill_settlements', 'insert')).toHaveLength(1))
  return {
    txn: writesTo('inventory_transactions', 'insert')[0]?.payload as Record<string, unknown>,
    basicRows: writesTo('inventory_transaction_rates').map((w) => w.payload as Record<string, unknown>),
    bill: writesTo('bill_settlements', 'insert')[0]?.payload as Record<string, unknown>,
  }
}

const everyKey = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) v.forEach((x) => everyKey(x, out))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); everyKey(x, out) }
  return out
}

describe('Inward add: who can open it', () => {
  it('only admin, manager and operator can open /inventory/add', () => {
    expect([...WEIGHT_ROLES].sort()).toEqual(['admin', 'manager', 'operator'])
  })
})

describe('Inward add payload: admin', () => {
  it('sends the invoice rate and the basic rate, and no actual rate', async () => {
    const { txn, basicRows, bill } = await submit('admin', { basic: '40', bill: '42' })
    expect(txn).toMatchObject({ party_id: IDS.party, quality_grade_id: IDS.grade, transaction_type: 'INWARD', weight_mt: 4 })
    expect(txn).not.toHaveProperty('bill_type') // unset: omitted, the column stays NULL
    expect(basicRows).toHaveLength(1)
    expect(basicRows[0]).toMatchObject({ basic_rate_per_kg: 40 })
    expect(bill).toMatchObject({ bill_rate: 42, quantity_mt: 4, party_id: IDS.party })
    expect(Object.keys(bill).sort()).toEqual(['bill_date', 'bill_rate', 'lorry_no', 'notes', 'party_id', 'payment_status', 'quality_grade_id', 'quantity_mt'])
  })
  it('a supplier with a rate contract: nothing is looked up and no rate is saved that the form does not show', async () => {
    fixtures['rpc:get_party_rate'] = [{ contract_id: '00000000-0000-4000-8000-0000000000d1', actual_rate: 44, over_billing_rate: 46 }]
    await submit('admin', { bill: '42' })
    expect(rpcCalls.filter((c) => c.name === 'get_party_rate')).toEqual([])
    const keys = everyKey(writes.map((w) => w.payload))
    for (const k of FORBIDDEN_KEYS) expect(keys).not.toContain(k)
  })
})

describe('Inward add payload: manager', () => {
  it('sends invoice rate and basic rate, and no actual-rate field of any kind', async () => {
    const { txn, basicRows, bill } = await submit('manager', { basic: '40', bill: '42' })
    expect(basicRows).toHaveLength(1)
    expect(basicRows[0]).toMatchObject({ basic_rate_per_kg: 40 })
    expect(bill).toMatchObject({ bill_rate: 42 })
    expect(bill).not.toHaveProperty('actual_rate')
    expect(txn).toBeTruthy()
  })
  it('writes no forbidden key anywhere and logs none', async () => {
    await submit('manager', { basic: '40', bill: '42' })
    const keys = everyKey(writes.map((w) => w.payload))
    for (const k of FORBIDDEN_KEYS) expect(keys).not.toContain(k)
    for (const k of FORBIDDEN_KEYS) expect(logged.join('\n')).not.toContain(k)
  })
})

describe('Inward add payload: operator', () => {
  it('sends no forbidden key and writes no basic-rate row', async () => {
    const { basicRows, bill } = await submit('operator', {})
    expect(basicRows).toHaveLength(0)
    expect(bill).not.toHaveProperty('actual_rate')
    const keys = everyKey(writes.map((w) => w.payload))
    for (const k of FORBIDDEN_KEYS) expect(keys).not.toContain(k)
    for (const k of FORBIDDEN_KEYS) expect(logged.join('\n')).not.toContain(k)
  })
  it('CURRENT BEHAVIOUR: the bill row still carries bill_rate: 0 (the column is NOT NULL)', async () => {
    const { bill } = await submit('operator', {})
    expect(bill).toHaveProperty('bill_rate', 0)
  })
  // Spec says: operator payloads contain no rate keys at all. Today bill_rate: 0 is sent, so this is a known gap.
  it.fails('SPEC GAP: operator payloads contain no rate keys at all', async () => {
    const { bill } = await submit('operator', {})
    expect(Object.keys(bill).filter((k) => /rate/.test(k))).toEqual([])
  })
})

describe('Inward add payload: Basic rate, recorded as is (OTHER - owner decision pending)', () => {
  it('state key basicRatePerKg -> payload key basic_rate_per_kg -> table inventory_transaction_rates.basic_rate_per_kg', async () => {
    const { basicRows } = await submit('manager', { basic: '38.5' })
    expect(basicRows[0]).toMatchObject({ basic_rate_per_kg: 38.5 })
    expect(basicRows[0]).toHaveProperty('transaction_id')
  })
})

describe('Inward add payload: bill type and challan', () => {
  it('an unset bill type is omitted; challan no. is never sent to the database', async () => {
    const { txn } = await submit('manager', {})
    expect(txn).not.toHaveProperty('bill_type')
    expect(JSON.stringify(writes)).not.toMatch(/challan/i)
  })
})

describe('Inward add: the printed slip', () => {
  it('lists the saved entry and has no Challan no. line', async () => {
    await submit('operator', {})
    const slip = await waitFor(() => {
      const el = document.querySelector('#printable-weighbridge-slip')
      expect(el).toBeTruthy()
      return el as HTMLElement
    })
    expect(Array.from(slip.querySelectorAll('dt')).map((d) => d.textContent)).toEqual([
      'Lorry no.', 'Supplier', 'Grade', 'Transporter', 'Type of bill', 'Godown bay', 'Gross weight', 'Tare weight',
    ])
  })
})
