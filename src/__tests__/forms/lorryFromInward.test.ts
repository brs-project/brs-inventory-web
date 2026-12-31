// @vitest-environment jsdom
/** "Lorry from Inward" on Add dispatch: fills the lorry number and transporter, and never changes the Inward entry. No network. */
import { createElement } from 'react'
import userEvent from '@testing-library/user-event'
import { fireEvent, screen, waitFor, cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IDS, renderApp, seedMasterData, type Role } from '../../test/harness'
import { failReads, fixtures, resetStub, writes, writesTo } from '../../test/supabaseStub'
import { expectNoNetwork } from '../../test/net'
import { INWARD_LORRY_COLUMNS, lorriesFromInward, type InwardLorryRow } from '../../lib/lorryFromInward'
import { columnsAreFinancialFree } from '../../lib/partyAutofill'

vi.mock('@/services/supabaseClient', async () => (await import('../../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

const TODAY = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const YESTERDAY = new Date(Date.parse(`${TODAY}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
const inward = (id: string, over: Partial<InwardLorryRow> = {}): InwardLorryRow => ({
  id, lorry_number: 'ZZ12AB0001', transporter_id: null, transaction_date: TODAY, created_at: `${TODAY}T04:00:00Z`, status: 'Completed', transporter: null, ...over,
})
const ids = (rows: InwardLorryRow[], out: Parameters<typeof lorriesFromInward>[1] = []) => lorriesFromInward(rows, out, YESTERDAY).map((l) => l.id)

describe('which lorries are listed', () => {
  it('today and yesterday, newest first; not older, draft, cancelled or without a number', () => {
    expect(ids([
      inward('old', { lorry_number: 'ZZ1', transaction_date: '2020-01-01' }),
      inward('yesterday', { lorry_number: 'ZZ2', transaction_date: YESTERDAY, created_at: `${YESTERDAY}T04:00:00Z` }),
      inward('draft', { lorry_number: 'ZZ3', status: 'Draft' }),
      inward('cancelled', { lorry_number: 'ZZ4', status: 'Cancelled' }),
      inward('blank', { lorry_number: '  ' }),
      inward('none', { lorry_number: null }),
      inward('today', { lorry_number: 'ZZ5' }),
    ])).toEqual(['today', 'yesterday'])
  })
  it('a lorry that came twice is listed once, with its latest entry', () => {
    expect(ids([inward('first'), inward('second', { lorry_number: 'zz-12 ab 0001', created_at: `${TODAY}T05:00:00Z` })])).toEqual(['second'])
  })
  it('a lorry dispatched since is not listed, however its number was typed', () => {
    expect(ids([inward('a')], [{ lorry_no: 'ZZ-12 AB-0001', created_at: `${TODAY}T05:00:00Z`, status: 'dispatched' }])).toEqual([])
  })
  it('a dispatch before the Inward, a cancelled dispatch or another lorry does not hide it', () => {
    expect(ids([inward('a')], [
      { lorry_no: 'ZZ12AB0001', created_at: `${TODAY}T03:00:00Z`, status: 'dispatched' },
      { lorry_no: 'ZZ12AB0001', created_at: `${TODAY}T05:00:00Z`, status: 'cancelled' },
      { lorry_no: 'ZZ12AB0002', created_at: `${TODAY}T05:00:00Z`, status: 'dispatched' },
    ])).toEqual(['a'])
  })
  it('an earlier Inward does not come back once the lorry has been dispatched', () => {
    expect(ids([inward('first'), inward('second', { created_at: `${TODAY}T05:00:00Z` })], [{ lorry_no: 'ZZ12AB0001', created_at: `${TODAY}T06:00:00Z`, status: null }])).toEqual([])
  })
  it('asks for no rate or amount', () => {
    expect(columnsAreFinancialFree(INWARD_LORRY_COLUMNS)).toBe(true)
  })
})

const WITH_T = inward('i1', { lorry_number: 'ZZ12AB0001', transporter_id: IDS.transporter, transporter: { name: 'ZZSEED Roadways' } })
const OWN = inward('i2', { lorry_number: 'ZZ12AB0002', created_at: `${TODAY}T03:00:00Z` })
const GONE = inward('i3', { lorry_number: 'ZZ12AB0003', created_at: `${TODAY}T02:00:00Z`, transporter_id: 'closed', transporter: { name: 'ZZSEED Closed' } })

async function open(role: Role = 'operator') {
  const { AddDispatch } = await import('../../pages/dispatch/AddDispatch')
  const { container } = renderApp(createElement(AddDispatch), role)
  await waitFor(() => expect(container.querySelector('[name=lorryNo]')).toBeTruthy())
  const el = (n: string) => container.querySelector(`[name=${n}]`) as HTMLInputElement
  const pick = (v: string) => fireEvent.change(el('inwardLorry'), { target: { value: v } })
  return { container, el, pick, user: userEvent.setup() }
}
const ready = (el: (n: string) => HTMLInputElement) => waitFor(() => expect(el('inwardLorry').querySelectorAll('option').length).toBeGreaterThan(1))

beforeEach(() => { resetStub(); seedMasterData(); fixtures['inventory_transactions'] = [WITH_T, OWN, GONE] })
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

describe('the picker on Add dispatch', () => {
  it.each(['admin', 'manager', 'operator'] as Role[])('%s: fills lorry and transporter only, saves a new dispatch and writes nothing to Inward', async (role) => {
    const { el, pick, user } = await open(role); await ready(el)
    const date = el('dispatchDate').value
    pick('i1')
    expect(el('lorryNo').value).toBe('ZZ12AB0001')
    expect(el('transporterId').value).toBe(IDS.transporter)
    expect([el('partyId').value, el('qualityGradeId').value, el('billWtMt').value, el('dispatchDate').value]).toEqual(['', '', '', date])
    fireEvent.change(el('partyId'), { target: { value: IDS.party } })
    fireEvent.change(el('qualityGradeId'), { target: { value: IDS.grade } })
    fireEvent.change(el('billWtMt'), { target: { value: '4' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(writesTo('dispatch_records', 'insert')).toHaveLength(1))
    expect(writes).toHaveLength(1)
    const row = writes[0].payload as Record<string, unknown>
    expect(row).toMatchObject({ lorry_no: 'ZZ12AB0001', transporter_id: IDS.transporter, bill_wt_mt: 4 })
    expect(Object.keys(row).sort()).toEqual(['bill_wt_mt', 'dispatch_date', 'lorry_no', 'outward_bill_no', 'party_id', 'purchase_bill_no', 'quality_grade_id', 'status', 'transporter_id'])
    await waitFor(() => expect(el('inwardLorry').value).toBe(''))
  })
  it('an own vehicle stays Own vehicle, even when the buyer\u2019s last dispatch had a transporter', async () => {
    fixtures['dispatch_records'] = [{ quality_grade_id: IDS.grade, transporter_id: IDS.transporter, lorry_no: 'ZZ-OTHER', created_at: `${TODAY}T05:00:00Z`, status: 'dispatched' }]
    const { el, pick } = await open(); await ready(el)
    pick('i2')
    fireEvent.change(el('partyId'), { target: { value: IDS.party } })
    await waitFor(() => expect(el('qualityGradeId').value).toBe(IDS.grade)) // the buyer's last grade still fills in
    expect(el('transporterId').value).toBe('')
  })
  it('each lorry shows its number, Inward date and transporter', async () => {
    const { el } = await open(); await ready(el)
    const texts = Array.from(el('inwardLorry').querySelectorAll('option')).map((o) => o.textContent)
    const date = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date())
    expect(texts).toEqual(['Pick a lorry that came in today or yesterday', `ZZ12AB0001 \u00b7 ${date} \u00b7 ZZSEED Roadways`, `ZZ12AB0002 \u00b7 ${date} \u00b7 Own vehicle`, `ZZ12AB0003 \u00b7 ${date} \u00b7 ZZSEED Closed`])
  })
  it('both stay editable; changing the lorry asks to check the transporter', async () => {
    const { container, el, pick } = await open(); await ready(el)
    pick('i1')
    fireEvent.change(el('lorryNo'), { target: { value: 'ZZ-12 AB 0001' } }) // the same lorry
    expect(container.textContent).not.toContain('Check the transporter')
    fireEvent.change(el('lorryNo'), { target: { value: 'ZZ99' } })
    expect(container.textContent).toContain('This is not the lorry picked above. Check the transporter.')
    fireEvent.change(el('transporterId'), { target: { value: '' } })
    expect([el('lorryNo').value, el('transporterId').value]).toEqual(['ZZ99', ''])
  })
  it('un-picking empties only what the pick filled in', async () => {
    const { el, pick } = await open(); await ready(el)
    pick('i1'); fireEvent.change(el('billWtMt'), { target: { value: '4' } }); pick('')
    expect([el('lorryNo').value, el('transporterId').value, el('billWtMt').value]).toEqual(['', '', '4'])
    pick('i1'); fireEvent.change(el('lorryNo'), { target: { value: 'ZZ99' } }); pick('')
    expect(el('lorryNo').value).toBe('ZZ99')
  })
  it('a transporter that is no longer active is named, not silently saved', async () => {
    const { container, el, pick } = await open(); await ready(el)
    pick('i3')
    expect(el('transporterId').value).toBe('')
    expect(container.textContent).toContain('ZZSEED Closed is not an active transporter. Pick the right one.')
  })
  it('typing starts at Date as before; Enter on the picker moves there', async () => {
    const { el, user } = await open(); await ready(el)
    expect((document.activeElement as HTMLInputElement).name).toBe('dispatchDate')
    el('inwardLorry').focus(); await user.keyboard('{Enter}')
    expect((document.activeElement as HTMLInputElement).name).toBe('dispatchDate')
  })
  it('Clear also clears the pick', async () => {
    const { el, pick, user } = await open(); await ready(el)
    pick('i1'); await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect([el('inwardLorry').value, el('lorryNo').value, el('transporterId').value]).toEqual(['', '', ''])
  })
  it('says so when there is nothing to pick, or when the list cannot be read; typing still works', async () => {
    fixtures['inventory_transactions'] = []
    const a = await open()
    await waitFor(() => expect(a.container.textContent).toContain('No lorry waiting from today or yesterday. Type the number below.'))
    cleanup()
    failReads.set('inventory_transactions', { message: 'connection lost' })
    const b = await open()
    await waitFor(() => expect(b.container.textContent).toContain('The Inward lorries could not be loaded. Type the number below.'))
    fireEvent.change(b.el('lorryNo'), { target: { value: 'zz1' } })
    expect(b.el('lorryNo').value).toBe('ZZ1')
  })
})
