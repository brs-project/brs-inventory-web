// @vitest-environment jsdom
/**
 * Four faults found in the Inward and Dispatch audit: a cancelled dispatch saved as Dispatched, a reprinted slip with
 * invented figures, slip numbers restarting at 1001, and one lorry's tare staying for another.
 */
import { createElement } from 'react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { getISTTodayDateString } from '@lib/dateUtils'
import { IDS, renderApp, seedMasterData } from '../../test/harness'
import { failReads, fixtures, resetStub, writesTo } from '../../test/supabaseStub'
import { expectNoNetwork } from '../../test/net'
import { fillInwardBase, inputUnder, saveInward } from '../../test/fill'

vi.mock('@/services/supabaseClient', async () => (await import('../../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => { resetStub(); seedMasterData() })
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

const today = getISTTodayDateString()
const slip = (n: number | string) => `WB-${today.replace(/-/g, '')}-${n}`
let n = 0
const entry = (o: object = {}) => ({
  id: `00000000-0000-4000-8000-0000000002${String(++n).padStart(2, '0')}`, transaction_date: today, transaction_type: 'INWARD', status: 'Completed',
  party_id: IDS.party, quality_grade_id: IDS.grade, lorry_number: 'ZZSEED-OLD', weight_mt: 4, bill_type: null, bill_to: null, bill_to_target: null,
  transporter_id: null, transporters: null, invoice_no: null, created_at: `${today}T00:00:00Z`, updated_at: `${today}T00:00:00Z`,
  parties: { id: IDS.party, name: 'ZZSEED Metals Pvt Ltd', code: 'ZZS1', city: 'Pune' }, quality_grades: { id: IDS.grade, name: 'ZZSEED-HMS1', hsn_code: '7204' }, ...o,
})

describe('Dispatch edit: the chosen status is the one saved', () => {
  async function editAndUpdate(from: string, pick: string | null, button = /Update Dispatch/) {
    const user = userEvent.setup()
    const { DispatchEntryForm } = await import('../../components/dispatch/DispatchEntryForm')
    const initialData = {
      id: '00000000-0000-4000-8000-0000000000f1', dispatch_date: '2026-12-20', quality_id: IDS.grade, lorry_number: 'ZZSEED-L2', bill_weight: 4, party_id: IDS.party,
      bill_number: 'ZZSEED-PB-1', transporter: 'ZZSEED Roadways', dispatch_bill_number: 'ZZSEED-DB-1', status: from, created_by: 'x', created_at: '', updated_at: '',
    }
    renderApp(createElement(DispatchEntryForm, { isEdit: true, initialData: initialData as never }), 'operator')
    await waitFor(() => expect(screen.getAllByText(/Update Dispatch/).length).toBeGreaterThan(0))
    if (pick) await user.click(screen.getByRole('button', { name: pick }))
    await user.click(screen.getAllByRole('button', { name: button })[0])
    await waitFor(() => expect(writesTo('dispatch_records', 'update')).toHaveLength(1))
    return (writesTo('dispatch_records', 'update')[0].payload as { status: string }).status
  }
  it('Cancelled, then Update Dispatch, saves cancelled', async () => expect(await editAndUpdate('dispatched', 'Cancelled')).toBe('cancelled'))
  it('Cancelled, then Update on a phone, saves cancelled', async () => expect(await editAndUpdate('dispatched', 'Cancelled', /^Update$/)).toBe('cancelled'))
  it('correcting a cancelled dispatch does not bring it back', async () => expect(await editAndUpdate('cancelled', null)).toBe('cancelled'))
  it('a draft is sent out by choosing Dispatched', async () => expect(await editAndUpdate('draft', 'Dispatched')).toBe('dispatched'))
})

describe('Dispatch edit: an own-vehicle dispatch needs no transporter', () => {
  async function edit(record: { transporter: string; transporter_id: string | null }, act: (user: UserEvent) => Promise<void> = async () => {}) {
    const user = userEvent.setup()
    const { DispatchEntryForm } = await import('../../components/dispatch/DispatchEntryForm')
    const initialData = {
      id: '00000000-0000-4000-8000-0000000000f1', dispatch_date: '2026-12-20', quality_id: IDS.grade, lorry_number: 'ZZSEED-L2', bill_weight: 4, party_id: IDS.party,
      bill_number: 'ZZSEED-PB-1', dispatch_bill_number: 'ZZSEED-DB-1', status: 'dispatched', created_by: 'x', created_at: '', updated_at: '', ...record,
    }
    renderApp(createElement(DispatchEntryForm, { isEdit: true, initialData: initialData as never }), 'operator')
    await waitFor(() => expect(screen.getAllByText(/Update Dispatch/).length).toBeGreaterThan(0))
    const shown = (document.querySelector('#dispatch-transporter') as HTMLElement).textContent
    await act(user)
    await user.click(screen.getAllByRole('button', { name: /Update Dispatch/ })[0])
    await waitFor(() => expect(writesTo('dispatch_records', 'update')).toHaveLength(1))
    return { shown, row: writesTo('dispatch_records', 'update')[0].payload as Record<string, unknown> }
  }
  const OWN = { transporter: '', transporter_id: null }
  const HIRED = { transporter: 'ZZSEED Roadways', transporter_id: IDS.transporter }
  const choose = (name: RegExp) => async (user: UserEvent) => {
    await user.click(document.querySelector('#dispatch-transporter') as HTMLElement)
    await user.click(await screen.findByRole('option', { name }))
  }
  it('saves an edit and stays Own vehicle', async () => {
    const { shown, row } = await edit(OWN)
    expect(shown).toContain('Own vehicle')
    expect(row).toMatchObject({ transporter_id: null, status: 'dispatched', bill_wt_mt: 4 })
  })
  it('can be cancelled, and stays Own vehicle', async () => {
    const { row } = await edit(OWN, (user) => user.click(screen.getByRole('button', { name: 'Cancelled' })))
    expect(row).toMatchObject({ transporter_id: null, status: 'cancelled' })
  })
  it('a hired lorry can be changed to Own vehicle', async () => expect((await edit(HIRED, choose(/^Own vehicle/))).row).toHaveProperty('transporter_id', null))
  it('an own vehicle can be given a transporter', async () => expect((await edit(OWN, choose(/ZZSEED Roadways/))).row).toHaveProperty('transporter_id', IDS.transporter))
  it('a saved transporter whose name cannot be read is left as it is, never turned into Own vehicle', async () => {
    const { shown, row } = await edit({ transporter: '', transporter_id: IDS.transporter })
    expect(shown).toContain('Not available')
    expect(row).not.toHaveProperty('transporter_id')
  })
})

describe('View slip: only what was saved', () => {
  async function openSlip(row: object) {
    fixtures['inventory_transactions'] = [entry(row)]
    const user = userEvent.setup()
    const { container } = renderApp(createElement((await import('../../pages/inventory/InventoryHub')).default), 'operator')
    await user.click(await screen.findByRole('button', { name: /View slip/ }))
    const sheet = document.querySelector('#printable-weighbridge-slip') as HTMLElement
    const rows = Object.fromEntries(Array.from(sheet.querySelectorAll('dl > div')).map((d) => [d.querySelector('dt')?.textContent, d.querySelector('dd')?.textContent]))
    return { sheet, rows, register: container.querySelector('tbody') as HTMLElement }
  }
  it('gross, tare, deduction and time were never stored: Not available, with the reason', async () => {
    const { sheet, rows } = await openSlip({ invoice_no: slip(1001) })
    expect(rows).toMatchObject({ 'Gross weight': 'Not available', 'Tare weight': 'Not available', Deduction: 'Not available' })
    expect(sheet.textContent).toContain('Time not available')
    expect(sheet.textContent).toContain('are not kept with the entry')
    expect(sheet.textContent).not.toMatch(/10\.500|14\.500|12:00/)
    expect(sheet.textContent).toContain('4.000 MT')
  })
  it('shows the saved transporter, bill type and godown bay', async () => {
    const { rows } = await openSlip({ transporter_id: IDS.transporter, transporters: { name: 'ZZSEED Roadways' }, bill_type: 'C', bill_to: 'Godown', bill_to_target: 'Bay 2' })
    expect(rows).toMatchObject({ Transporter: 'ZZSEED Roadways', 'Type of bill': 'C', 'Godown bay': 'Bay 2' })
  })
  it('shows the saved Ship to address, and no godown bay', async () => {
    const { rows, register } = await openSlip({ bill_to: 'Ship to', bill_to_target: 'ZZSEED Yard, Pune' })
    expect(rows['Ship to']).toBe('ZZSEED Yard, Pune')
    expect(rows).not.toHaveProperty('Godown bay')
    expect(register.textContent).toContain('Ship to')
  })
  it('no bay saved: neither the slip nor the register makes one up', async () => {
    const { rows, register } = await openSlip({})
    expect(rows).toMatchObject({ 'Godown bay': 'Not available', Transporter: 'Own vehicle', 'Type of bill': 'Not set' })
    expect(register.textContent).not.toMatch(/Main Yard|Bay \d|Open Lot/)
  })
  it('a transporter that cannot be named is not called Own vehicle; a missing slip number is not made up', async () => {
    const { rows, sheet } = await openSlip({ transporter_id: IDS.transporter })
    expect(rows.Transporter).toBe('Not available')
    expect(sheet.textContent).toContain('Slip no. not available')
    expect(sheet.textContent).not.toContain('WB-')
  })
})

async function openAdd() {
  const user = userEvent.setup()
  const { container } = renderApp(createElement((await import('../../pages/inventory/AddTransaction')).AddTransaction), 'operator')
  await waitFor(() => expect(screen.getByText('Lorry no.')).toBeTruthy())
  return { user, container }
}

describe('Inward slip numbers', () => {
  const savedSlips = () => writesTo('inventory_transactions', 'insert').map((w) => (w.payload as { invoice_no: string }).invoice_no)
  it('carries on from the last slip already saved today', async () => {
    fixtures['inventory_transactions'] = [entry({ invoice_no: slip(1007) }), entry({ invoice_no: slip(1003) }), entry({ invoice_no: 'WB-20200101-4000' })]
    const { user, container } = await openAdd()
    await fillInwardBase(user, container); await saveInward(user)
    expect(savedSlips()).toEqual([slip(1008)])
  })
  it('counts a slip someone else saved after this page was opened, and prints the number it saved', async () => {
    const { user, container } = await openAdd()
    await fillInwardBase(user, container)
    fixtures['inventory_transactions'] = [entry({ invoice_no: slip(1001) })]
    await saveInward(user)
    expect(savedSlips()).toEqual([slip(1002)])
    expect(document.querySelector('#printable-weighbridge-slip')?.textContent).toContain(slip(1002))
  })
  it('if the last number cannot be read, nothing is saved and the entry stays on screen', async () => {
    const { user, container } = await openAdd()
    await fillInwardBase(user, container)
    failReads.set('inventory_transactions', { message: 'ZZSEED read failed' })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(container.textContent).toContain('Could not save.'))
    expect(savedSlips()).toEqual([])
    expect((screen.getByPlaceholderText('MH12AB1234') as HTMLInputElement).value).toBe('ZZSEED-LORRY-1')
  })
})

describe('Inward tare follows the lorry', () => {
  const HINT = 'Filled from this lorry’s last visit.'
  const lorry = async (user: UserEvent, plate: string) => {
    const box = screen.getByPlaceholderText('MH12AB1234')
    await user.clear(box); await user.type(box, plate)
  }
  async function start() {
    fixtures['vehicles'] = [{ plate_number: 'MH12ZZ0001', last_known_tare_weight: 6100 }, { plate_number: 'MH12ZZ0002', last_known_tare_weight: 7200 }]
    const { user, container } = await openAdd()
    const tare = () => inputUnder(container, 'Tare weight (MT)')
    await lorry(user, 'MH12ZZ0001')
    await waitFor(() => expect(Number(tare().value)).toBe(6.1))
    return { user, container, tare }
  }
  it('another known lorry brings its own tare', async () => {
    const { user, tare } = await start()
    await lorry(user, 'MH12ZZ0002')
    await waitFor(() => expect(Number(tare().value)).toBe(7.2))
  })
  it('a lorry with no known tare leaves the box empty, without the hint', async () => {
    const { user, container, tare } = await start()
    expect(within(container).queryByText(HINT)).toBeTruthy()
    await lorry(user, 'MH12ZZ0009')
    await waitFor(() => expect(tare().value).toBe(''))
    expect(within(container).queryByText(HINT)).toBeNull()
  })
  it('a cleared box is filled for the next lorry, and still follows after that', async () => {
    const { user, tare } = await start()
    await user.clear(tare())
    await lorry(user, 'MH12ZZ0002')
    await waitFor(() => expect(Number(tare().value)).toBe(7.2))
    await lorry(user, 'MH12ZZ0009')
    await waitFor(() => expect(tare().value).toBe(''))
  })
  it('a tare the operator typed is kept', async () => {
    const { user, tare } = await start()
    await user.clear(tare()); await user.type(tare(), '6.5')
    await lorry(user, 'MH12ZZ0002')
    expect(Number(tare().value)).toBe(6.5)
  })
})
