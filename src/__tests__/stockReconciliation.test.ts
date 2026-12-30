// @vitest-environment jsdom
/** Stock Reconciliation (/reports/stock-reconciliation). Admin, Manager and Auditor. Cost and value: Admin only. Made-up figures. */
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { signInAs, type Role } from '../test/harness'
import { fixtures, resetStub, rpcCalls, writes } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'

const h = vi.hoisted(() => ({ csv: [] as Record<string, unknown>[], columns: [] as string[], errors: {} as Record<string, { code?: string; message: string }> }))
vi.mock('@lib/exportCSV', () => ({ exportToCSV: (rows: Record<string, unknown>[], _name: string, cols: { key: string }[]) => { h.csv = rows; h.columns = cols.map((c) => c.key) } }))
vi.mock('@/services/supabaseClient', async () => {
  const { stub } = await import('../test/supabaseStub')
  const client = { ...stub, rpc: (name: string, args?: unknown) => { const q = stub.rpc(name, args); return h.errors[name] ? Promise.resolve({ data: null, error: h.errors[name] }) : q } }
  return { default: client, supabase: client }
})

import { StockReconciliationReport } from '../pages/reports/StockReconciliationReport'

vi.setConfig({ testTimeout: 60_000 })

const row = (o: Record<string, unknown>) => ({
  grade_id: 'g0', grade_name: 'ZZ Good', opening_mt: 10, opening_as_of: '2026-06-01', inward_mt: 1232, out_mt: 6, adjustments_mt: 1.25, computed_mt: 1237.25, system_mt: 1237.25, difference_mt: 0,
  status: 'MATCH', early_entries: 0, early_net_mt: 0, avg_cost: 43, stock_value: 53201750, ...o,
})
const report = {
  as_at: '2026-12-30T06:00:00Z',
  rows: [
    row({}),
    row({ grade_id: 'g1', grade_name: 'ZZ High', opening_mt: 0, opening_as_of: null, inward_mt: 8, out_mt: 0, adjustments_mt: 0, computed_mt: 8, system_mt: 13, difference_mt: 5, status: 'DIFFERENT', avg_cost: null, stock_value: null }),
    row({ grade_id: 'g2', grade_name: 'ZZ NoRecord', opening_mt: 0, opening_as_of: null, inward_mt: 3, out_mt: 0, adjustments_mt: 0, computed_mt: 3, system_mt: null, difference_mt: null, status: 'NO_RECORD', avg_cost: null, stock_value: null }),
    row({ grade_id: 'g3', grade_name: 'ZZ Below', opening_mt: 0, opening_as_of: null, inward_mt: 4, out_mt: 6, adjustments_mt: 0, computed_mt: -2, system_mt: -2, avg_cost: 40, stock_value: null }),
    row({ grade_id: 'g4', grade_name: 'ZZ Early', opening_mt: 5, inward_mt: 5, out_mt: 2, adjustments_mt: 0, computed_mt: 8, system_mt: 8, early_entries: 2, early_net_mt: 3, stock_value: 344000 }),
    row({ grade_id: 'g5', grade_name: 'ZZ Low', opening_mt: 0, opening_as_of: null, inward_mt: 8, out_mt: 0, adjustments_mt: -1, computed_mt: 7, system_mt: 2, difference_mt: -5, status: 'DIFFERENT', stock_value: 301000 }),
  ],
  totals: { opening_mt: 15, inward_mt: 1260, out_mt: 14, adjustments_mt: 0.25, computed_mt: 1261.25, system_mt: 1258.25, not_matching: 3, below_zero: 1, with_early_entries: 1, stock_value: 53846750, not_valued: 3 },
}
/** What the database sends to a Manager or Auditor. */
const noCost = { ...report, rows: report.rows.map((r) => ({ ...r, avg_cost: null, stock_value: null })), totals: { ...report.totals, stock_value: null, not_valued: null } }

function open(role: Role = 'admin', search = '') {
  signInAs(role)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } } })
  return render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, { initialEntries: [`/x${search}`] }, createElement(StockReconciliationReport))))
}
const rowOf = async (name: string) => (await screen.findByText(name)).closest('tr') as HTMLElement
const put = (v: unknown) => { fixtures['rpc:get_stock_reconciliation'] = v as unknown[] }

beforeEach(() => { resetStub(); h.csv = []; h.columns = []; h.errors = {}; put(report) })
afterEach(() => { cleanup(); expect(writes).toEqual([]) })
afterAll(() => expectNoNetwork(expect))

describe('Stock Reconciliation: the working', () => {
  it('shows each part with 3 decimals, and the date of the opening stock', async () => {
    open()
    const t = (await rowOf('ZZ Good')).textContent!
    for (const x of ['10.000', '01 Jun 2026', '1,232.000', '6.000', '+1.250', '1,237.250', 'Matches']) expect(t).toContain(x)
  })
  it('shows a difference with its sign, both ways', async () => {
    open()
    expect((await rowOf('ZZ High')).textContent).toContain('+5.000')
    expect((await rowOf('ZZ Low')).textContent).toContain('−5.000')
    expect((await rowOf('ZZ Low')).textContent).toContain('−1.000')
  })
  it('a grade without a stored figure says so, and shows no 0 difference', async () => {
    open()
    const t = (await rowOf('ZZ NoRecord')).textContent!
    expect(t).toContain('No system figure')
    expect(t).toContain('Not available')
  })
  it('stock below zero keeps its minus sign', async () => {
    open()
    expect((await rowOf('ZZ Below')).textContent).toContain('−2.000')
  })
  it('counts the grades that do not match, and does not add up their differences', async () => {
    open()
    await rowOf('ZZ Good')
    expect(screen.getByText('Grades that do not match', { selector: 'p' }).parentElement!.textContent).toContain('3')
    expect((await rowOf('All 6 grades')).textContent).toContain('3 do not match')
    expect((await rowOf('All 6 grades')).textContent).toContain('1,261.250')
  })
  it('says "1 does not match" for a single grade', async () => {
    put({ ...report, rows: [report.rows[0], report.rows[1]], totals: { ...report.totals, not_matching: 1 } })
    open()
    expect((await rowOf('All 2 grades')).textContent).toContain('1 does not match')
  })
  it('hidden wording stays inside its table cell, so the page never scrolls sideways', async () => {
    open()
    await rowOf('ZZ Good')
    const hidden = [...document.querySelectorAll('td .sr-only')]
    expect(hidden.length).toBeGreaterThan(0)
    for (const e of hidden) expect(e.parentElement!.className).toContain('relative')
  })
  it('warns about entries dated before the opening stock', async () => {
    open()
    await rowOf('ZZ Good')
    const note = screen.getByRole('note').textContent!
    expect(note).toContain('ZZ Early')
    expect(note).toContain('2 entries')
    expect(note).toContain('counted twice')
  })
  it('says nothing needs checking when all is well', async () => {
    put({ ...report, rows: [report.rows[0]], totals: { ...report.totals, not_matching: 0, below_zero: 0, with_early_entries: 0 } })
    open()
    await rowOf('ZZ Good')
    expect(screen.queryByRole('note')).toBeNull()
    expect(screen.getByText('Every grade matches')).toBeTruthy()
  })
  it('can show only the grades that need checking, also from a link', async () => {
    open('admin', '?only=check')
    await rowOf('ZZ High')
    for (const x of ['ZZ NoRecord', 'ZZ Below', 'ZZ Early', 'ZZ Low']) expect(screen.getAllByText(x).length).toBeGreaterThan(0)
    expect(screen.queryByText('ZZ Good')).toBeNull()
    expect((await rowOf('All 6 grades')).textContent).toContain('1,261.250')   // totals stay for every grade
    fireEvent.click(screen.getByRole('checkbox', { name: /need checking/ }))
    await rowOf('ZZ Good')
  })
})

describe('Stock Reconciliation: cost and value', () => {
  it('Admin sees them, with a reason where there is none', async () => {
    open()
    const good = (await rowOf('ZZ Good')).textContent!
    expect(good).toContain('₹43.00')
    expect(good).toContain('₹5,32,01,750.00')
    expect((await rowOf('ZZ High')).textContent).toContain('No rated purchases yet')
    expect((await rowOf('ZZ Below')).textContent).toContain('Stock is below zero')
    for (const x of ['ZZ High', 'ZZ Below']) expect((await rowOf(x)).textContent).not.toContain('₹0.00')
    expect(screen.getByText('Stock value', { selector: 'p' }).parentElement!.textContent).toContain('3 grades not valued')
  })
  it('no purchases at all: the total value is not available, never 0', async () => {
    put({ ...noCost, totals: { ...noCost.totals, not_valued: 5 } })
    open()
    await rowOf('ZZ Good')
    const t = screen.getByText('Stock value', { selector: 'p' }).parentElement!.textContent!
    expect(t).toContain('Not available')
    expect(t).not.toContain('₹')
  })
  // The full report is sent here on purpose: even then the page must not draw or export cost.
  for (const role of ['manager', 'auditor'] as Role[]) {
    it(`${role}: no cost, value or rupee sign on the page or in the export`, async () => {
      const { container } = open(role)
      await rowOf('ZZ Good')
      expect(container.textContent).not.toMatch(/₹|cost|value|43\.00/i)
      fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }))
      expect(h.csv).toHaveLength(7)
      expect(h.columns.join()).not.toMatch(/cost|value/)
      for (const r of h.csv) expect(Object.keys(r).join()).not.toMatch(/cost|value/)
    })
  }
  it('Admin export has plain numbers, words for what is missing, and a total', async () => {
    open()
    await rowOf('ZZ Good')
    fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }))
    expect(h.columns).toEqual(expect.arrayContaining(['avg_cost', 'stock_value']))
    expect(h.csv[0]).toMatchObject({ grade: 'ZZ Good', computed: 1237.25, difference: 0, avg_cost: 43, stock_value: 53201750 })
    expect(h.csv[2]).toMatchObject({ system: 'Not available', difference: 'Not available', status: 'No system figure', avg_cost: 'Not available' })
    expect(h.csv[6]).toMatchObject({ grade: 'All 6 grades', computed: 1261.25, difference: '', status: '3 do not match' })
  })
  it('the export has every grade, even when the list is shortened', async () => {
    open('admin', '?only=check')
    await rowOf('ZZ High')
    fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }))
    expect(h.csv).toHaveLength(7)
  })
})

describe('Stock Reconciliation: who and when', () => {
  for (const role of ['accountant', 'operator', 'viewer'] as Role[]) {
    it(`${role}: asks the database for nothing`, async () => {
      open(role)
      await new Promise((r) => setTimeout(r, 50))
      expect(rpcCalls.filter((c) => c.name === 'get_stock_reconciliation')).toHaveLength(0)
    })
  }
  it('before the database update is run it says so', async () => {
    h.errors.get_stock_reconciliation = { code: 'PGRST202', message: 'Could not find the function' }
    open()
    expect(await screen.findByText(/database update that has not been run yet/)).toBeTruthy()
  })
  it('a failed load can be tried again', async () => {
    h.errors.get_stock_reconciliation = { message: 'offline' }
    open()
    const again = await screen.findByRole('button', { name: /try again|retry/i })
    h.errors = {}
    fireEvent.click(again)
    await waitFor(() => expect(screen.getByText('ZZ Good')).toBeTruthy())
  })
  it('the route is open to exactly the roles the database allows', () => {
    const src = (p: string) => readFileSync(resolve(__dirname, '../..', p), 'utf8')
    expect(src('src/App.tsx')).toContain('path="/reports/stock-reconciliation" element={<ProtectedRoute allowedRoles={STOCK_REPORT_ROLES}>')
    expect(src('src/lib/permissions.ts')).toContain("STOCK_REPORT_ROLES = ['admin', 'manager', 'auditor']")
    expect(src('supabase/migrations/20261231050000_stock_reconciliation.sql')).toContain("who not in ('admin', 'manager', 'auditor')")
  })
})
