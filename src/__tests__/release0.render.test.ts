// @vitest-environment jsdom
/** Release 0: what the screens show and offer when the invoice rate is missing. No network. */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ role: 'admin', ticket: null as unknown }))
vi.mock('@hooks/useAuth', () => ({ useAuth: () => ({ user: { role: session.role } }) }))
vi.mock('@hooks/useMasterData', () => ({ useVehicles: () => ({ vehicles: [] }) }))
vi.mock('@/hooks/usePartyRates', () => ({ usePartyRateLookup: () => ({ rate: null, notFound: false, isLoading: false }) }))
vi.mock('@hooks/useInventory', () => ({ useInventory: () => ({ getTransactionById: () => session.ticket }) }))
vi.mock('@components/inventory/TransactionForm', () => ({ TransactionForm: () => 'EDIT FORM' }))
vi.mock('@/services/masterRatesService', () => ({ fetchRateMap: async () => new Map() }))
vi.mock('@/services/supabaseClient', () => {
  const empty = Promise.resolve({ data: [], error: null })
  const c = { select: () => Object.assign(Promise.resolve({ data: [], error: null }), { order: () => empty }) }
  const client = { from: () => c }
  return { default: client, supabase: client }
})

import type { BillEntry } from '@types'
import { BillTable } from '@components/billing/BillTable'
import { BillDetailDrawer } from '@components/billing/BillDetailDrawer'
import { MarkAsPaidModal } from '@components/billing/MarkAsPaidModal'
import { BillSuccessCard } from '@components/billing/BillSuccessCard'
import { BillEntryForm } from '@components/billing/BillEntryForm'
import { EditTransaction } from '../pages/inventory/EditTransaction'
import { prepareBillExportRows } from '../lib/reportConfigs'
import { dealExportRows, statementLines, summarizeDealsByItem } from '../lib/rateDifference'

const P = '11111111-1111-4111-8111-111111111111'
const G = '22222222-2222-4222-8222-222222222222'
const rated: BillEntry = {
  id: 'r', bill_date: '2026-12-01', party_id: P, party_code: 'C-1', quality_id: G, lorry_number: 'L1', quantity_mt: 10, quantity_kg: 10000,
  bill_rate: 38, actual_rate: 40, rate_difference: 2, rtgs_amount: 20000, billing_type: 'under', payment_status: 'pending',
  created_by: 'x', created_at: '2026-12-01T00:00:00Z', updated_at: '', bill_number: 'B-1',
}
const noInvoice: BillEntry = { ...rated, id: 'n', bill_rate: null, rate_difference: null, rtgs_amount: 0, billing_type: 'unrated' }
/** The same bill in an accountant's session. */
const noInvoiceHidden: BillEntry = { ...noInvoice, actual_rate: null, billing_type: 'exact' }
const none = () => {}
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, el))

beforeEach(() => { session.role = 'admin' })
afterEach(cleanup)

describe('a bill with no invoice rate', () => {
  it.each([['admin', noInvoice], ['accountant', noInvoiceHidden]])('list, %s: says it needs one and shows no 0', (role, bill) => {
    session.role = role
    const out = html(createElement(BillTable, { data: [bill], onView: none, onEdit: none, onDelete: none }))
    expect(out).toContain('Needs invoice rate')
    expect(out).not.toMatch(/₹0\.00|>0\.00</)
  })
  it('the list total says how many were left out, for other roles too', () => {
    session.role = 'accountant'
    const out = html(createElement(BillTable, { data: [{ ...rated, actual_rate: null, billing_type: 'exact' }, noInvoiceHidden], onView: none, onEdit: none, onDelete: none }))
    expect(out).toContain('3,80,000.00')
    expect(out).toContain('1 without an invoice rate, left out')
  })
  it.each([[true, noInvoice], [false, noInvoiceHidden]])('details, admin %s: no amount, no settle button, says what is missing', (isAdmin, entry) => {
    const out = html(createElement(BillDetailDrawer, { open: true, onClose: none, entry, isAdmin, onEdit: none, onMarkAsPaid: none, onDelete: none } as never))
    expect(out).toMatch(/invoice rate/i)
    expect(out).not.toMatch(/Mark settled|Record payment|₹0\.00|>0\.00<|no agreed rate/)
  })
  it.each([noInvoice, noInvoiceHidden])('payment dialog is blocked and names the invoice rate', (entry) => {
    const out = html(createElement(MarkAsPaidModal, { open: true, onClose: none, entry, onConfirm: async () => {} }))
    expect(out).toContain('Enter the invoice rate before')
    expect(out).toMatch(/<button type="submit" disabled=""/)
  })
  it('saved card shows no ₹0.00', () => {
    expect(html(createElement(BillSuccessCard, { entry: noInvoice, onAddAnother: none }))).not.toContain('₹0.00')
  })
  it('exports leave it as a dash, and averages leave it out', () => {
    expect(prepareBillExportRows([noInvoice], true)[0]).toMatchObject({ bill_rate: '—' })
    const deal = { bill_id: 'n', bill_date: '2026-12-01', party_id: P, party_name: 'A', item_name: 'HMS', qty: 10, bill_rate: 38, sauda_rate: 40, difference: 2,
      total_amount: 20000, paid_amount: 0, balance_amount: 20000, payment_status: 'pending' }
    const missing = { ...deal, bill_rate: null, difference: null, total_amount: null, balance_amount: null }
    expect(dealExportRows([missing] as never)[0]).toMatchObject({ 'Invoice rate (INR)': '—' })
    expect(summarizeDealsByItem([deal, missing] as never)[0].avgBillRate).toBe(38)
    expect(summarizeDealsByItem([missing] as never)[0].avgBillRate).toBeNull()
    const text = statementLines({ partyName: 'A', rows: [missing], totalDeals: 1, totalQty: 10, totalPayable: 0, totalPaid: 0, netBalance: 0, unratedCount: 1 } as never, 'a', 'b').join('\n')
    expect(text).not.toMatch(/₹null|₹0 \|/)
  })
})

describe('payment dialog', () => {
  it('no longer offers "Part paid", because the part amount was never saved', () => {
    const out = html(createElement(MarkAsPaidModal, { open: true, onClose: none, entry: rated, onConfirm: async () => {} }))
    expect(out).not.toContain('Part paid')
    expect(out).not.toMatch(/Paid on|Remarks/)
    expect(out).not.toMatch(/<button type="submit" disabled=""/)
  })
})

describe('bill form', () => {
  const open = (initialData: BillEntry, onSubmit = vi.fn(async () => {})) => {
    const { container } = render(createElement(MemoryRouter, null, createElement(BillEntryForm, { initialData, onSubmit, isAdmin: true })))
    const input = (end: string) => container.querySelector(`input[id$="${end}"]`) as HTMLInputElement
    return { onSubmit, input, save: () => fireEvent.submit(container.querySelector('form')!) }
  }
  it('editing: a missing invoice rate opens blank and may stay blank', async () => {
    const f = open(noInvoice)
    expect(f.input('-inv').value).toBe('')
    f.save()
    await waitFor(() => expect(f.onSubmit).toHaveBeenCalledTimes(1))
    expect((f.onSubmit.mock.calls as unknown[][])[0][0]).toMatchObject({ actual_rate: 40 })
    expect((f.onSubmit.mock.calls as unknown[][])[0][0]).not.toHaveProperty('payment_status')
  })
  it.each(['0', ''])('a bill that has a rate cannot be saved with "%s"', async (typed) => {
    const f = open(rated)
    fireEvent.change(f.input('-inv'), { target: { value: typed } })
    f.save()
    await waitFor(() => expect(screen.getByText(/invoice rate above 0|Enter the invoice rate/)).toBeTruthy())
    expect(f.onSubmit).not.toHaveBeenCalled()
  })
  it('the bill number cannot be edited on a saved bill, because it is not stored', () => {
    expect(open(rated).input('-billno').readOnly).toBe(true)
  })
})

describe('editing an inward entry', () => {
  const page = (status: string) => {
    session.ticket = { id: 't', status, transaction_date: '2026-12-01', bill_number: 'WB-1', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' }
    render(createElement(MemoryRouter, { initialEntries: ['/inventory/edit/t'] },
      createElement(Routes, null, createElement(Route, { path: '/inventory/edit/:id', element: createElement(EditTransaction) }))))
    return document.body.textContent ?? ''
  }
  it('a cancelled entry cannot be edited back to life', () => {
    const text = page('cancelled')
    expect(text).not.toContain('EDIT FORM')
    expect(text).toMatch(/cancelled/i)
  })
  it('a completed entry still opens', () => expect(page('completed')).toContain('EDIT FORM'))
})
