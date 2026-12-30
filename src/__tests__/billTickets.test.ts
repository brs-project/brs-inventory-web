// @vitest-environment jsdom
/** Phase 1: the bill is made from the weighbridge entry by the database. The Supabase client is a stub; no network. */
import { createElement } from 'react'
import userEvent from '@testing-library/user-event'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDS, renderApp, seedMasterData, type Role } from '../test/harness'
import { fillInwardBase, saveInward } from '../test/fill'
import { fixtures, resetStub, rpcCalls, stub, writes, writesTo } from '../test/supabaseStub'
import { createInventoryTransaction } from '../services/inventoryService'
import { UnbilledTickets } from '../components/billing/UnbilledTickets'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

const billCalls = () => rpcCalls.filter((c) => c.name === 'create_bill_from_ticket')
/** Makes one database function answer with an error. */
const refuse = (fn: string, message: string) => {
  const real = stub.rpc
  vi.spyOn(stub, 'rpc').mockImplementation((name: string, args?: unknown) => {
    if (name !== fn) return real(name, args)
    rpcCalls.push({ name, args })
    return Promise.resolve({ data: null, error: { message } }) as never
  })
}
const entry = { transaction_date: '2026-12-01', invoice_no: 'WB-1', party_id: IDS.party, quality_grade_id: IDS.grade, lorry_number: 'L1', weight_mt: 4, transaction_type: 'INWARD' }

beforeEach(() => {
  resetStub()
  seedMasterData()
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('saving an inward entry', () => {
  it.each([['admin', '42', 42], ['manager', '42', 42], ['manager', '', null], ['operator', '', null]] as [Role, string, number | null][])(
    '%s with rate "%s": sends only the ticket and the rate, and inserts no bill', async (role, typed, sent) => {
      const user = userEvent.setup()
      const { container } = renderApp(createElement((await import('../pages/inventory/AddTransaction')).AddTransaction), role)
      await waitFor(() => expect(screen.getByText('Lorry no.')).toBeTruthy())
      await fillInwardBase(user, container)
      if (typed) await user.type(screen.getByLabelText(/^Bill rate/), typed)
      await saveInward(user)
      await waitFor(() => expect(billCalls()).toHaveLength(1))
      expect(billCalls()[0].args).toEqual({ p_inward_id: expect.stringMatching(/^zz-row-/), p_bill_rate: sent })
      expect(writesTo('inventory_transactions', 'insert')).toHaveLength(1)
      expect(writesTo('bill_settlements')).toHaveLength(0)
    })
  it.each([{ status: 'Draft' }, { transaction_type: 'OUTWARD' }])('%o makes no bill', async (o) => {
    await createInventoryTransaction({ ...entry, ...o } as never)
    expect(billCalls()).toHaveLength(0)
  })
  it('the entry stays saved when the bill cannot be made, and the caller is told', async () => {
    refuse('create_bill_from_ticket', 'no')
    expect(await createInventoryTransaction(entry as never)).toMatchObject({ billRowFailed: true, inward_weight: 4 })
    expect(writes.filter((w) => w.op === 'delete')).toHaveLength(0)
  })
})

describe('entries without a bill', () => {
  const ticket = (id: string, may_be_billed = false) => ({ id, transaction_date: '2026-12-01', invoice_no: `WB-${id}`, party_name: 'ZZSEED Metals', grade_name: 'HMS', lorry_number: 'L1', weight_mt: 4, may_be_billed })
  const show = (canCreate: boolean, onCreated = vi.fn()) => { render(createElement(UnbilledTickets, { canCreate, onCreated })); return onCreated }
  /** The loads sit behind one line, which has to be clicked first. */
  const open = async () => userEvent.setup().click(await screen.findByRole('button', { name: /waiting for a bill/ }))

  it('is one closed line with the number of loads, and opens and closes on a click', async () => {
    fixtures['rpc:get_unbilled_tickets'] = [ticket('a'), ticket('c'), ticket('b', true)]
    show(true)
    const line = await screen.findByRole('button', { name: /2 loads waiting for a bill/ })
    expect(line.getAttribute('aria-expanded')).toBe('false')
    expect(line.textContent).toContain('1 to check')
    expect(screen.queryByText('WB-a')).toBeNull()
    await open()
    expect(line.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('WB-a')).toBeTruthy()
    await open()
    expect(screen.queryByText('WB-a')).toBeNull()
  })
  it('one load is "1 load", and none is no line at all', async () => {
    fixtures['rpc:get_unbilled_tickets'] = [ticket('a')]
    show(true)
    expect(await screen.findByRole('button', { name: /^1 load waiting for a bill/ })).toBeTruthy()
    cleanup()
    fixtures['rpc:get_unbilled_tickets'] = []
    show(true)
    await waitFor(() => expect(rpcCalls.filter((c) => c.name === 'get_unbilled_tickets')).toHaveLength(2))
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('makes the bill, with the rate if it was typed, and tells the page', async () => {
    fixtures['rpc:get_unbilled_tickets'] = [ticket('a')]
    const user = userEvent.setup()
    const onCreated = show(true)
    await open()
    await user.type(await screen.findByLabelText('Invoice rate (₹/kg) for WB-a'), '42')
    await user.click(screen.getByRole('button', { name: 'Create bill' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1))
    expect(billCalls()[0].args).toEqual({ p_inward_id: 'a', p_bill_rate: 42 })
  })
  it('an empty rate is sent as empty, never 0', async () => {
    fixtures['rpc:get_unbilled_tickets'] = [ticket('a')]
    show(true)
    await open()
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Create bill' }))
    await waitFor(() => expect(billCalls()[0].args).toEqual({ p_inward_id: 'a', p_bill_rate: null }))
  })
  it.each(['0', '-3'])('a rate of %s is refused before anything is sent', async (typed) => {
    fixtures['rpc:get_unbilled_tickets'] = [ticket('a')]
    const user = userEvent.setup()
    show(true)
    await open()
    await user.type(await screen.findByLabelText('Invoice rate (₹/kg) for WB-a'), typed)
    await user.click(screen.getByRole('button', { name: 'Create bill' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(billCalls()).toHaveLength(0)
  })
  it('a possible old bill is shown for checking, with no button', async () => {
    fixtures['rpc:get_unbilled_tickets'] = [ticket('b', true)]
    show(true)
    await open()
    expect(await screen.findByText(/may already have a bill/i)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Create bill' })).toBeNull()
  })
  it('an auditor sees the list without the button', async () => {
    fixtures['rpc:get_unbilled_tickets'] = [ticket('a')]
    show(false)
    await open()
    expect(await screen.findByText('WB-a')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Create bill' })).toBeNull()
  })
  it('shows the reason when the database refuses', async () => {
    fixtures['rpc:get_unbilled_tickets'] = [ticket('a')]
    refuse('create_bill_from_ticket', 'This entry is already billed.')
    const onCreated = show(true)
    await open()
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Create bill' }))
    expect((await screen.findByRole('alert')).textContent).toContain('This entry is already billed.')
    expect(onCreated).not.toHaveBeenCalled()
  })
  it('says so when the list cannot be loaded, instead of looking empty', async () => {
    refuse('get_unbilled_tickets', 'offline')
    show(true)
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not load/i)
  })
})
