// @vitest-environment jsdom
/** Left over after the shared look: Rate Variance without an agreed rate, the Transports label, and the delete-dispatch question. */
import { createElement } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderApp } from '../test/harness'
import { fixtures, refuseWrites, resetStub } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

import { Topbar } from '@components/layout/Topbar'
import { NAV_GROUPS, activeGroupId, isNavItemActive } from '@lib/navConfig'
import { buildVarianceCsv } from '@lib/rateVariance'
import { dispatchDeleteMessage } from '@lib/dispatchDelete'
import { deleteDispatchRecord } from '@/services/dispatchService'
import { RateVarianceReport } from '../pages/reports/RateVarianceReport'
import type { RateVarianceRow } from '../types/rateVariance'

beforeEach(() => resetStub())
afterEach(() => { cleanup(); vi.restoreAllMocks() })
afterAll(() => expectNoNetwork(expect as never))

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const row = (o: Partial<RateVarianceRow>): RateVarianceRow => ({
  id: 'b1', txn_date: today, lorry_no: 'ZZ-RATED', party_id: 'p1', party_code: 'ZZ1', party_name: 'ZZSEED Metals', party_city: 'Pune', grade_id: 'g1', grade_name: 'HMS',
  bill_type: 'C', bill_type_reason: null, settlement_status: 'Pending', qty_kg: 4000, qty_mt: 4, rate_unit: '₹/kg', actual_rate: 42, bill_rate: 42, rate_diff: 0,
  variance_amount: 0, variance_type: 'MATCHED', contract_status: 'MATCH', valued_not_billed: false, unbilled_value: null, ...o,
})
const noRate = (o: Partial<RateVarianceRow> = {}) => row({ id: 'b2', lorry_no: 'ZZ-NORATE', party_id: 'p2', party_name: 'ZZSEED Norate', actual_rate: null, rate_diff: null, variance_amount: null, variance_type: 'UNRATED', contract_status: 'NO_CONTRACT', ...o })
const unbilled = (o: Partial<RateVarianceRow> = {}) => row({ id: 'b3', lorry_no: 'ZZ-NC', bill_type: 'NC', bill_rate: null, rate_diff: null, variance_amount: null, variance_type: 'UNBILLED', valued_not_billed: true, unbilled_value: 168000, ...o })

describe('Rate Variance without an agreed rate', () => {
  /** What the database answers for these rows: its sums are 0 when there is nothing to add up. */
  function serve(rows: RateVarianceRow[]) {
    const sum = (list: RateVarianceRow[], pick: (r: RateVarianceRow) => number) => list.reduce((t, r) => t + pick(r), 0)
    const totals = (list: RateVarianceRow[]) => ({
      total_qty_kg: sum(list, (r) => r.qty_kg), total_qty_mt: sum(list, (r) => r.qty_mt),
      over_billed_total: sum(list, (r) => Math.min(r.variance_amount ?? 0, 0)), under_billed_total: sum(list, (r) => Math.max(r.variance_amount ?? 0, 0)),
    })
    const nc = rows.filter((r) => r.valued_not_billed)
    fixtures['rpc:get_rate_variance_report'] = rows
    fixtures['rpc:get_rate_variance_summary'] = [{ row_count: rows.length, ...totals(rows), no_contract_count: 0, mismatch_count: 0 }]
    fixtures['rpc:get_rate_variance_unbilled'] = [{ row_count: nc.length, total_qty_mt: sum(nc, (r) => r.qty_mt), unbilled_value: sum(nc, (r) => r.unbilled_value ?? 0) }]
    fixtures['rpc:get_rate_variance_by_party'] = [...new Set(rows.map((r) => r.party_id))].map((id) => {
      const list = rows.filter((r) => r.party_id === id)
      return { party_id: id, party_code: id, party_name: list[0].party_name, party_city: 'Pune', bill_count: list.length, ...totals(list), flagged_count: 0 }
    })
  }
  async function open(rows: RateVarianceRow[], at = '/') {
    serve(rows)
    renderApp(createElement(RateVarianceReport), 'admin', at)
    await waitFor(() => expect(document.querySelectorAll('tbody tr').length).toBeGreaterThan(0))
  }
  const cells = (text: string) => [...screen.getByText(text, { exact: false, selector: 'td button' }).closest('tr')!.querySelectorAll('td')].map((c) => c.textContent)
  const kpi = (label: string) => screen.getAllByText(label)[0].parentElement!.textContent
  const text = () => document.body.textContent!.replace(/\s+/g, ' ')

  it('the row says Not available for the agreed rate, the difference and the amount', async () => {
    await open([noRate()])
    const c = cells('ZZ-NORATE')
    expect([c[6], c[8]]).toEqual(['Not available', 'Not available'])
    expect(c[9]).toMatch(/^Not available/)
  })
  it('with no agreed rate on any bill, no total is shown as ₹0.00', async () => {
    await open([noRate()])
    await waitFor(() => expect(kpi('Over-billed')).toContain('Not available'))
    expect(kpi('Under-billed')).toContain('Not available')
    expect(document.querySelector('tfoot')!.textContent).toContain('Over-billed Not available')
    expect(text()).not.toContain('₹0.00')
  })
  it('a real difference of nothing stays ₹0.00', async () => {
    await open([row({}), noRate()])
    await waitFor(() => expect(kpi('Over-billed')).toContain('₹0.00'))
    expect(cells('ZZ-RATED')[9]).toMatch(/^₹0\.00/)
  })
  it('by firm, only the firm without a rate is Not available', async () => {
    await open([row({}), noRate()], '/?tab=party')
    await waitFor(() => expect(cells('ZZSEED Norate').slice(3, 5)).toEqual(['Not available', 'Not available']))
    expect(cells('ZZSEED Metals').slice(3, 5)).toEqual(['₹0.00', '₹0.00'])
  })
  it('the valued-not-billed note does not say ₹0.00', async () => {
    await open([unbilled({ actual_rate: null, unbilled_value: null })])
    await waitFor(() => expect(text()).toContain('value at the agreed rate: Not available'))
    expect(text()).not.toContain('worth ₹0.00')
  })
  it('and says how many entries its value leaves out', async () => {
    await open([unbilled(), unbilled({ id: 'b4', lorry_no: 'ZZ-NC2', actual_rate: null, unbilled_value: null })])
    await waitFor(() => expect(text()).toContain('worth ₹1,68,000.00 at the agreed rate (1 entry without an agreed rate is not in this value)'))
  })

  const csv = (rows: RateVarianceRow[]) => buildVarianceCsv({ rows, filterLines: [], generatedOn: 'x', rateUnit: '₹/kg', fmtDate: (d) => d }).split('\r\n')
  it('the CSV says Not available in the row and in the totals', () => {
    const lines = csv([noRate()])
    expect(lines.find((l) => l.includes('ZZ-NORATE'))).toContain(',4,4000,"Not available",42,"Not available","Not available",')
    expect(lines.slice(-2)).toEqual([
      '"Total over-billed","","","","","","","","","","","","Not available","",""',
      '"Total under-billed","","","","","","","","","","","","Not available","",""',
    ])
  })
  it('the CSV keeps a real 0, and leaves a valued entry without a difference blank', () => {
    expect(csv([row({})]).slice(-2)[0]).toContain(',0,"",""')
    expect(csv([unbilled()]).find((l) => l.includes('ZZ-NC'))).toContain(',4,4000,42,"","","",')
  })
})

describe('Transports', () => {
  it.each(['/master/transports', '/master/vehicles'])('%s is named Transports, not Parties', (at) => {
    renderApp(createElement(Topbar, { onMenuClick: () => {}, onOpenSearch: () => {}, onOpenHelp: () => {} }), 'admin', at)
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent
    expect(trail).toContain('Transports')
    expect(trail).not.toContain('Parties')
    expect(NAV_GROUPS.flatMap((g) => g.items).filter((i) => isNavItemActive(i, at, '')).map((i) => i.label)).toEqual([])
  })
  it('the Masters group still opens there, and Parties is still marked on its own page', () => {
    expect(activeGroupId(NAV_GROUPS, '/master/transports', '')).toBe('masters')
    expect(NAV_GROUPS.flatMap((g) => g.items).filter((i) => isNavItemActive(i, '/master', '')).map((i) => i.label)).toEqual(['Parties'])
  })
})

describe('deleting a dispatch', () => {
  it('says the weight goes back to stock only when it had left', () => {
    expect(dispatchDeleteMessage('dispatched', 7.4)).toContain('puts 7.400 MT back in stock')
    for (const s of ['cancelled', 'draft']) expect(dispatchDeleteMessage(s, 7.4)).toContain('Stock does not change')
  })
  it('says what happens to the bill and when it is refused, and no longer offers "inactive"', () => {
    const m = dispatchDeleteMessage('dispatched', 7.4)
    expect(m).toMatch(/unpaid bill.*deleted/i)
    expect(m).toMatch(/freight or a payment.*cannot be deleted/i)
    expect(m).toContain('cannot be undone')
    expect(m).not.toMatch(/inactive/i)
  })
  it('a refusal because of freight is in plain words', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    refuseWrites['dispatch_records'] = [() => ({ code: '23503', message: 'update or delete on table "dispatch_records" violates foreign key constraint "trip_freight_dispatch_id_fkey" on table "trip_freight"' })]
    await expect(deleteDispatchRecord('d1')).rejects.toThrow('This dispatch has freight recorded, so it cannot be deleted.')
  })
  it.each([['/dispatch/list', 'All dispatches'], ['/inventory?tab=dispatch', 'Operations']])('%s asks that question', async (at, page) => {
    fixtures['dispatch_records'] = [{ id: 'd1', dispatch_date: today, outward_bill_no: 'ZZ-OUT-1', lorry_no: 'ZZ1', bill_wt_mt: 7.4, status: 'dispatched', party_id: 'p1', quality_grade_id: 'g1', created_at: `${today}T05:00:00Z`, parties: { id: 'p1', name: 'ZZSEED', code: 'Z' }, quality_grades: { id: 'g1', name: 'HMS' } }]
    const Page = page === 'Operations' ? (await import('../pages/inventory/InventoryHub')).InventoryHub : (await import('../pages/dispatch/ViewDispatches')).ViewDispatches
    renderApp(createElement(Page), 'admin', at)
    fireEvent.click((await screen.findAllByRole('button', { name: /^Delete dispatch/ }))[0])
    expect((await screen.findByRole('dialog')).textContent).toContain(dispatchDeleteMessage('dispatched', 7.4))
  })
})
