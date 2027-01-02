// @vitest-environment jsdom
/** Admin may save a new bill before the rate is agreed. It is stored empty, shown as "Not available", and has no difference. */
import { createElement } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { IDS, renderApp, seedMasterData } from '../test/harness'
import { fixtures, resetStub, writesTo } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

import { BillDetailDrawer } from '@components/billing/BillDetailDrawer'
import { BillEntryForm } from '@components/billing/BillEntryForm'
import { BillSuccessCard } from '@components/billing/BillSuccessCard'
import { BillTable } from '@components/billing/BillTable'
import { getBillCSVData, getBillExcelConfig, getBillPDFConfig } from '@lib/reportConfigs'
import { createBillSettlement } from '@/services/billingService'
import type { Role } from '../test/harness'
import type { BillEntry } from '@types'

beforeEach(() => { resetStub(); seedMasterData(); localStorage.clear() })
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

const page = () => document.body.textContent ?? ''
const agreedBox = () => screen.getByLabelText('Agreed rate (₹/kg)') as HTMLInputElement
const type = (el: Element, value: string) => fireEvent.change(el, { target: { value } })
const box = (end: string) => document.querySelector(`[id$="-${end}"]`)!

/** 10 MT at an invoice rate of 38, so an invoice amount of 3,80,000. */
const bill = (o: Partial<BillEntry> = {}): BillEntry => ({
  id: 'b1', bill_date: '2026-12-01', bill_number: 'ZZ-1', party_id: IDS.party, party_code: 'ZZS1', quality_id: IDS.grade, lorry_number: 'ZZ01AA0001', quantity_mt: 10, quantity_kg: 10000,
  bill_rate: 38, actual_rate: null, rate_difference: null, rtgs_amount: 0, billing_type: 'unrated', payment_status: 'pending', created_by: 'x', created_at: '2026-12-01T00:00:00Z', updated_at: '', ...o,
})

describe('saving', () => {
  const choose = async (shown: RegExp, option: RegExp) => {
    fireEvent.click((await screen.findAllByText(shown))[0])
    fireEvent.click((await screen.findAllByText(option)).pop()!)
  }
  const fill = async (rate: string | null) => {
    const onSubmit = vi.fn<(data: unknown) => Promise<void>>(async () => {})
    renderApp(createElement(BillEntryForm, { onSubmit, isAdmin: true }), 'admin')
    await choose(/^Search by code or name$/, /ZZSEED Metals/)
    await choose(/^Select grade$/, /^ZZSEED-HMS1$/)
    type(box('qty'), '10')
    type(box('inv'), '38')
    fireEvent.click(screen.getByText('MH12AB1234'))
    type(await screen.findByPlaceholderText('Search or type lorry no.'), 'ZZ01AA0001')
    fireEvent.click(await screen.findByText(/Use custom entry/))
    if (rate !== null) type(agreedBox(), rate)
    return onSubmit
  }
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save bill' }))

  it('a new bill with a blank agreed rate is sent without one', async () => {
    const sent = await fill(null)
    save()
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1))
    expect(sent.mock.calls[0][0]).toMatchObject({ bill_rate: 38, quantity_mt: 10 })
    expect((sent.mock.calls[0][0] as { actual_rate?: unknown }).actual_rate).toBeUndefined()
  })
  it('a typed 0 is still refused', async () => {
    const sent = await fill('0')
    save()
    expect(await screen.findByText('Enter an agreed rate above 0')).toBeTruthy()
    expect(sent).not.toHaveBeenCalled()
  })
  it('the form shows the invoice amount, and no difference', async () => {
    await fill(null)
    const panel = () => screen.getByRole('complementary', { name: 'Calculation' }).textContent ?? ''
    await waitFor(() => expect(panel()).toMatch(/Invoice amount.*3,80,000\.00/))
    expect(panel()).toMatch(/Agreed rate\s*Not available/)
    expect(panel()).toMatch(/Difference\s*Not available/)
    expect(panel()).not.toMatch(/Pay |Recover|Rates match/)
  })
  it('the database gets no agreed rate: not even 0', async () => {
    renderApp(createElement('div'), 'admin')
    fixtures['bill_settlements'] = [{ id: 'b1' }]
    await createBillSettlement({ party_id: IDS.party, quality_grade_id: IDS.grade, bill_date: '2026-12-01', quantity_mt: 10, bill_rate: 38, lorry_no: 'ZZ01AA0001' } as never).catch(() => null)
    const row = writesTo('bill_settlements', 'insert')[0].payload as Record<string, unknown>
    expect(row).toMatchObject({ bill_rate: 38 })
    expect(row).not.toHaveProperty('actual_rate')
  })
  it('a saved bill that has an agreed rate cannot be changed to blank', async () => {
    const onSubmit = vi.fn(async () => {})
    renderApp(createElement(BillEntryForm, { initialData: bill({ actual_rate: 40, rate_difference: 2, rtgs_amount: 20000, billing_type: 'under' }), onSubmit, isAdmin: true }), 'admin')
    await waitFor(() => expect(agreedBox().value).toBe('40'))
    type(agreedBox(), '')
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Enter the agreed rate')).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('showing', () => {
  const none = () => {}
  const screens: [string, (isAdmin: boolean, e: BillEntry) => ReturnType<typeof createElement>][] = [
    ['bill details', (isAdmin, entry) => createElement(BillDetailDrawer, { open: true, onClose: none, entry, isAdmin })],
    ['saved card', (_a, entry) => createElement(BillSuccessCard, { entry, onAddAnother: none })],
  ]
  it.each(screens)('%s: "Not available", no difference, and the invoice amount', (_name, make) => {
    renderApp(make(true, bill()), 'admin')
    expect(page()).toContain('Not available')
    expect(page()).toMatch(/Invoice amount.*3,80,000\.00/)
    expect(page()).not.toMatch(/Not rated|₹0\.00|[^\d]0\.00|matches the agreed/)
  })
  it.each(screens)('%s: with an agreed rate nothing changes', (_name, make) => {
    renderApp(make(true, bill({ actual_rate: 40, rate_difference: 2, rtgs_amount: 20000, billing_type: 'under' })), 'admin')
    expect(page()).not.toMatch(/Not available|Invoice amount/)
  })
  it.each(['manager', 'accountant', 'auditor'] as Role[])('%s is never told the agreed rate is missing', (role) => {
    // What these sessions hold: hidden, not missing.
    const entry = bill({ billing_type: 'exact' })
    for (const [, make] of screens) {
      renderApp(make(false, entry), role)
      expect(page()).not.toMatch(/agreed|Not available/i)
      cleanup()
    }
  })
  it('bills list', () => {
    renderApp(createElement(BillTable, { data: [bill()], onView: none, onEdit: none, onDelete: none }), 'admin')
    const cells = [...document.querySelectorAll('tbody tr:first-child td')].map((c) => c.textContent)
    expect(cells.filter((c) => c === 'Not available')).toHaveLength(3) // agreed rate, difference, amount left
  })
  it('CSV, Excel and PDF: "Not available", never 0', () => {
    const csv = getBillCSVData([bill()], true).data[0] as Record<string, unknown>
    expect(csv).toMatchObject({ bill_rate: 38, actual_rate: 'Not available', rate_difference: 'Not available', rtgs_amount: 'Not available', amount_left: 'Not available' })
    for (const file of [getBillExcelConfig([bill()], undefined, undefined, true), getBillPDFConfig([bill()], undefined, undefined, true)]) {
      expect(file.data[0]).toMatchObject({ actual_rate: 'Not available', rate_difference: 'Not available', to_pay: 'Not available', to_receive: 'Not available' })
    }
    expect(JSON.stringify(getBillCSVData([bill({ billing_type: 'exact' })], false))).not.toMatch(/agreed|Not available|actual_rate/i)
  })
})
