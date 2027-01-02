// @vitest-environment jsdom
/** What the billing screens print for a bill with no agreed rate. Rendered to plain HTML; no browser and no network. */
import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const session = vi.hoisted(() => ({ role: 'admin' }))
vi.mock('@hooks/useAuth', () => ({ useAuth: () => ({ user: { role: session.role } }) }))
vi.mock('@hooks/useMasterData', () => ({ useVehicles: () => ({ vehicles: [] }) }))
vi.mock('@/hooks/usePartyRates', () => ({ usePartyRateLookup: () => ({ rate: null, notFound: false, isLoading: false }) }))
vi.mock('@/services/supabaseClient', () => ({ default: {}, supabase: {} }))

import type { BillEntry } from '@types'
import { BillTable } from '@components/billing/BillTable'
import { BillDetailDrawer } from '@components/billing/BillDetailDrawer'
import { MarkAsPaidModal } from '@components/billing/MarkAsPaidModal'
import { BillSuccessCard } from '@components/billing/BillSuccessCard'
import { BillEntryForm } from '@components/billing/BillEntryForm'
import { QuickSettleModal } from '@components/inventory/hub/QuickSettleModal'
import { PendingTable } from '@components/billing/pending/PendingTable'

const base: BillEntry = {
  id: 'r', bill_date: '2026-12-01', party_id: 'p', party_code: 'C-1', quality_id: 'q', lorry_number: 'L1', quantity_mt: 10, quantity_kg: 10000,
  bill_rate: 38, actual_rate: 40, rate_difference: 2, rtgs_amount: 20000, billing_type: 'under', payment_status: 'pending',
  created_by: 'x', created_at: '2026-12-01T00:00:00Z', updated_at: '', bill_number: 'B-1',
}
const unrated: BillEntry = { ...base, id: 'u', actual_rate: null, rate_difference: null, rtgs_amount: 0, billing_type: 'unrated' }
const zero: BillEntry = { ...base, id: 'z', actual_rate: 0, rate_difference: -38, rtgs_amount: -380000, billing_type: 'over' }
/** What an accountant's session holds: the rate is hidden, not missing. */
const hidden: BillEntry = { ...unrated, id: 'h', billing_type: 'exact' }
const none = () => {}
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, el))
const table = (data: BillEntry[]) => html(createElement(BillTable, { data, onView: none, onEdit: none, onDelete: none }))
const drawer = (entry: BillEntry, isAdmin = true) => html(createElement(BillDetailDrawer, { open: true, onClose: none, entry, isAdmin, onEdit: none, onMarkAsPaid: none }))

/** The windows open on top of the page, so they are read from there. */
const windowHtml = (el: ReturnType<typeof createElement>) => {
  render(el)
  const out = document.body.innerHTML
  cleanup()
  return out
}

beforeEach(() => { session.role = 'admin' })

describe('bills list', () => {
  it('shows "Not available" and names the bill beside the total, at the invoice rate', () => {
    const out = table([base, unrated])
    expect(out.match(/Not available/g)).toHaveLength(3)
    expect(out).toContain('1 not rated, ₹3,80,000.00 at invoice rate')
    expect(out).toContain('20,000.00')
    expect(out).not.toContain('>0.00<')
  })
  it('a real 0 is still shown as 0.00, with no note', () => {
    const out = table([zero])
    expect(out).toContain('0.00')
    expect(out).not.toMatch(/not rated|not available/i)
  })
  it('other roles see nothing about it', () => {
    session.role = 'accountant'
    expect(table([hidden])).not.toMatch(/not rated|not available/i)
  })
})

describe('pending table', () => {
  it('the average and the amount leave the unrated bill out, with the count', () => {
    const out = html(createElement(PendingTable, { data: [base, unrated], selectedIds: [], onToggleSelectAll: none, onToggleSelectRow: none, onView: none, onEdit: none, onDelete: none, onMarkAsPaid: none, isFiltered: false }))
    expect(out).toContain('+₹2.00')
    expect(out).not.toContain('+₹1.00')
    expect(out).toContain('1 not rated, left out')
    expect(out).not.toContain('Exact ₹0.00')
  })
})

describe('bill details', () => {
  it('unrated: no amount, no "matches" text and no settle button', () => {
    const out = drawer(unrated)
    expect(out).toContain('Not available')
    expect(out).not.toMatch(/matches the agreed rate|Nothing to pay|Mark settled|Record payment|₹0\.00/)
    expect(out).toContain('Needs agreed rate')
  })
  it('rated: payment button stays', () => expect(drawer(base)).toContain('Record payment'))
  it('other roles see nothing about it', () => expect(drawer(hidden, false)).not.toMatch(/not rated|not available/i))
})

describe('settling', () => {
  const modal = (entry: BillEntry) => html(createElement(MarkAsPaidModal, { open: true, onClose: none, entry, onConfirm: async () => {} }))
  it('the paid dialog is blocked with the reason', () => {
    expect(modal(unrated)).toMatch(/Enter the agreed rate/)
    expect(modal(unrated)).toMatch(/<button type="submit" disabled=""/)
    expect(modal(base)).not.toMatch(/<button type="submit" disabled=""/)
  })
  const quick = (actual_rate: number | null, isAdmin = true) =>
    windowHtml(createElement(QuickSettleModal, { open: true, onClose: none, onSuccess: none, isAdmin, item: { id: 'h', bill_date: '2026-12-01', lorry_no: 'L1', party_id: 'p', quality_grade_id: null, parties: { name: 'P' }, quality_grades: { name: 'G' }, quantity_mt: 10, quantity_kg: 10000, actual_rate, bill_rate: 38, payment_status: 'pending' } }))
  it('Hub dialog: no made-up difference, and the rate may stay blank', () => {
    expect(quick(null)).toContain('Not available')
    expect(quick(null)).not.toContain('₹-')
    expect(/<input id="modal-sauda-rate"[^>]*>/.exec(quick(null))?.[0]).not.toContain('required')
    expect(/<input id="modal-sauda-rate"[^>]*>/.exec(quick(40))?.[0]).toContain('required')
    expect(quick(null, false)).not.toMatch(/not rated|not available/i)
  })
})

describe('bill form and saved card', () => {
  const form = (initialData: BillEntry) => html(createElement(BillEntryForm, { initialData, onSubmit: async () => {}, isAdmin: true }))
  const rateInput = (s: string) => /<input id="[^"]*-agr"[^>]*>/.exec(s)?.[0] ?? ''
  it('editing: a missing rate opens blank, a real 0 opens as 0', () => {
    expect(rateInput(form(unrated))).toContain('value=""')
    expect(form(unrated)).toContain('Not entered yet')
    expect(rateInput(form(zero))).toContain('value="0"')
  })
  it('saved card: "Not available" for Admin, nothing for a hidden rate', () => {
    const card = (entry: BillEntry) => html(createElement(BillSuccessCard, { entry, onAddAnother: none }))
    expect(card(unrated)).toContain('Not available')
    expect(card(unrated)).not.toMatch(/Exact Match|₹0\.00/)
    expect(card(hidden)).not.toMatch(/Agreed rate|Not available|Exact Match|₹0\.00/)
    expect(card(base)).toContain('₹40.00/kg')
  })
})
