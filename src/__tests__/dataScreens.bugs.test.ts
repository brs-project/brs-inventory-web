// @vitest-environment jsdom
/** Audit bugs on the reports, Settings, the detail boxes and the forms: B7, B9, B13, B14, B18, B19, B25-B28. */
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { IDS, renderApp, seedMasterData } from '../test/harness'
import { failReads, fixtures, refuseWrites, resetStub, writes, writesTo } from '../test/supabaseStub'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.mock('sonner', () => ({ toast: { error: () => {}, success: () => {}, info: () => {}, warning: () => {} } }))

import { AddDispatch } from '../pages/dispatch/AddDispatch'
import { AppSettings } from '../pages/settings/AppSettings'
import { BillEntryForm } from '../components/billing/BillEntryForm'
import { DispatchDetailModal } from '../components/dispatch/DispatchDetailModal'
import { RateDifferenceReport } from '../pages/reports/RateDifferenceReport'
import { SaudaRateReport } from '../pages/reports/SaudaRateReport'
import { TransactionDetailModal } from '../components/inventory/TransactionDetailModal'
import { Transports } from '../pages/master/Transports'
import { mapRowToDispatchEntry } from '../services/dispatchService'
import { mapRowToTransaction } from '../services/inventoryService'
import { dealExportRows, statementLines } from '../lib/rateDifference'
import { fleetExport } from '../lib/fleetExport'

vi.setConfig({ testTimeout: 30_000 })

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const page = () => document.body.textContent ?? ''
const deal = (o = {}) => ({
  bill_id: 'zz1', bill_date: today, party_id: IDS.party, party_name: 'ZZSEED Metals', quality_grade_id: IDS.grade, item_name: 'ZZSEED-HMS1', hsn_code: '7204',
  qty: 10, bill_rate: 38, sauda_rate: 40, paid_amount: 0, payment_status: 'pending', ...o,
})
const button = (name: RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement

beforeEach(() => { resetStub(); seedMasterData() })
afterEach(cleanup)

describe('B7: a report that could not load says so', () => {
  const reports = [
    ['Rate difference', RateDifferenceReport, 'parties'],
    ['Agreed rate', SaudaRateReport, 'quality_grades'],
  ] as const
  it.each(reports)('%s: error with Retry, no figures and no export; Retry works', async (_n, Report) => {
    failReads.set('rpc:get_rate_difference_details', { message: 'connection lost' })
    renderApp(createElement(Report), 'admin')
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not load.*connection lost/)
    expect(page()).not.toMatch(/No deals in this range|0\.000 MT/)
    expect(button(/Export CSV/).disabled).toBe(true)
    failReads.clear()
    fixtures['rpc:get_rate_difference_details'] = [deal()]
    fireEvent.click(button(/Retry/))
    await waitFor(() => expect(page()).toContain('10.000 MT'))
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it.each(reports)('%s: the filter list failing is an error too', async (_n, Report, table) => {
    fixtures['rpc:get_rate_difference_details'] = [deal()]
    failReads.set(table, { message: 'connection lost' })
    renderApp(createElement(Report), 'admin')
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not load/)
  })
})

describe('B28: rate difference dates and money', () => {
  const ISO = /\d{4}-\d{2}-\d{2}/
  const oddMoney = () => (page().match(/₹[\d,]+(\.\d+)?/g) ?? []).filter((m) => !/\.\d{2}$/.test(m))
  it.each(['By supplier', 'By grade', 'All deals'])('%s: DD MMM YYYY and always 2 decimals, printed heading included', async (tab) => {
    fixtures['rpc:get_rate_difference_details'] = [deal({ qty: 8.3062, paid_amount: 0 }), deal({ bill_id: 'zz2', bill_rate: 41.5, paid_amount: 100.5 })]
    const { container } = renderApp(createElement(RateDifferenceReport), 'admin')
    await waitFor(() => expect(page()).toContain('ZZSEED Metals'))
    fireEvent.click(screen.getByRole('tab', { name: tab }))
    if (tab === 'By supplier') fireEvent.click(Array.from(container.querySelectorAll('tbody tr')).find((r) => r.textContent?.includes('ZZSEED Metals')) as Element)
    container.querySelectorAll('style').forEach((s) => s.remove())
    expect(page()).not.toMatch(ISO)
    expect(oddMoney()).toEqual([])
  })
  it('Agreed rate: the printed heading reads DD MMM YYYY', async () => {
    fixtures['rpc:get_rate_difference_details'] = [deal()]
    renderApp(createElement(SaudaRateReport), 'admin')
    await waitFor(() => expect(page()).toContain('10.000 MT'))
    expect(page()).not.toMatch(ISO)
  })
  it('the statement and the CSV follow the same rule', () => {
    const row = { ...deal({ bill_date: '2026-12-05', bill_rate: 38.5 }), difference: 1.5, total_amount: 15000, balance_amount: 15000 }
    const text = statementLines({ partyName: 'A', rows: [row], totalDeals: 1, totalQty: 10, paid: 0, received: 0, toPay: 15000, toReceive: 0, unratedCount: 0 } as never, '2026-12-01', '2026-12-31').join('\n')
    expect(text).toContain('01 Dec 2026 to 31 Dec 2026')
    expect(text).toContain('05 Dec 2026')
    expect(text).not.toMatch(ISO)
    expect((text.match(/₹[\d,]+(\.\d+)?/g) ?? []).filter((m) => !/\.\d{2}$/.test(m))).toEqual([])
    expect(dealExportRows([row] as never)[0]).toMatchObject({ 'Bill Date': '05 Dec 2026', 'Invoice rate (INR)': '38.50', 'Agreed rate (INR)': '40.00', 'Total Amount (INR)': '15000.00', 'Paid Amount (INR)': '0.00' })
  })
})

describe('Settings', () => {
  const stored = { id: 'default', weighbridge_tolerance_kg: 75, require_supervisor_tare_override: false, high_rate_diff_threshold: 500, default_gst_rate: 5, lock_settled_bills: false, default_date_preset: 'TODAY', rate_unit: '₹/kg' }
  it('B9: after a failed load nothing can be saved over the stored values', async () => {
    fixtures['app_settings'] = [stored]
    failReads.set('app_settings', { message: 'connection lost' })
    renderApp(createElement(AppSettings), 'admin')
    await waitFor(() => expect(page()).not.toMatch(/Loading/))
    const save = screen.queryByRole('button', { name: /Save/ })
    if (save) { fireEvent.click(save); await waitFor(() => expect(writesTo('app_settings').length).toBeGreaterThan(0)) }
    expect(writesTo('app_settings')).toEqual([])
    expect(screen.getByRole('alert').textContent).toMatch(/Could not load.*connection lost/)
    failReads.clear()
    fireEvent.click(button(/Retry/))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
  it.each(['admin', 'manager'] as const)('B18, B19, %s: the six unused settings are gone, and the page writes nothing', async (role) => {
    fixtures['app_settings'] = [stored]
    renderApp(createElement(AppSettings), role)
    await waitFor(() => expect(page()).toContain('MT, 0.000'))
    for (const gone of [/tolerance/i, /tare/i, /high rate difference/i, /GST/, /lock settled/i, /starting date/i]) expect(page()).not.toMatch(gone)
    expect(document.querySelectorAll('input, select, [role=switch]')).toHaveLength(0)
    expect(writes).toEqual([])
  })
})

const txnRow = (o = {}) => ({
  id: 'zz-t', transaction_date: '2026-12-20', invoice_no: 'WB-20261220-1001', party_id: IDS.party, quality_grade_id: IDS.grade, lorry_number: 'ZZ01AA0001', weight_mt: 12, weight_kg: 12000,
  transaction_type: 'INWARD', status: 'Completed', created_at: null, updated_at: null, bill_to: 'Godown', bill_to_target: 'Bay 2', ...o,
})
const dispRow = (o = {}) => ({
  id: 'zz-d', dispatch_date: '2026-12-20', quality_grade_id: IDS.grade, party_id: IDS.party, lorry_no: 'ZZ01AA0002', bill_wt_mt: 4, purchase_bill_no: '', outward_bill_no: 'ZZSEED-DB-1',
  transporter_id: null, status: 'dispatched', created_at: null, updated_at: null, parties: { id: IDS.party, name: 'ZZSEED Metals', code: 'ZZS1' }, quality_grades: { id: IDS.grade, name: 'ZZSEED-HMS1' }, ...o,
})

describe('Detail boxes', () => {
  it.each([['Bay 2', { bill_to: 'Godown', bill_to_target: 'Bay 2' }], ['Not available', { bill_to: null, bill_to_target: null }]])('B13: Inward shows the stored place: %s', (place, o) => {
    renderApp(createElement(TransactionDetailModal, { open: true, onClose: () => {}, transaction: mapRowToTransaction(txnRow(o) as never) }), 'admin')
    expect(screen.getByText('Storage Bay:').parentElement?.textContent).toBe(`Storage Bay:${place}`)
    expect(page()).not.toMatch(/Main Yard|Loaded from Godown|RECONCILIATION|Pending Dispatch/i)
    expect(page()).toContain('12.000 MT')
  })
  it('Inward details never start off the side of a phone, which made the whole page twice as wide', () => {
    renderApp(createElement(TransactionDetailModal, { open: true, onClose: () => {}, transaction: mapRowToTransaction(txnRow() as never) }), 'admin')
    expect(screen.getByRole('dialog').classList.contains('slide-in-from-right')).toBe(false)
  })
  it('B25: Dispatch shows nothing that is not stored', () => {
    renderApp(createElement(DispatchDetailModal, { open: true, onClose: () => {}, dispatch: mapRowToDispatchEntry(dispRow() as never) }), 'admin')
    expect(page()).not.toMatch(/Created by|System|Scrap|Gate Notes|remarks/i)
  })
  it('B25: the readers invent no person, code, category or time', () => {
    for (const e of [mapRowToTransaction(txnRow({ quality_grades: { id: IDS.grade, name: 'ZZSEED-HMS1' } }) as never), mapRowToDispatchEntry(dispRow() as never)]) {
      expect(e.created_by).toBe('Not available')
      expect(e.created_at).toBe('')
      expect(e.updated_at).toBe('')
      expect(e.qualities?.quality_code).toBe('')
      expect(e.qualities?.category).toBeUndefined()
    }
  })
})

describe('B25: Transports', () => {
  it('a lorry with no tare says Not available; no "Gate OK"', async () => {
    fixtures['transports'] = [{ id: 't1', vehicle_number: 'ZZ01AA0001', is_active: true, default_tare_weight_mt: null }]
    renderApp(createElement(Transports), 'admin')
    await waitFor(() => expect(page()).toContain('ZZ01AA0001'))
    expect(page()).not.toMatch(/Gate OK|0\.000 MT/)
    expect(page()).toContain('Not available')
  })
  it('the file leaves a missing tare or charge as Not available, never 0', () => {
    const [head, row] = fleetExport([{ id: 't1', vehicle_number: 'ZZ01AA0001', is_active: true }] as never, true)
    for (const h of ['Tare Weight (MT)', 'Freight Rate (INR/MT)', 'Fixed Trip Charge (INR)']) expect(row[head.indexOf(h)]).toBe('Not available')
  })
})

describe('B14: default rate in the bill form', () => {
  it.each(['admin', 'manager'] as const)('%s: none says "No default rate"; one has 2 decimals', async (role) => {
    fixtures['quality_grades'] = [{ id: IDS.grade, name: 'ZZSEED-HMS1' }, { id: 'g2', name: 'ZZSEED-HMS2' }]
    fixtures['quality_grade_rates'] = [{ grade_id: 'g2', default_rate_per_kg: 45.5 }]
    renderApp(createElement(BillEntryForm, { onSubmit: async () => {}, isAdmin: role === 'admin' }), role)
    fireEvent.click(await screen.findByText('Select grade'))
    await screen.findByText('ZZSEED-HMS2')
    expect(page()).toContain('No default rate')
    expect(page()).toContain('₹45.50/kg')
    expect(page()).not.toMatch(/₹0\.00\/kg|₹0\/kg|₹46\/kg/)
  })
})

describe('Add dispatch', () => {
  const open = async () => {
    const out = renderApp(createElement(AddDispatch), 'operator')
    await waitFor(() => expect(out.container.querySelectorAll('[name=partyId] option').length).toBeGreaterThan(1))
    return out.container
  }
  const fill = async (c: HTMLElement) => {
    const user = userEvent.setup()
    await user.type(c.querySelector('[name=lorryNo]') as HTMLInputElement, 'zz01aa0001')
    await user.selectOptions(c.querySelector('[name=partyId]') as HTMLSelectElement, IDS.party)
    await user.selectOptions(c.querySelector('[name=qualityGradeId]') as HTMLSelectElement, IDS.grade)
    await user.type(c.querySelector('[name=billWtMt]') as HTMLInputElement, '4')
    return user
  }
  const saved = () => writesTo('dispatch_records', 'insert').map((w) => (w.payload as { purchase_bill_no: string }).purchase_bill_no)
  it('B26: a blank purchase ref. is saved blank, never made up', async () => {
    const c = await open()
    const user = await fill(c)
    await user.click(button(/^Save$/))
    await waitFor(() => expect(saved()).toEqual(['']))
  })
  it('B26: a typed purchase ref. is saved as typed', async () => {
    const c = await open()
    const user = await fill(c)
    await user.type(screen.getByLabelText('Purchase ref.'), ' INV-77 ')
    await user.click(button(/^Save$/))
    await waitFor(() => expect(saved()).toEqual(['INV-77']))
  })
  it.each(['parties', 'quality_grades', 'transporters'])('B27: if %s cannot load, it says so and Retry works', async (table) => {
    failReads.set(table, { message: 'connection lost' })
    renderApp(createElement(AddDispatch), 'operator')
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not load.*connection lost/)
    expect(screen.queryByRole('button', { name: /^Save$/ })).toBeNull()
    failReads.clear()
    fireEvent.click(button(/Retry/))
    expect(await screen.findByRole('button', { name: /^Save$/ })).toBeTruthy()
  })
  it('B27: a dispatch bill no. used before is named in plain words, and the entry stays', async () => {
    const c = await open()
    const user = await fill(c)
    const no = c.querySelector('[name=outwardBillNo]') as HTMLInputElement
    await user.clear(no); await user.type(no, 'DB-1234')
    refuseWrites['dispatch_records'] = [() => ({ code: '23505', message: 'duplicate key value violates unique constraint "dispatch_records_outward_bill_no_key"' })]
    await user.click(button(/^Save$/))
    await waitFor(() => expect(page()).toContain('Dispatch bill no. DB-1234 is already used. Type another number.'))
    expect(page()).not.toMatch(/duplicate key/)
    expect((c.querySelector('[name=lorryNo]') as HTMLInputElement).value).toMatch(/zz01aa0001/i)
  })
})
