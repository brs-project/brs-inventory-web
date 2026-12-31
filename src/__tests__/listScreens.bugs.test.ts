// @vitest-environment jsdom
/** Inward entries, Dispatch entries and Operations: failed loads, pages, totals, status, search in the address, CSV files. */
import { createElement } from 'react'
import { act, cleanup, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getISTTodayDateString } from '@lib/dateUtils'
import { IDS, renderApp, seedMasterData, type Role } from '../test/harness'
import { expectNoNetwork } from '../test/net'
import { failReads, fixtures, refuseWrites, resetStub } from '../test/supabaseStub'

vi.setConfig({ testTimeout: 30_000 }) // 60 rows are slow to search on a busy computer
const toasts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }))
vi.mock('sonner', () => ({ toast: toasts }))
vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)

import { useDispatch } from '../hooks/useDispatch'
import { useInventory } from '../hooks/useInventory'
import { EditDispatch } from '../pages/dispatch/EditDispatch'
import { ViewDispatches } from '../pages/dispatch/ViewDispatches'
import { EditTransaction } from '../pages/inventory/EditTransaction'
import { InventoryHub } from '../pages/inventory/InventoryHub'
import { ViewTransactions } from '../pages/inventory/ViewTransactions'

const today = getISTTodayDateString()
const ddMmmYyyy = /^\d{2} [A-Z][a-z]{2,3} \d{4}$/
const joined = {
  parties: { id: IDS.party, name: 'ZZSEED Metals Pvt Ltd', code: 'ZZS1', city: 'Pune' },
  quality_grades: { id: IDS.grade, name: 'ZZSEED-HMS1', hsn_code: '7204' },
  created_at: '2026-01-02T05:00:00Z', updated_at: '2026-01-02T05:00:00Z',
}
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const inward = (n: number, o: object = {}) => ({
  id: id(n), transaction_date: today, invoice_no: `ZZIN-${n}`, party_id: IDS.party, quality_grade_id: IDS.grade, lorry_number: `ZZ01AA${String(n).padStart(4, '0')}`,
  transporter_id: null, transporters: null, weight_mt: 5, weight_kg: 5000, transaction_type: 'INWARD', status: 'Completed', bill_to: 'Godown', bill_to_target: 'Bay 2', ...joined, ...o,
})
const dispatch = (n: number, o: object = {}) => ({
  id: id(n), dispatch_date: today, quality_grade_id: IDS.grade, party_id: IDS.party, lorry_no: `ZZ02AA${String(n).padStart(4, '0')}`, bill_wt_mt: 4, purchase_bill_no: `ZZPB-${n}`,
  outward_bill_no: `ZZDB-${n}`, status: 'dispatched', transporter_id: null, transporter: null, trip_id: null, ...joined, ...o,
})
const many = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i + 1))

/** Shows the address, and a Back that works like the browser's. */
function Address() {
  const l = useLocation()
  const nav = useNavigate()
  return createElement('div', null, createElement('output', { 'data-testid': 'address' }, l.pathname + l.search), createElement('button', { type: 'button', onClick: () => nav(-1) }, 'browser back'))
}
const page = (path: string, Page: () => React.ReactNode) => createElement(Route, { key: path, path, element: createElement(Page) })
const show = (at: string, role: Role = 'admin') =>
  renderApp(
    createElement('div', null, createElement(Address), createElement(Routes, null, [
      page('/inventory/list', ViewTransactions), page('/dispatch/list', ViewDispatches), page('/inventory', InventoryHub),
      page('/inventory/edit/:id', EditTransaction), page('/dispatch/edit/:id', EditDispatch),
    ])), role, at)
const address = () => screen.getByTestId('address').textContent
const table = () => screen.getByRole('table')
const bodyRows = () => Array.from(table().querySelectorAll('tbody tr'))

/** Runs an Export click and gives back the file: its name and its lines, cut into cells. */
async function csvOf(click: () => void) {
  let blob: Blob | undefined
  let name = ''
  const make = vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { blob = b as Blob; return 'blob:x' })
  const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { name = this.download })
  click()
  make.mockRestore()
  save.mockRestore()
  if (!blob) return null
  const text = await new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsText(blob as Blob) })
  const lines = text.replace(/^\uFEFF/, '').split('\r\n').map((l) => l.replace(/^"|"$/g, '').split('","'))
  return { name, head: lines[0], rows: lines.slice(1), cell: (row: number, label: string) => lines[row + 1][lines[0].indexOf(label)] }
}
const exportCsv = () => csvOf(() => fireEvent.click(screen.getByRole('button', { name: /Export CSV/ })))

beforeEach(() => {
  Object.values(toasts).forEach((t) => t.mockClear())
  if (!URL.createObjectURL) Object.assign(URL, { createObjectURL: () => '', revokeObjectURL: () => {} })
  resetStub()
  seedMasterData()
  fixtures['inventory_transactions'] = [inward(1)]
  fixtures['dispatch_records'] = [dispatch(1)]
})
afterEach(() => { cleanup(); vi.useRealTimers() })
afterAll(() => expectNoNetwork(expect))

describe('B7: a failed load is an error with Retry, never an empty list', () => {
  it.each([
    ['Inward entries', '/inventory/list', 'inventory_transactions', /Nothing found|No transactions/],
    ['Dispatch entries', '/dispatch/list', 'dispatch_records', /No dispatches/],
    ['Operations, Inward', '/inventory?tab=inward', 'inventory_transactions', /No inward entries|\(0\)/],
    ['Operations, Dispatch', '/inventory?tab=dispatch', 'dispatch_records', /No dispatches|\(0\)/],
  ])('%s', async (_name, at, source, empty) => {
    failReads.set(source, { message: 'Connection lost' })
    const { container } = show(at)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Could not load')
    if (at.includes('tab=')) expect(screen.getByRole('tab', { selected: true }).textContent).not.toMatch(/\(0\)/)
    else expect(container.textContent).not.toMatch(empty)
    expect(alert.parentElement?.textContent).not.toMatch(empty)
    expect((screen.getByRole('button', { name: /Export CSV/ }) as HTMLButtonElement).disabled).toBe(true)

    failReads.clear()
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(container.textContent).toContain(source === 'inventory_transactions' ? 'ZZIN-1' : 'ZZDB-1'))
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('a delete that fails does not hide the list', async () => {
    refuseWrites['inventory_transactions'] = [() => ({ code: '23503', message: 'This entry has a bill' })]
    const { container } = show('/inventory/list')
    await screen.findAllByText('ZZIN-1')
    await act(async () => { fireEvent.click(within(table()).getByTitle('Delete transaction')) })
    fireEvent.click(within(document.body).getByRole('button', { name: /Yes, Delete/ }))
    await waitFor(() => expect(toasts.error).toHaveBeenCalled())
    expect(container.textContent).toContain('ZZIN-1')
    expect(screen.queryByText(/Could not load/)).toBeNull()
  })
})

describe('B31: a delete that fails says why, and the box stays open', () => {
  it('Inward entries', async () => {
    refuseWrites['inventory_transactions'] = [() => ({ code: '23503', message: 'This entry has a bill' })]
    show('/inventory/list')
    await screen.findAllByText('ZZIN-1')
    fireEvent.click(within(table()).getByTitle('Delete transaction'))
    fireEvent.click(await screen.findByRole('button', { name: /Yes, Delete/ }))
    await waitFor(() => expect(toasts.error).toHaveBeenCalledTimes(1))
    expect(toasts.error.mock.calls[0][0]).toContain('This entry has a bill')
    expect(await screen.findByRole('button', { name: /Yes, Delete/ })).toBeTruthy()
  })
})

describe('B31: date filters follow the date in India', () => {
  const zone = process.env.TZ
  afterEach(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone })
  it('up to 20 Dec leaves 21 Dec out, wherever the computer is', async () => {
    process.env.TZ = 'America/New_York'
    expect(new Date('2026-12-20T12:00:00Z').getHours()).toBe(7)
    const upTo = new Date('2026-12-20T23:50:00+05:30')
    fixtures['inventory_transactions'] = [inward(1, { transaction_date: '2026-12-20' }), inward(2, { transaction_date: '2026-12-21' })]
    fixtures['dispatch_records'] = [dispatch(1, { dispatch_date: '2026-12-20' }), dispatch(2, { dispatch_date: '2026-12-21' })]
    const inw = renderHook(() => useInventory()).result
    const dis = renderHook(() => useDispatch()).result
    await waitFor(() => { expect(inw.current.transactions).toHaveLength(2); expect(dis.current.dispatches).toHaveLength(2) })
    expect(inw.current.getFilteredTransactions({ dateFrom: upTo, dateTo: upTo }).map((t) => t.bill_number)).toEqual(['ZZIN-1'])
    expect(dis.current.getDispatches({ dateFrom: '2026-12-20', dateTo: upTo as unknown as string }).map((d) => d.dispatch_bill_number)).toEqual(['ZZDB-1'])
  })
  it('Operations opens on this month in India, not on the computer\'s month', async () => {
    process.env.TZ = 'America/New_York'
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T02:00:00+05:30') })
    fixtures['inventory_transactions'] = [inward(1, { transaction_date: '2027-01-01' }), inward(2, { transaction_date: '2026-12-31' })]
    const { container } = show('/inventory?tab=inward')
    await waitFor(() => expect(container.textContent).toContain('ZZIN-1'))
    expect(container.textContent).not.toContain('ZZIN-2')
  })
})

describe('B2, B3 and B23: pages', () => {
  it('Inward entries: Next and Last work, and the range is right', async () => {
    fixtures['inventory_transactions'] = many(60, (n) => inward(n))
    const { container } = show('/inventory/list')
    await waitFor(() => expect(bodyRows()).toHaveLength(25))
    fireEvent.click(screen.getByTitle('Next page'))
    await waitFor(() => expect(container.textContent).toMatch(/Showing 26–50 of 60 results/))
    fireEvent.click(screen.getByTitle('Last page'))
    await waitFor(() => expect(bodyRows()).toHaveLength(10))
    expect(container.textContent).toMatch(/Showing 51–60 of 60 results/)
    fireEvent.change(screen.getByDisplayValue('25 / page'), { target: { value: '50' } })
    await waitFor(() => expect(container.textContent).toMatch(/Showing 1–50 of 60 results/))
  })
  it('Dispatch entries: every row can be reached, numbered in the order shown', async () => {
    fixtures['dispatch_records'] = many(60, (n) => dispatch(n, { dispatch_date: `2026-12-${String(1 + ((n * 7) % 28)).padStart(2, '0')}` }))
    const { container } = show('/dispatch/list')
    await waitFor(() => expect(bodyRows()).toHaveLength(25))
    const numbers = () => bodyRows().map((r) => Number(r.querySelector('td')?.textContent))
    const seen = new Set(bodyRows().map((r) => r.textContent?.match(/ZZDB-\d+/)?.[0]))
    expect(numbers()).toEqual(many(25, (n) => n))
    fireEvent.click(screen.getByRole('button', { name: /Next page/i }))
    await waitFor(() => expect(numbers()).toEqual(many(25, (n) => n + 25)))
    bodyRows().forEach((r) => seen.add(r.textContent?.match(/ZZDB-\d+/)?.[0]))
    fireEvent.click(screen.getByRole('button', { name: /Last page/i }))
    await waitFor(() => expect(numbers()).toEqual(many(10, (n) => n + 50)))
    bodyRows().forEach((r) => seen.add(r.textContent?.match(/ZZDB-\d+/)?.[0]))
    expect(seen.size).toBe(60)
    expect(container.textContent).toMatch(/Showing 51–60 of 60 dispatches/)
  })
})

describe('B20: totals count only received and dispatched loads', () => {
  it('Inward entries', async () => {
    fixtures['inventory_transactions'] = [inward(1), inward(2, { status: 'Draft', weight_mt: 7 }), inward(3, { status: 'Cancelled', weight_mt: 9 }), inward(4, { weight_mt: 1.25 })]
    show('/inventory/list')
    await waitFor(() => expect(bodyRows()).toHaveLength(4))
    const foot = table().querySelector('tfoot')?.textContent
    expect(foot).toContain('6.250')
    expect(foot).not.toContain('22.250')
    expect(foot).toMatch(/completed only/i)
    expect(foot).toContain('2 of 4')
  })
  it('Dispatch entries', async () => {
    fixtures['dispatch_records'] = [dispatch(1), dispatch(2, { status: 'draft', bill_wt_mt: 7 }), dispatch(3, { status: 'cancelled', bill_wt_mt: 9 }), dispatch(4, { bill_wt_mt: 1.25 })]
    const { container } = show('/dispatch/list')
    await waitFor(() => expect(bodyRows()).toHaveLength(4))
    expect(container.textContent).toMatch(/Total dispatched only \(2 of 4\) 5\.250 MT/)
    expect(container.textContent).not.toContain('21.250')
  })
})

describe('B10, B11 and B21: Operations', () => {
  it('Inward: a cancelled entry says Cancelled, in the table and the file, and there is no mixed running figure', async () => {
    fixtures['inventory_transactions'] = [inward(1), inward(2, { status: 'Draft' }), inward(3, { status: 'Cancelled' })]
    show('/inventory?tab=inward')
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    const row = (n: number) => bodyRows().find((r) => r.textContent?.includes(`ZZIN-${n}`))?.textContent
    expect(row(1)).toContain('Received')
    expect(row(2)).toContain('Draft')
    expect(row(3)).toContain('Cancelled')
    expect(row(3)).not.toContain('Draft')
    expect(row(3)).toContain('Bay 2')
    expect(table().textContent).not.toMatch(/Stock|\d MT/)
    const csv = await exportCsv()
    expect(csv?.head).toEqual(['Date', 'Lorry no.', 'Supplier', 'Grade', 'Net (MT)', 'Godown', 'Bill no.', 'Status'])
    expect(csv?.rows.map((r) => r[7]).sort()).toEqual(['Cancelled', 'Draft', 'Received'])
    expect(csv?.rows.every((r) => r[5] === 'Bay 2')).toBe(true)
  })
  it('Dispatch: the status is in the table and the file', async () => {
    fixtures['dispatch_records'] = [dispatch(1), dispatch(2, { status: 'draft' }), dispatch(3, { status: 'cancelled' })]
    show('/inventory?tab=dispatch')
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    const row = (n: number) => bodyRows().find((r) => r.textContent?.includes(`ZZDB-${n}`))?.textContent
    expect([row(1), row(2), row(3)].map((t) => t?.match(/Dispatched|Draft|Cancelled/)?.[0])).toEqual(['Dispatched', 'Draft', 'Cancelled'])
    const csv = await exportCsv()
    expect(csv?.head).toContain('Status')
    expect(csv?.rows.map((r) => r[csv.head.indexOf('Status')]).sort()).toEqual(['Cancelled', 'Dispatched', 'Draft'])
  })
})

describe('B12: the slip of a cancelled dispatch says so', () => {
  it.each([['cancelled', 1], ['dispatched', 0], ['draft', 0]])('%s', async (status, marks) => {
    fixtures['dispatch_records'] = [dispatch(1, { status })]
    show('/inventory?tab=dispatch')
    fireEvent.click(await screen.findByRole('button', { name: /Print slip/ }))
    const slip = document.getElementById('printable-dispatch-slip') as HTMLElement
    expect(within(slip).queryAllByText('CANCELLED')).toHaveLength(marks)
    expect(slip.textContent).toContain('4.000 MT')
  })
})

describe('B24: search and dates stay when you come back', () => {
  it.each([
    ['Inward entries', '/inventory/list', 'ZZIN', 'Edit transaction', 'Search lorry, supplier, grade'],
    ['Dispatch entries', '/dispatch/list', 'ZZDB', 'Edit Dispatch', 'Search lorry, buyer, bill no.'],
  ])('%s', async (_n, at, no, edit, box) => {
    const user = userEvent.setup()
    fixtures['inventory_transactions'] = many(3, (n) => inward(n))
    fixtures['dispatch_records'] = many(3, (n) => dispatch(n))
    show(`${at}?transporter_id=&from=2026-01-01&to=${today}`)
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    await user.type(screen.getByPlaceholderText(box), `${no}-2`)
    await waitFor(() => expect(bodyRows()).toHaveLength(1))
    expect(address()).toContain(`search=${no}-2`)
    expect(address()).toContain('from=2026-01-01')

    fireEvent.click(within(table()).getByTitle(edit))
    await waitFor(() => expect(address()).toContain('/edit/'))
    fireEvent.click(screen.getByText('browser back'))
    await waitFor(() => expect((screen.getByPlaceholderText(box) as HTMLInputElement).value).toBe(`${no}-2`))
    await waitFor(() => expect(bodyRows()).toHaveLength(1))

    // The screen's own way back keeps them too.
    fireEvent.click(within(table()).getByTitle(edit))
    await waitFor(() => expect(address()).toContain('/edit/'))
    fireEvent.click((await screen.findAllByRole('button', { name: /^(Back|Cancel|Go back)/ }))[0])
    await waitFor(() => expect(address()).toContain(`search=${no}-2`))
    fireEvent.click(screen.getByRole('button', { name: /^Clear$/ }))
    await waitFor(() => expect(bodyRows()).toHaveLength(3))
    expect(address()).not.toMatch(/search|from/)
  })
})

describe('B29: the CSV files', () => {
  it('Inward: no columns that are always 0, India dates, 3 decimals', async () => {
    fixtures['inventory_transactions'] = [inward(1, { weight_mt: 5.5 })]
    show('/inventory/list')
    await waitFor(() => expect(bodyRows()).toHaveLength(1))
    const csv = await exportCsv()
    expect(csv?.head).toEqual(['Date', 'Supplier', 'Grade', 'Bill no.', 'Lorry no.', 'Weight in (MT)', 'Status'])
    expect(csv?.cell(0, 'Date')).toMatch(ddMmmYyyy)
    expect(csv?.cell(0, 'Weight in (MT)')).toBe('5.500')
    expect(csv?.cell(0, 'Status')).toBe('Received')
  })
  it('Dispatch: no two columns share a name, India dates, 3 decimals', async () => {
    fixtures['dispatch_records'] = [dispatch(1, { bill_wt_mt: 4.5 })]
    show('/dispatch/list')
    await waitFor(() => expect(bodyRows()).toHaveLength(1))
    const csv = await exportCsv()
    const names = csv?.head.map((h) => h.toLowerCase()) ?? []
    expect(new Set(names).size).toBe(names.length)
    expect(csv?.cell(0, 'Date')).toMatch(ddMmmYyyy)
    expect(csv?.cell(0, 'Weight (MT)')).toBe('4.500')
    expect(csv?.cell(0, 'Ref bill no.')).toBe('ZZPB-1')
    expect(csv?.cell(0, 'Bill no.')).toBe('ZZDB-1')
    expect(csv?.cell(0, 'Transporter')).toBe('Own vehicle')
  })
  it('Operations: the file name ends in .csv once', async () => {
    show('/inventory?tab=inward')
    // The entry itself: the "Loading" line is one row too.
    await waitFor(() => expect(table().textContent).toContain('ZZ01AA0001'))
    expect((await exportCsv())?.name.match(/\.csv/g)).toHaveLength(1)
  })
})

describe('B7: while still loading, no list says there are 0', () => {
  it('Inward entries and both Operations tabs', () => {
    renderApp(createElement(ViewTransactions), 'admin', '/inventory/list')
    expect(document.body.textContent).not.toMatch(/Showing 0/)
    cleanup()
    renderApp(createElement(InventoryHub), 'admin', '/inventory?tab=inward')
    expect(document.body.textContent).not.toMatch(/\(0\)/)
  })
})
