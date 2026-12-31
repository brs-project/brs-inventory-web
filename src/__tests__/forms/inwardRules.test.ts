// @vitest-environment jsdom
/** The database's Inward rules (20261231070000), seen from the screen: a slip number taken at the same moment, and plain reasons for a refusal. */
import { createElement } from 'react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { databaseError } from '@lib/databaseError'
import { getISTTodayDateString } from '@lib/dateUtils'
import { nextSlipNumber } from '@lib/inwardSlip'
import { IDS, renderApp, seedMasterData } from '../../test/harness'
import { failReads, fixtures, refuseWrites, resetStub, rpcCalls, writesTo } from '../../test/supabaseStub'
import { expectNoNetwork } from '../../test/net'
import { fillInwardBase, saveInward } from '../../test/fill'

vi.mock('@/services/supabaseClient', async () => (await import('../../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => { resetStub(); seedMasterData(); vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })
afterAll(() => expectNoNetwork(expect as never))

const T = 'inventory_transactions'
const slip = (n: number) => `WB-${getISTTodayDateString().replace(/-/g, '')}-${n}`
const USED = 'This slip number was already used, maybe by a cancelled or deleted entry. Enter a different number.'
const TAKEN = { code: '23505', message: USED }
const NO_WEIGHT = { code: '23514', message: 'new row for relation "inventory_transactions" violates check constraint "inventory_transactions_inward_weight_check"', details: 'Failing row contains (1b2c, 2026-12-31, ...).' }
/** Someone else saves this number just before the database sees ours. */
const takenBySomeoneElse = (n: number) => () => { fixtures[T] = [{ id: `x${n}`, invoice_no: slip(n) }]; return TAKEN }
const tried = () => writesTo(T, 'insert').map((w) => (w.payload as { invoice_no: string }).invoice_no)

async function openFilled() {
  const user = userEvent.setup()
  const { container } = renderApp(createElement((await import('../../pages/inventory/AddTransaction')).AddTransaction), 'operator')
  await waitFor(() => expect(screen.getByText('Lorry no.')).toBeTruthy())
  await fillInwardBase(user, container)
  return { user, container }
}

describe('two people save at the same moment', () => {
  it('the second one takes the next number, makes one bill, and the slip shows the number it was saved with', async () => {
    refuseWrites[T] = [takenBySomeoneElse(1001)]
    const { user, container } = await openFilled()
    await saveInward(user)
    expect(tried()).toEqual([slip(1001), slip(1002)])
    expect(rpcCalls.filter((c) => c.name === 'create_bill_from_ticket')).toHaveLength(1)
    const sheet = document.querySelector('#printable-weighbridge-slip')?.textContent
    expect(sheet).toContain(slip(1002))
    expect(sheet).not.toContain(slip(1001))
    expect(container.textContent).not.toContain('Could not save')
  })
  it('gives up after 5 tries, says so plainly, and keeps the form', async () => {
    refuseWrites[T] = [1, 2, 3, 4, 5].map((n) => takenBySomeoneElse(1000 + n))
    const { user, container } = await openFilled()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(container.textContent).toContain('Could not save. Other entries are being saved at the same moment. Press Save again.'), { timeout: 5000 })
    expect(tried()).toHaveLength(5)
    expect(rpcCalls.filter((c) => c.name === 'create_bill_from_ticket')).toHaveLength(0)
    expect((screen.getByPlaceholderText('MH12AB1234') as HTMLInputElement).value).toBe('ZZSEED-LORRY-1')
  })
  it('any other refusal is not tried again, and shows no database wording', async () => {
    refuseWrites[T] = [() => NO_WEIGHT]
    const { user, container } = await openFilled()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(container.textContent).toContain('Could not save. The weight must be more than 0.'))
    expect(container.textContent).not.toMatch(/constraint|Failing row|relation/)
    expect(tried()).toHaveLength(1)
  })
})

describe('numbers of deleted entries', () => {
  const READ = 'inward_slip_numbers'
  it('the next number comes after a deleted entry\u2019s, first time', async () => {
    fixtures[T] = [{ id: 'x1', invoice_no: slip(1001) }]
    fixtures[READ] = [{ slip_no: slip(1001) }, { slip_no: slip(1002) }]
    const { user } = await openFilled()
    await saveInward(user)
    expect(tried()).toEqual([slip(1003)])
  })
  it('before the database rule is there, the saved entries are enough', async () => {
    fixtures[T] = [{ id: 'x1', invoice_no: slip(1001) }]
    failReads.set(READ, { code: 'PGRST205', message: 'Could not find the table' })
    const { user } = await openFilled()
    await saveInward(user)
    expect(tried()).toEqual([slip(1002)])
  })
  it('if the used numbers cannot be read, nothing is saved', async () => {
    failReads.set(READ, { message: 'connection lost' })
    const { user, container } = await openFilled()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(container.textContent).toContain('Could not save. The next slip number could not be read.'))
    expect(tried()).toEqual([])
  })
})

describe('editing a saved entry', () => {
  it('a refusal is shown once, and the form stays', async () => {
    const error = vi.spyOn(toast, 'error')
    const reason = 'Stock cannot go below zero. This takes 10.000 MT of HMS1 out, but only 3.000 MT is in stock.'
    refuseWrites[T] = [() => ({ code: '23514', message: reason })]
    const user = userEvent.setup()
    const { TransactionForm } = await import('../../components/inventory/TransactionForm')
    const onSuccess = vi.fn()
    const initialValues = { transaction_date: new Date(getISTTodayDateString()), party_id: IDS.party, quality_id: IDS.grade, vehicle_in_id: 'ZZSEED-L1', bill_number: slip(1001), inward_weight: 4, status: 'completed' as const }
    renderApp(createElement(TransactionForm, { transactionId: 't1', isEditing: true, initialValues, onSuccess } as never), 'operator')
    await user.click((await screen.findAllByRole('button', { name: /Update Transaction/ }))[0])
    await waitFor(() => expect(writesTo(T, 'update')).toHaveLength(1))
    await waitFor(() => expect(error).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 100))
    expect(error.mock.calls.map((c) => c[0])).toEqual([reason])
    expect(onSuccess).not.toHaveBeenCalled()
  })
})

describe('plain reasons', () => {
  it.each([
    [TAKEN, USED],
    [NO_WEIGHT, 'The weight must be more than 0.'],
    [{ code: '23514', message: 'Stock cannot go below zero. This takes 10.000 MT of HMS1 out, but only 3.000 MT is in stock.' }, 'Stock cannot go below zero. This takes 10.000 MT of HMS1 out, but only 3.000 MT is in stock.'],
  ])('%#', (error, words) => {
    const e = databaseError(error)
    expect(e.message).toBe(words)
    expect(e).toMatchObject({ code: error.code })
  })
})

describe('next slip number', () => {
  it('counts a number typed in small letters, which the database treats as the same', () => {
    expect(nextSlipNumber('2026-12-31', ['wb-20261231-1004 ', 'WB-20261231-1002'])).toBe('WB-20261231-1005')
  })
})
