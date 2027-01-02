// @vitest-environment jsdom
/** Part payments: one record per payment, on every screen. The Supabase client is a recorder; nothing reaches a network. */
import { createElement } from 'react'
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Call = { target: string; op: string; payload?: Record<string, unknown> }
const db = vi.hoisted(() => ({ calls: [] as Call[], info: {} as Record<string, unknown>, refuse: {} as Record<string, string>, bill: {} as Record<string, unknown>, balances: [] as unknown[], report: [] as unknown[], rpc: {} as Record<string, unknown>, filters: [] as string[] }))
const session = vi.hoisted(() => ({ role: 'admin' }))

vi.mock('@hooks/useAuth', () => ({ useAuth: () => ({ user: { role: session.role } }) }))
vi.mock('@hooks/useMasterData', () => ({ useVehicles: () => ({ vehicles: [] }) }))
vi.mock('@/hooks/usePartyRates', () => ({ usePartyRateLookup: () => ({ rate: null, notFound: false, isLoading: false }), useRateUnit: () => '₹/kg' }))
vi.mock('@/services/masterRatesService', () => ({ fetchRateMap: async () => new Map() }))
vi.mock('@/services/supabaseClient', () => {
  const chain = (call: Call, rows: () => unknown) => {
    db.calls.push(call)
    const c: Record<string, unknown> = {}
    for (const m of ['eq', 'order', 'limit', 'select', 'in', 'single', 'maybeSingle', 'gte', 'lte', 'is', 'not', 'neq', 'range']) c[m] = () => c
    c.or = (f: string) => { db.filters.push(`${call.target}: ${f}`); return c }
    for (const op of ['insert', 'update', 'delete']) c[op] = (payload: Record<string, unknown>) => { call.op = op; call.payload = payload; return c }
    c.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => {
      const message = db.refuse[call.target]
      return Promise.resolve(message ? { data: null, error: { message } } : { data: rows(), error: null }).then(ok, no)
    }
    return c
  }
  const client = {
    from: (t: string) => chain({ target: t, op: 'select' }, () => (t === 'bill_settlements' ? db.bill : [])),
    rpc: (fn: string, payload?: Record<string, unknown>) =>
      chain({ target: fn, op: 'rpc', payload }, () => (fn in db.rpc ? db.rpc[fn] : fn === 'get_bill_payments' ? db.info : fn === 'get_bill_balances' ? db.balances : fn === 'get_rate_difference_details' ? db.report : fn.startsWith('get_bill_settlements') ? [db.bill].flat() : 'id')),
  }
  return { default: client, supabase: client }
})

import { useAuthStore } from '../store/authStore'
import type { BillEntry } from '@types'
import { RecordPaymentModal } from '@components/billing/RecordPaymentModal'
import { PaymentPanel } from '@components/billing/PaymentPanel'
import { BillTable } from '@components/billing/BillTable'
import { BillDetailDrawer } from '@components/billing/BillDetailDrawer'
import { BillEntryForm } from '@components/billing/BillEntryForm'
import { QuickSettleModal } from '@components/inventory/hub/QuickSettleModal'
import { useBill } from '@hooks/useBill'
import { getBillCSVData, getBillExcelConfig, getBillPDFConfig, getPendingRTGSExcelConfig, getPendingRTGSPDFConfig, unpaidForBank } from '@lib/reportConfigs'
import { billBalance } from '@lib/agreedRate'
import { agreedRateField, agreedRateProblem } from '@lib/billFormRules'
import { fetchRateDifferenceDetails } from '../services/reportService'
import { groupDealsByParty, statementLines, summarizeDeals } from '@lib/rateDifference'
import { useDashboard } from '@hooks/useDashboard'
import RateDifferenceReport from '../pages/reports/RateDifferenceReport'
import RateVarianceReport from '../pages/reports/RateVarianceReport'
import { EditBillEntry } from '../pages/billing/EditBillEntry'
import { ViewBills } from '../pages/billing/ViewBills'
import { BillSummaryBar } from '@components/billing/BillSummaryBar'
import { MarkAsPaidModal } from '@components/billing/MarkAsPaidModal'
import { PendingTable } from '@components/billing/pending/PendingTable'
import { ItemWiseSaudaTable } from '@components/reports/ItemWiseSaudaTable'
import { fetchVarianceByParty } from '../services/rateVarianceService'
import { createBillSettlement, deleteBillSettlement, fetchBillSettlements, mapRowToBillEntry, settleBillPayment, updateBillSettlement } from '../services/billingService'

const P = '11111111-1111-4111-8111-111111111111'
const G = '22222222-2222-4222-8222-222222222222'
const none = () => {}
const pay = (o: Record<string, unknown> = {}) => ({ id: 'p1', kind: 'PAYMENT', amount: 60000, paid_on: '2026-12-29', payment_mode: 'RTGS', utr: 'UTR123', reason: null, reverses_id: null, recorded_by_name: 'Test Person', recorded_at: '2026-12-29T05:00:00Z', reversed: false, ...o })
const info = (o: Record<string, unknown> = {}) => ({ owed: 100000, paid: 60000, left: 40000, earlier: 0, direction: 'PAY', status: 'partial', blocked: null, entries: [pay()], ...o })
const calls = (target: string) => db.calls.filter((c) => c.target === target)
const as = (role: string) => { session.role = role; useAuthStore.setState({ user: { role } as never }) }
const text = () => document.body.textContent ?? ''
const show = (el: ReturnType<typeof createElement>) => render(createElement(MemoryRouter, null, el))
const PAYMENT_FIELDS = /payment_status|amount_paid|bank_utr|payment_mode|payment_reference|settled_at/

beforeEach(() => {
  db.calls.length = 0
  db.info = info()
  db.refuse = {}
  db.balances = []
  db.report = []
  db.rpc = { get_unbilled_tickets: [] }
  db.filters.length = 0
  db.bill = { id: 'b1-0000-0000', party_id: P, quality_grade_id: G, lorry_no: 'L1', bill_date: '2026-12-01', quantity_mt: 10, quantity_kg: 10000, bill_rate: 38, actual_rate: 40, payment_status: 'pending', created_at: null }
  as('admin')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(cleanup)

describe('the payment window', () => {
  const open = (onSaved = vi.fn(), onClose = vi.fn()) => {
    show(createElement(RecordPaymentModal, { open: true, onClose, onSaved, bill: { id: 'b1', label: 'BILL-1', supplier: 'A' } }))
    return { onSaved, onClose }
  }
  const amount = () => screen.getByLabelText(/^Amount/) as HTMLInputElement
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))

  it('starts with what is left, and sends amount, date, mode, UTR and its own ID', async () => {
    const f = open()
    await waitFor(() => expect(amount().value).toBe('40000.00'))
    fireEvent.change(amount(), { target: { value: '15000.5' } })
    fireEvent.change(screen.getByLabelText(/^Mode/), { target: { value: 'Bank Transfer' } })
    fireEvent.change(screen.getByLabelText(/^UTR/), { target: { value: ' U7 ' } })
    save()
    await waitFor(() => expect(f.onSaved).toHaveBeenCalledTimes(1))
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    expect(calls('record_bill_payment').map((c) => c.payload)).toEqual([
      { p_bill_id: 'b1', p_amount: 15000.5, p_paid_on: today, p_mode: 'Bank Transfer', p_utr: 'U7', p_request_id: expect.stringMatching(/^[0-9a-f-]{36}$/) },
    ])
    expect(f.onClose).toHaveBeenCalled()
  })
  it.each(['0', '-1', '', '40000.01'])('amount "%s" is refused before anything is sent', async (v) => {
    open()
    await waitFor(() => expect(amount().value).toBe('40000.00'))
    fireEvent.change(amount(), { target: { value: v } })
    save()
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    expect(calls('record_bill_payment')).toHaveLength(0)
  })
  it('a future date is refused before anything is sent', async () => {
    open()
    await waitFor(() => expect(amount().value).toBe('40000.00'))
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2999-01-01' } })
    save()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('today or an earlier date'))
    expect(calls('record_bill_payment')).toHaveLength(0)
  })
  it('a double click sends one request', async () => {
    const f = open()
    await waitFor(() => expect(amount().value).toBe('40000.00'))
    save(); save()
    await waitFor(() => expect(f.onSaved).toHaveBeenCalled())
    expect(calls('record_bill_payment')).toHaveLength(1)
  })
  it('a refusal shows the reason, reads the figures again, and trying again keeps the same ID', async () => {
    const f = open()
    await waitFor(() => expect(amount().value).toBe('40000.00'))
    db.refuse.record_bill_payment = 'Only 100.00 is left to pay on this bill.'
    save()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Only 100.00 is left'))
    await waitFor(() => expect(calls('get_bill_payments')).toHaveLength(2))
    expect(f.onSaved).not.toHaveBeenCalled()
    save()
    await waitFor(() => expect(calls('record_bill_payment')).toHaveLength(2))
    const ids = calls('record_bill_payment').map((c) => c.payload!.p_request_id)
    expect(ids[0]).toBe(ids[1])
  })
  it('a bill that cannot be paid says why and has nothing to save', async () => {
    db.info = info({ owed: null, left: null, paid: 0, entries: [], blocked: 'Ask an Admin to check it.' })
    open()
    await waitFor(() => expect(text()).toContain('Ask an Admin to check it.'))
    expect((screen.getByRole('button', { name: 'Record payment' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('the payment panel', () => {
  const open = (canReverse = false, onChanged = vi.fn()) => { show(createElement(PaymentPanel, { billId: 'b1', canReverse, onChanged })); return onChanged }
  it('shows owed, paid, left and each payment', async () => {
    open()
    await waitFor(() => expect(text()).toContain('UTR123'))
    expect(text()).toMatch(/1,00,000.*60,000.*40,000/)
    expect(text()).toContain('Test Person')
    expect(screen.queryByRole('button', { name: /Reverse/ })).toBeNull()
  })
  it('an over-billed load says received', async () => {
    db.info = info({ direction: 'RECEIVE' })
    open()
    await waitFor(() => expect(text()).toContain('Received'))
    expect(text()).not.toMatch(/\bPaid\b/)
  })
  it('a bill paid before payment records says so and lists none', async () => {
    db.info = info({ paid: 100000, left: 0, earlier: 100000, status: 'paid', entries: [] })
    open()
    await waitFor(() => expect(text()).toContain('Settled before payment records'))
  })
  it('an older part payment is shown as having no details', async () => {
    db.info = info({ earlier: 20000 })
    open()
    await waitFor(() => expect(text()).toMatch(/Earlier, no details/))
  })
  it('Admin reverses with a reason; without one nothing is sent', async () => {
    const changed = open(true)
    fireEvent.click(await screen.findByRole('button', { name: /^Reverse/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm reversal' }))
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    expect(calls('reverse_bill_payment')).toHaveLength(0)
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'Wrong bill' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm reversal' }))
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1))
    expect(calls('reverse_bill_payment')[0].payload).toMatchObject({ p_payment_id: 'p1', p_reason: 'Wrong bill' })
  })
  it('a reversed payment stays visible and cannot be reversed again', async () => {
    db.info = info({ paid: 0, left: 100000, status: 'pending', entries: [pay({ reversed: true }), pay({ id: 'r1', kind: 'REVERSAL', reverses_id: 'p1', reason: 'Wrong bill' })] })
    open(true)
    await waitFor(() => expect(text()).toContain('Wrong bill'))
    expect(text()).toContain('UTR123')
    expect(screen.queryByRole('button', { name: /^Reverse/ })).toBeNull()
  })
  it('a failed read says so', async () => {
    db.refuse.get_bill_payments = 'offline'
    open()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/could not be loaded/i))
  })
})

const bill = (o: Partial<BillEntry> = {}): BillEntry => ({
  id: 'b1', bill_date: '2026-12-01', party_id: P, party_code: 'C-1', quality_id: G, lorry_number: 'L1', quantity_mt: 10, quantity_kg: 10000,
  bill_rate: 38, actual_rate: 40, rate_difference: 2, rtgs_amount: 20000, billing_type: 'under', payment_status: 'partial',
  created_by: 'x', created_at: '2026-12-01T00:00:00Z', updated_at: '', bill_number: 'B-1', ...o,
})
/** The same bill in a Manager's session: the agreed rate is hidden, and the type says 'exact'. */
const hidden = (o: Partial<BillEntry> = {}) => bill({ actual_rate: null, rate_difference: null, rtgs_amount: 0, billing_type: 'exact', ...o })

describe('bill list and details', () => {
  const list = (b: BillEntry) => show(createElement(BillTable, { data: [b], onView: none, onEdit: none, onDelete: none, onMarkAsPaid: none }))
  it.each([['admin', bill()], ['manager', hidden()]])('%s: a part-paid bill says so and can take another payment', (role, b) => {
    as(role); list(b)
    expect(text()).toMatch(/Part paid/)
    expect(screen.getAllByRole('button', { name: 'Record payment' }).length).toBeGreaterThan(0)
  })
  it.each([['admin', bill({ payment_status: 'paid' })], ['manager', hidden({ payment_status: 'paid' })], ['admin', bill({ billing_type: 'exact', payment_status: 'pending' })], ['auditor', hidden()]])('%s: not offered when it does not apply', (role, b) => {
    as(role); list(b)
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull()
  })
  it.each([['admin', bill(), true], ['manager', hidden(), false]] as const)('%s: details show the payments and the button', async (role, entry, isAdmin) => {
    as(role)
    show(createElement(BillDetailDrawer, { open: true, onClose: none, entry, isAdmin, onEdit: none, onMarkAsPaid: none, onDelete: none }))
    await waitFor(() => expect(text()).toContain('UTR123'))
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeTruthy()
    expect(text()).not.toContain('Nothing to pay')
    expect(screen.queryByRole('button', { name: /^Reverse/ }) !== null).toBe(isAdmin)
  })
})

describe('a part-paid bill counts only what is left', () => {
  it('in the totals on the Bills page', async () => {
    db.bill = { ...db.bill, payment_status: 'partial', amount_paid: 15000 }
    const { result } = renderHook(() => useBill())
    await waitFor(() => expect(result.current.entries).toHaveLength(1))
    expect(result.current.getBillSummary()).toMatchObject({ totalPayableRTGS: 5000, totalReceivableRTGS: 0 })
  })
  it.each([['under', 20000, [5000, 20000], '25,000.00'], ['over', -20000, [20000], '20,000.00']] as const)('in the bank export, %s-billed', (billing_type, rtgs_amount, rows, total) => {
    const c = getPendingRTGSExcelConfig([bill({ billing_type, rtgs_amount, amount_paid: 15000 }), bill({ payment_status: 'pending' })], true)
    expect(c.data.map((r) => r.rtgs_amount)).toEqual(rows)
    expect(c.summaryData!.map((i) => i.value)).toContain(`₹${total}`)
  })
})

/** One bill everywhere: owed 1,20,000, paid 80,000, left 40,000. */
const under = (o: Partial<BillEntry> = {}) => bill({ quantity_mt: 40, quantity_kg: 40000, bill_rate: 42, actual_rate: 45, rate_difference: 3, rtgs_amount: 120000, amount_paid: 80000, ...o })
const over = (o: Partial<BillEntry> = {}) => under({ actual_rate: 39, rate_difference: -3, rtgs_amount: -120000, billing_type: 'over', ...o })
const masked = (direction: 'PAY' | 'RECEIVE' = 'PAY', o: Partial<BillEntry> = {}) => under({ actual_rate: null, rate_difference: null, rtgs_amount: 0, billing_type: 'exact', balance: { owed: 120000, left: 40000, direction }, ...o })
const LEFT = '40,000.00'
const FULL = '1,20,000.00'
/** Anything that would tell a Manager or Accountant the agreed rate. */
const RATE = /45\.00|39\.00|agreed|not rated/i

describe('every screen shows what is left on a part-paid bill', () => {
  const table = (b: BillEntry, role = 'admin') => { cleanup(); as(role); show(createElement(BillTable, { data: [b], onView: none, onEdit: none, onDelete: none, onMarkAsPaid: none })); return text() }
  const row = () => document.querySelector('tbody')!.textContent!
  const foot = () => screen.getByTestId('billing-totals').textContent!

  it('Bills list, Admin: left first, then the full amount, and the total counts what is left', () => {
    table(under())
    expect(row()).toContain(`${LEFT}of ${FULL}`)
    expect(foot()).toContain(LEFT)
    table(over())
    expect(row()).toContain(`Supplier owes you ${LEFT}of ${FULL}`)
  })
  it('Bills list, Admin: with nothing paid only the full amount; when all is paid, 0', () => {
    table(under({ amount_paid: 0, payment_status: 'pending' }))
    expect(row()).toContain(FULL)
    expect(row()).not.toContain('of ')
    table(under({ amount_paid: 120000, payment_status: 'paid' }))
    expect(row()).toContain(`0.00of ${FULL}`)
  })
  it.each(['manager', 'accountant', 'auditor'])('Bills list, %s: left, without the agreed rate', (role) => {
    table(masked(), role)
    expect(screen.getByRole('columnheader', { name: 'Amount left (₹)' })).toBeTruthy()
    expect(row()).toContain(`${LEFT}of ${FULL}`)
    expect(foot()).toContain(LEFT)
    expect(text()).not.toMatch(RATE)
    table(masked('RECEIVE'), role)
    expect(row()).toContain(`Supplier owes you ${LEFT}`)
  })
  it('Bills list, Manager: no amount and no payment while a rate is missing; a dash when the amounts did not load', () => {
    table(masked('PAY', { balance: { owed: null, left: null, direction: null }, payment_status: 'pending', amount_paid: 0 }), 'manager')
    expect(row()).toContain('—')
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull()
    expect(text()).not.toMatch(RATE)
    table(masked('PAY', { balance: undefined }), 'manager')
    expect(row()).toContain('—')
    expect(screen.getAllByRole('button', { name: 'Record payment' })).toHaveLength(1)
  })
  it.each([['under', under(), `Pay ₹${LEFT} by RTGS`], ['over', over(), `Recover ₹${LEFT} from the supplier`], ['paid', under({ amount_paid: 120000, payment_status: 'paid' }), 'Paid in full'], ['received', over({ amount_paid: 120000, payment_status: 'paid' }), 'Received in full']] as const)('bill details, %s', async (_w, entry, want) => {
    show(createElement(BillDetailDrawer, { open: true, onClose: none, entry, isAdmin: true }))
    expect(text()).toContain(want)
    await waitFor(() => expect(text()).toContain('UTR123'))
  })
  it('Bills CSV keeps the full amount for Admin and adds Paid and Left', () => {
    const csv = (b: BillEntry, admin: boolean) => { const c = getBillCSVData([b], admin); return { row: c.data[0] as Record<string, unknown>, labels: c.headers.map((h) => h.label), keys: c.headers.map((h) => h.key) } }
    expect(csv(under(), true).row).toMatchObject({ rtgs_amount: 120000, amount_paid: 80000, amount_left: 40000 })
    expect(csv(over(), true).row).toMatchObject({ rtgs_amount: -120000, amount_paid: 80000, amount_left: -40000 })
    const m = csv(masked(), false)
    expect(m.labels).toEqual(expect.arrayContaining(['Paid', 'Left']))
    expect(m.keys.join()).not.toMatch(/actual_rate|rate_difference|rtgs_amount/)
    expect(m.row).toMatchObject({ amount_paid: 80000, amount_left: 40000 })
    expect(csv(masked('PAY', { balance: undefined }), false).row.amount_left).toBe('—')
    expect(csv(under({ rate_difference: null, rtgs_amount: 0, billing_type: 'unrated' }), true).row.amount_left).toBe('Not available')
  })
  it('bank export, Manager: every unpaid bill we must pay, only what is left, and no agreed rate', () => {
    const paid = masked('PAY', { payment_status: 'paid', balance: { owed: 9, left: 0, direction: 'PAY' } })
    const equal = masked('PAY', { payment_status: 'pending', balance: { owed: 0, left: 0, direction: 'PAY' } })
    const unknown = masked('PAY', { payment_status: 'pending', balance: { owed: null, left: null, direction: null } })
    const list = unpaidForBank([masked(), masked('RECEIVE'), paid, equal, unknown], false)
    const c = getPendingRTGSExcelConfig(list, false)
    expect(c.data.map((r) => r.amount_left)).toEqual([40000])
    expect(c.headers.map((h) => h.label)).toContain('Left to pay (₹)')
    expect(JSON.stringify(c)).not.toMatch(/actual_rate|rate_difference|rtgs_amount|not rated|not available|agreed/i)
    expect(c.summaryData).toContainEqual({ label: 'Needs Admin check', value: '1' })
    expect(getPendingRTGSPDFConfig(list, false).data.map((r) => r.amount_left)).toEqual([40000])
  })
  it('bank export, Admin: a paid bill and equal rates are not in it', () => {
    const list = unpaidForBank([under(), under({ payment_status: 'paid', amount_paid: 120000 }), under({ billing_type: 'exact', rate_difference: 0, rtgs_amount: 0, amount_paid: 0, payment_status: 'pending' })], true)
    expect(getPendingRTGSExcelConfig(list, true).data.map((r) => r.rtgs_amount)).toEqual([40000])
  })
  it.each(['admin', 'manager'])('Bills page, %s', async (role) => {
    as(role)
    db.bill = { ...db.bill, quantity_mt: 40, quantity_kg: 40000, bill_rate: 42, payment_status: 'partial', amount_paid: 80000, party_name: 'A', ...(role === 'admin' ? { actual_rate: 45, rtgs_amount: 120000 } : { actual_rate: undefined }) }
    db.balances = [{ bill_id: 'b1-0000-0000', owed: 120000, amount_left: 40000, direction: 'PAY' }]
    show(createElement(ViewBills))
    await waitFor(() => expect(text()).toContain(`${LEFT}of ${FULL}`))
    if (role !== 'admin') expect(document.querySelector('table')!.textContent).not.toMatch(RATE)
  })
  it('figures and CSV from a database row', () => {
    const row = (o = {}, admin = true) => mapRowToBillEntry({ id: 'b1-0000-0000', bill_date: '2026-12-01', lorry_no: 'L1', party_id: P, quality_grade_id: G, quantity_mt: 40, quantity_kg: 40000, actual_rate: 45, bill_rate: 42, amount_paid: 80000, payment_status: 'partial', ...o } as never, admin)
    const csv = (b: BillEntry, admin: boolean) => getBillCSVData([b], admin).data[0] as Record<string, unknown>
    expect(billBalance(row())).toEqual({ owed: 120000, left: 40000, direction: 'PAY' })
    expect(billBalance(row({ actual_rate: 39 }))).toEqual({ owed: 120000, left: 40000, direction: 'RECEIVE' })
    expect(billBalance(row({ actual_rate: 0 }))).toBeNull()
    expect(csv(row({ actual_rate: 0 }), true)).toMatchObject({ rate_difference: 'Not available', rtgs_amount: 'Not available' })
    expect(csv(row(), true)).toMatchObject({ rtgs_amount: 120000, amount_paid: 80000, amount_left: 40000 })
    const m = csv({ ...row({ actual_rate: null }, false), balance: { owed: 120000, left: 40000, direction: 'PAY' } }, false)
    expect(m).toMatchObject({ amount_paid: 80000, amount_left: 40000 })
    expect(Object.keys(m).join()).not.toMatch(/actual_rate|difference|rtgs_amount/)
  })
  it.each([[45, 'PAY', 'Paid'], [39, 'RECEIVE', 'Received']])('quick settle at %s: owed, paid and left', (actual_rate, _d, word) => {
    const item = { id: 'b1', bill_date: '2026-12-01', lorry_no: 'L1', party_id: P, quality_grade_id: G, quantity_mt: 40, actual_rate, bill_rate: 42, amount_paid: 80000, payment_status: 'partial' }
    show(createElement(QuickSettleModal, { open: true, onClose: none, onSuccess: none, isAdmin: true, item }))
    expect(text()).toMatch(new RegExp(`Owed₹1,20,000\\.00${word}₹80,000\\.00Left₹40,000\\.00`))
    cleanup()
    show(createElement(QuickSettleModal, { open: true, onClose: none, onSuccess: none, isAdmin: true, item: { ...item, bill_rate: null, amount_paid: 0 } }))
    expect(text()).not.toMatch(/Owed₹/)
  })
  it.each([[45, '₹40,000'], [39, '₹-40,000']])('Rate Difference, grouped view, agreed %s: each load shows its balance', async (sauda_rate, want) => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    db.report = [{ bill_id: 'b1', bill_date: today, party_id: P, party_name: 'Supplier A', item_name: 'Scrap', qty: 40, bill_rate: 42, sauda_rate, paid_amount: 80000, payment_status: 'partial' }]
    show(createElement(RateDifferenceReport))
    fireEvent.click((await screen.findAllByText('Supplier A')).find((e) => e.closest('tr'))!)
    const inner = await waitFor(() => { const t = [...document.querySelectorAll('td table')][0]; expect(t).toBeTruthy(); return t })
    expect([...inner.querySelectorAll('th')].map((h) => h.textContent)).toContain('Balance (₹)')
    expect(inner.querySelector('tbody')!.textContent).toContain(want)
  })
  it('Dashboard counts part-paid bills as pending', async () => {
    db.bill = { ...db.bill, payment_status: 'partial', amount_paid: 5000 }
    const { result } = renderHook(() => useDashboard(), { wrapper: ({ children }) => createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, children) })
    await waitFor(() => expect(result.current.data.kpis.pendingBills).toBe(1))
  })
})

describe('amounts for Manager and Accountant come from the database', () => {
  beforeEach(() => as('manager'))
  it('each bill gets its own', async () => {
    db.balances = [{ bill_id: 'b1-0000-0000', owed: 120000, amount_left: 40000, direction: 'RECEIVE' }]
    expect((await fetchBillSettlements())[0]).toMatchObject({ actual_rate: null, balance: { owed: 120000, left: 40000, direction: 'RECEIVE' } })
  })
  it('if they cannot be read, the bills still open', async () => {
    db.refuse.get_bill_balances = 'offline'
    const [b] = await fetchBillSettlements()
    expect(b.id).toBe('b1-0000-0000')
    expect(b.balance).toBeUndefined()
  })
  it('Admin does not ask for them', async () => {
    as('admin')
    await fetchBillSettlements()
    expect(calls('get_bill_balances')).toHaveLength(0)
  })
})

describe('an agreed rate of 0 is not a rate', () => {
  it.each([0, -1])('the bill form refuses %s', (v) => {
    expect(agreedRateField.safeParse(v).success).toBe(false)
    expect(agreedRateProblem(true, v)).toBe('Enter an agreed rate above 0')
    expect(agreedRateProblem(true, v, true)).toBe('Enter an agreed rate above 0')
    expect(agreedRateProblem(false, v)).toBeNull()
  })
  it('a stored 0 gives no amount on bills or in the report, and cannot be paid', async () => {
    db.bill = { ...db.bill, actual_rate: 0, rate_diff: -38, rtgs_amount: -380000, billing_type: 'over' }
    const [b] = await fetchBillSettlements()
    expect(b).toMatchObject({ actual_rate: 0, rate_difference: null, rtgs_amount: 0, billing_type: 'unrated' })
    db.report = [{ bill_id: 'b1', bill_date: '2026-12-01', qty: 10, bill_rate: 38, sauda_rate: 0, difference: -38, paid_amount: 0 }]
    expect((await fetchRateDifferenceDetails())[0]).toMatchObject({ sauda_rate: 0, difference: null, total_amount: null, balance_amount: null })
  })
})

describe('nothing else saves a payment', () => {
  it('the bill form has no payment fields', () => {
    const { container } = show(createElement(BillEntryForm, { initialData: bill(), onSubmit: async () => {}, isAdmin: true }))
    expect(container.querySelector('select[id$="-status"], input[id$="-utr"]')).toBeNull()
  })
  it('quick settle saves the rates and notes only', async () => {
    const onSuccess = vi.fn()
    show(createElement(QuickSettleModal, { open: true, onClose: none, onSuccess, isAdmin: true, item: { id: 'b1', bill_date: '2026-12-01', lorry_no: 'L1', party_id: P, quality_grade_id: G, quantity_mt: 10, actual_rate: 40, bill_rate: 38 } }))
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(onSuccess).toHaveBeenCalled())
    const sent = calls('bill_settlements').find((c) => c.op === 'update')!.payload!
    expect(Object.keys(sent).sort()).toEqual(['actual_rate', 'bill_rate', 'notes'])
  })
  it('the bill service never sends one, whatever it is given', async () => {
    const extra = { payment_status: 'paid', bank_utr: 'X', rtgs_reference: 'X', payment_mode: 'Cash' }
    await createBillSettlement({ party_id: P, quality_grade_id: G, bill_date: '2026-12-01', quantity_mt: 10, bill_rate: 38, actual_rate: 40, lorry_no: 'L1', ...extra } as never)
    await updateBillSettlement('b1', { bill_rate: 38, notes: 'n', ...extra } as never)
    const sent = db.calls.filter((c) => c.op === 'insert' || c.op === 'update')
    expect(sent).toHaveLength(2)
    for (const c of sent) expect(Object.keys(c.payload!).join()).not.toMatch(PAYMENT_FIELDS)
  })
  it.each(['admin', 'manager'])('%s settles through the database function', async (role) => {
    as(role)
    await settleBillPayment('b1', 'U1')
    expect(calls('settle_bill')[0].payload).toEqual({ p_id: 'b1', p_utr: 'U1' })
    expect(db.calls.filter((c) => c.op === 'update')).toHaveLength(0)
  })
  it('Admin deletes through the function that keeps the payment history; others delete directly', async () => {
    await deleteBillSettlement('b1')
    expect(calls('delete_reversed_bill')[0].payload).toEqual({ p_bill_id: 'b1' })
    as('manager')
    await deleteBillSettlement('b1')
    expect(calls('bill_settlements').some((c) => c.op === 'delete')).toBe(true)
  })
})

/** Every kind of bill together. To pay 40,000 + 20,000. To receive 30,000 + 12,000. Netted it would be 18,000, which must never be shown. */
describe('money to pay and money to receive are never netted', () => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const load = (lorry: string, supplier: string, grade: string, mt: number, inv: number, agreed: number | null, paid: number, status: string) => ({ lorry, supplier, grade, mt, inv, agreed, paid, status, signed: agreed === null ? null : Math.round((agreed - inv) * mt * 1000) })
  const loads = [
    load('PAY-PART', 'Supplier A', 'HMS', 40, 42, 45, 80000, 'partial'),
    load('REC-PART', 'Supplier A', 'HMS', 40, 42, 40, 50000, 'partial'),
    load('UNRATED', 'Supplier A', 'HMS', 10, 38, null, 0, 'pending'),
    load('PAY-PAID', 'Supplier B', 'Turning', 10, 38, 40, 20000, 'paid'),
    load('REC-PAID', 'Supplier B', 'Turning', 10, 40, 38, 20000, 'paid'),
    load('PAY-NEW', 'Supplier B', 'Turning', 10, 38, 40, 0, 'pending'),
    load('REC-NEW', 'Supplier B', 'Turning', 10, 40, 38.8, 0, 'pending'),
  ]
  const NETTED = /18,000|48,000|1,70,000|1,22,000|1,02,000/
  const withLoads = (role: string) => {
    as(role)
    db.bill = loads.map((l) => ({ id: l.lorry, party_id: P, quality_grade_id: G, lorry_no: l.lorry, bill_date: today, quantity_mt: l.mt, quantity_kg: l.mt * 1000, bill_rate: l.inv, payment_status: l.status, amount_paid: l.paid, party_name: l.supplier, created_at: null,
      ...(role === 'admin' ? { actual_rate: l.agreed, rate_diff: l.agreed === null ? null : l.agreed - l.inv, rtgs_amount: l.signed, parties: { name: l.supplier } } : {}) })) as never
    db.balances = loads.map((l) => ({ bill_id: l.lorry, owed: l.signed === null ? null : Math.abs(l.signed), amount_left: l.signed === null ? null : Math.abs(l.signed) - l.paid, direction: l.signed === null ? null : l.signed < 0 ? 'RECEIVE' : 'PAY' }))
    db.report = loads.map((l) => ({ bill_id: l.lorry, bill_date: today, party_id: l.supplier, party_name: l.supplier, item_name: l.grade, lorry_no: l.lorry, qty: l.mt, bill_rate: l.inv, sauda_rate: l.agreed, paid_amount: l.paid, payment_status: l.status }))
  }
  const rowOf = (lorry: string) => [...document.querySelectorAll('tr')].reverse().find((r) => r.textContent!.includes(lorry))! as HTMLElement
  const buttons = (lorry: string) => [...rowOf(lorry).querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent)

  /** Opens the row's menu, reads it and closes it again. */
  const menu = (lorry: string) => {
    const more = within(rowOf(lorry)).getByRole('button', { name: 'More actions' })
    fireEvent.click(more)
    const items = screen.getAllByRole('menuitem').map((b) => b.textContent)
    fireEvent.click(more)
    return items
  }

  it.each(['admin', 'manager'])('bank export, %s: only bills we must pay, and their total', async (role) => {
    withLoads(role)
    const isAdmin = role === 'admin'
    const key = isAdmin ? 'rtgs_amount' : 'amount_left'
    const bills = await fetchBillSettlements()
    // The second list still has the RECEIVE bills in it: the export itself must drop them too
    for (const list of [unpaidForBank(bills, isAdmin), bills.filter((b) => b.payment_status !== 'paid')]) {
      const xl = getPendingRTGSExcelConfig(list, isAdmin)
      const pdf = getPendingRTGSPDFConfig(list, isAdmin)
      for (const c of [xl, pdf]) {
        expect(c.data.map((r) => [r.lorry_number, r[key]])).toEqual([['PAY-PART', 40000], ['PAY-NEW', 20000]])
        expect(c.totalsRow).toMatchObject({ [key]: 60000, quantity_mt: 50 })
      }
      for (const items of [xl.summaryData!, pdf.summaryItems!]) {
        expect(items.map((i) => i.value)).toContain('₹60,000.00')
        expect(items).toContainEqual(isAdmin ? { label: 'Not rated, at invoice rate', value: '1 bill, ₹3,80,000.00' } : { label: 'Needs Admin check', value: '1' })
      }
    }
  })

  /** All tab, so that settled bills are in the list too. */
  const openAll = () => render(createElement(MemoryRouter, { initialEntries: ['/bills?tab=all'] }, createElement(ViewBills)))
  const openBilling = async (role: string) => {
    withLoads(role)
    openAll()
    await waitFor(() => expect(rowOf('REC-NEW')).toBeTruthy())
  }
  it.each(['admin', 'manager'])('Bills page, %s: "Record payment" on every unpaid bill with an amount, "Add rate" only for the role that has the missing rate, neither on settled bills', async (role) => {
    await openBilling(role)
    const action = (l: (typeof loads)[number]) => (l.status === 'paid' ? [] : l.agreed !== null ? ['Record payment'] : role === 'admin' ? ['Add rate'] : [])
    for (const l of loads) expect([l.lorry, buttons(l.lorry)]).toEqual([l.lorry, [...action(l), 'More actions']])
    expect(text()).not.toContain('Mark settled')
  })
  it.each(['admin', 'manager'])('Bills page, %s: "Record payment" on a part-paid bill opens the payment window for that bill', async (role) => {
    await openBilling(role)
    fireEvent.click([...rowOf('PAY-PART').querySelectorAll('button')].find((b) => b.textContent === 'Record payment')!)
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('PAY-PART · Supplier A')
    await waitFor(() => expect(calls('get_bill_payments').map((c) => c.payload)).toContainEqual({ p_bill_id: 'PAY-PART' }))
    expect(document.getElementById('modal-bill-rate')).toBeNull()
  })
  const details = () => screen.findByRole('dialog', { name: /BILL-/ })
  it('Bills page, Admin: clicking a bill opens its details with the payments and Reverse, and a reversal reloads the list', async () => {
    await openBilling('admin')
    fireEvent.click(rowOf('PAY-PAID').querySelector('td')!)
    const drawer = await details()
    await waitFor(() => expect(drawer.textContent).toContain('UTR123'))
    expect(drawer.textContent).toContain('Supplier B')
    expect(drawer.textContent).toContain('Agreed rate')
    expect(calls('get_bill_payments').map((c) => c.payload)).toEqual([{ p_bill_id: 'PAY-PAID' }])
    const loadsBefore = calls('get_bill_settlements_admin').length
    fireEvent.click(within(drawer).getByRole('button', { name: /^Reverse/ }))
    fireEvent.change(within(drawer).getByLabelText('Reason'), { target: { value: 'Wrong amount' } })
    fireEvent.click(within(drawer).getByRole('button', { name: 'Confirm reversal' }))
    await waitFor(() => expect(calls('reverse_bill_payment').map((c) => c.payload)).toEqual([{ p_payment_id: 'p1', p_reason: 'Wrong amount', p_request_id: expect.any(String) }]))
    await waitFor(() => expect(calls('get_bill_settlements_admin').length).toBe(loadsBefore + 1))
    expect(await details()).toBeTruthy() // stays open, so the reversal can be seen
  })
  it.each(['manager', 'accountant', 'auditor'])('Bills page, %s: details show the payments, without Reverse or the agreed rate', async (role) => {
    await openBilling(role)
    fireEvent.click(rowOf('PAY-PART').querySelector('td')!)
    const drawer = await details()
    await waitFor(() => expect(drawer.textContent).toContain('UTR123'))
    expect(within(drawer).queryByRole('button', { name: /Reverse/ })).toBeNull()
    expect(drawer.textContent).not.toMatch(RATE)
    expect(within(drawer).queryByRole('button', { name: 'Record payment' }) !== null).toBe(role !== 'auditor')
  })
  it('Bills page: a bill opens with the Enter key, and its buttons do not open the details', async () => {
    await openBilling('admin')
    fireEvent.click([...rowOf('PAY-PART').querySelectorAll('button')].find((b) => b.textContent === 'Record payment')!)
    expect(await screen.findByRole('dialog', { name: 'Record payment' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: /BILL-/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.keyDown(rowOf('PAY-PART'), { key: 'Enter' })
    expect(rowOf('PAY-PART').tabIndex).toBe(0)
    expect(await details()).toBeTruthy()
  })
  it('Bills page: "Record payment" and "Delete" in the details work on that bill', async () => {
    await openBilling('admin')
    fireEvent.click(rowOf('REC-PART').querySelector('td')!)
    fireEvent.click(within(await details()).getByRole('button', { name: 'Record payment' }))
    expect((await screen.findByRole('dialog', { name: 'Record payment' })).textContent).toContain('REC-PART · Supplier A')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(rowOf('REC-NEW').querySelector('td')!)
    fireEvent.click(within(await details()).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(text()).toContain('This permanently deletes the bill for REC-NEW'))
    expect(db.calls.filter((c) => c.op === 'delete' || /delete/.test(c.target))).toEqual([])
  })

  // The database refuses to change or delete a bill that is part paid or settled, for every role, also when it was settled at 0.
  const LOCK_NOTE = /has a payment, so its rates cannot be changed and it cannot be deleted\. An Admin can reverse the payment first\./
  it.each(['admin', 'manager', 'accountant', 'auditor'])('details, %s: a bill with a payment has no Edit rates or Delete and says why; a pending bill has both', async (role) => {
    await openBilling(role)
    const canEdit = role !== 'auditor'
    for (const [lorry, locked] of [['PAY-PART', true], ['PAY-PAID', true], ['REC-NEW', false]] as const) {
      fireEvent.click(rowOf(lorry).querySelector('td')!)
      const drawer = await details()
      for (const name of ['Edit rates', 'Delete']) expect([lorry, name, within(drawer).queryByRole('button', { name }) !== null]).toEqual([lorry, name, canEdit && !locked])
      expect([lorry, LOCK_NOTE.test(drawer.textContent!)]).toEqual([lorry, canEdit && locked])
      fireEvent.click(within(drawer).getByRole('button', { name: 'Close' }))
    }
  })
  it('details: a bill settled at 0 is locked too', () => {
    as('admin')
    show(createElement(BillDetailDrawer, { open: true, onClose: none, entry: bill({ payment_status: 'paid', amount_paid: 0 }), isAdmin: true, onEdit: none, onDelete: none }))
    expect(screen.queryByRole('button', { name: 'Edit rates' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
    expect(text()).toMatch(LOCK_NOTE)
  })
  it.each(['admin', 'manager'])('Bills page, %s: Delete in the row menu is only on bills without a payment', async (role) => {
    await openBilling(role)
    expect(loads.filter((l) => menu(l.lorry).includes('Delete bill')).map((l) => l.lorry)).toEqual(['UNRATED', 'PAY-NEW', 'REC-NEW'])
  })
  it.each(['admin', 'manager'])('Bills, %s: Edit and Delete in the row menu are only on bills without a payment', async (role) => {
    withLoads(role)
    show(createElement(BillTable, { data: await fetchBillSettlements(), onView: none, onEdit: none, onDelete: none }))
    for (const name of ['Edit bill', 'Delete bill']) expect([name, loads.filter((l) => menu(l.lorry).includes(name)).map((l) => l.lorry)]).toEqual([name, ['UNRATED', 'PAY-NEW', 'REC-NEW']])
  })

  const Where = () => { const l = useLocation(); return createElement('span', { 'data-testid': 'where' }, l.pathname + l.search) }
  const where = () => screen.getByTestId('where').textContent
  const app = (start: string) => render(createElement(MemoryRouter, { initialEntries: [start] }, createElement(Where), createElement(Routes, null,
    createElement(Route, { path: '/bills', element: createElement(ViewBills) }),
    createElement(Route, { path: '/billing/list', element: createElement(ViewBills) }),
    createElement(Route, { path: '/billing/edit/:id', element: createElement(EditBillEntry) }))))
  const editFrom = async (start: string) => {
    withLoads('manager')
    db.bill = (db.bill as never as Record<string, unknown>[]).map((b) => ({ ...b, party_code: 'SUP-B' })) as never
    app(start)
    await waitFor(() => expect(rowOf('REC-NEW')).toBeTruthy())
    fireEvent.click(rowOf('REC-NEW').querySelector('td')!)
    fireEvent.click(within(await details()).getByRole('button', { name: 'Edit rates' }))
    expect(where()).toBe('/billing/edit/REC-NEW')
    await screen.findByRole('button', { name: 'Save changes' })
  }
  it('Edit rates: says it is loading, never "not found", until the bill is there', async () => {
    withLoads('manager')
    app('/billing/edit/REC-NEW')
    expect(text()).not.toMatch(/not found/i)
    expect(screen.getByRole('status').textContent).toMatch(/loading/i)
    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeTruthy()
  })
  it('Edit rates: a bill that does not exist is still "not found" once loading is done', async () => {
    withLoads('manager')
    app('/billing/edit/NO-SUCH-BILL')
    await waitFor(() => expect(text()).toContain('Bill Entry Not Found'))
  })
  it.each([['/bills'], ['/bills?tab=all']])('Edit rates opened from %s goes back there on Cancel, Back and Save', async (start) => {
    for (const leave of ['Cancel', /^Back to/, 'Save changes']) {
      await editFrom(start)
      if (leave === 'Save changes') db.bill = (db.bill as never as Record<string, unknown>[]).find((b) => b.id === 'REC-NEW')! // read back as one row
      fireEvent.click(screen.getByRole(leave instanceof RegExp ? 'link' : 'button', { name: leave }))
      await waitFor(() => expect(where()).toBe(start))
      if (leave === 'Save changes') expect(db.calls.some((c) => c.op === 'update')).toBe(true)
      cleanup()
    }
  })
  it('Edit rates opened by its address goes back to All bills', async () => {
    withLoads('manager')
    app('/billing/edit/REC-NEW')
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(where()).toBe('/billing/list'))
  })

  it.each([['admin', 'get_bill_settlements_admin'], ['manager', 'get_bill_settlements_billing']])('Bills page, %s: when %s fails it says so and can try again', async (role, source) => {
    withLoads(role)
    db.refuse[source] = 'offline'
    app('/bills')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('The bills could not be loaded')
    expect(text()).not.toContain('No bills')
    expect(screen.queryByTestId('billing-totals')).toBeNull()
    expect(screen.getAllByRole('tab').map((t) => t.textContent).join()).not.toMatch(/\d/)
    delete db.refuse[source]
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(rowOf('REC-NEW')).toBeTruthy())
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('Bills page: no bills at all is not an error', async () => {
    withLoads('admin')
    db.bill = [] as never
    app('/bills')
    await waitFor(() => expect(text()).toContain('No bills'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByTestId('billing-totals').textContent).toContain('0 bills')
  })
  it.each(['admin', 'manager'])('Bills page, %s: the foot shows To pay and To receive, using what is left, never netted', async (role) => {
    await openBilling(role)
    const foot = screen.getByTestId('billing-totals').textContent!
    expect(foot).toContain('7 bills')
    expect(foot).toContain('130.000 MT')
    expect(foot).toContain('To pay ₹60,000.00')
    expect(foot).toContain('To receive ₹42,000.00')
    expect(foot).toContain(role === 'admin' ? '1 not rated, ₹3,80,000.00 at invoice rate' : '1 needs Admin check')
    expect(foot).not.toMatch(NETTED)
    if (role !== 'admin') expect(foot).not.toMatch(RATE)
  })
  it.each(['admin', 'manager'])('Bills page, %s: the Open count follows the dates and the search, like the list, and older unpaid bills are in it', async (role) => {
    withLoads(role)
    const bills = db.bill as never as Record<string, unknown>[]
    db.bill = [...bills, { ...bills.find((b) => b.id === 'PAY-NEW')!, id: 'OLD', lorry_no: 'OLD', bill_date: '2020-01-15' }] as never
    app('/bills')
    await waitFor(() => expect(rowOf('REC-NEW')).toBeTruthy())
    const tab = () => screen.getByRole('tab', { name: /open/i }).textContent
    expect(rowOf('OLD')).toBeTruthy() // no date limit until one is chosen
    expect(tab()).toContain('(6)')
    fireEvent.click(screen.getByRole('button', { name: /bill date/i }))
    fireEvent.click(await screen.findByRole('button', { name: 'This month' }))
    await waitFor(() => expect(rowOf('OLD')).toBeUndefined()) // outside this month
    expect(rowOf('REC-NEW')).toBeTruthy()
    expect(tab()).toContain('(5)')
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'PAY-NEW' } })
    await waitFor(() => expect(tab()).toContain('(1)'))
  })
  it('Bills page: the foot follows the search', async () => {
    await openBilling('admin')
    fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'REC-PART' } })
    await waitFor(() => expect(screen.getByTestId('billing-totals').textContent).toContain('1 bill,'))
    expect(screen.getByTestId('billing-totals').textContent).toContain('To pay ₹0.00 · To receive ₹30,000.00')
  })
  it('Bills page, Manager: a dash for both totals when no amount is known', async () => {
    withLoads('manager')
    db.balances = []
    openAll()
    await waitFor(() => expect(rowOf('REC-NEW')).toBeTruthy())
    expect(screen.getByTestId('billing-totals').textContent).toContain('To pay — · To receive —')
  })

  it.each(['admin', 'manager'])('Bills, %s: "Record payment" only where something can be paid', async (role) => {
    withLoads(role)
    const data = await fetchBillSettlements()
    show(createElement(BillTable, { data, onView: none, onEdit: none, onDelete: none, onMarkAsPaid: none }))
    expect(loads.filter((l) => buttons(l.lorry).includes('Record payment')).map((l) => l.lorry).sort()).toEqual(['PAY-NEW', 'PAY-PART', 'REC-NEW', 'REC-PART'])
  })

  it.each(['admin', 'manager'])('Bills, %s: the total at the foot is split, using what is left', async (role) => {
    withLoads(role)
    show(createElement(BillTable, { data: await fetchBillSettlements(), onView: none, onEdit: none, onDelete: none }))
    const foot = screen.getByTestId('billing-totals').textContent!
    expect(foot).toContain('7 bills')
    expect(foot).toContain('To pay ₹60,000.00')
    expect(foot).toContain('To receive ₹42,000.00')
    expect(foot).not.toMatch(NETTED)
    expect(foot).not.toMatch(/Amount to pay|Left to pay/)
    if (role === 'admin') expect(foot).toContain('1 not rated, ₹3,80,000.00 at invoice rate')
    else expect(foot).not.toMatch(RATE)
  })
  it.each(['admin', 'manager'])('Bills, %s: only money to receive is never shown as money to pay', async (role) => {
    withLoads(role)
    show(createElement(BillTable, { data: (await fetchBillSettlements()).filter((b) => b.lorry_number === 'REC-PART'), onView: none, onEdit: none, onDelete: none }))
    const foot = screen.getByTestId('billing-totals').textContent!
    expect(foot).toContain('To pay ₹0.00')
    expect(foot).toContain('To receive ₹30,000.00')
  })
  it('Bills, Manager: a dash for both totals when no amount is known', async () => {
    withLoads('manager')
    show(createElement(BillTable, { data: [masked('PAY', { balance: undefined })], onView: none, onEdit: none, onDelete: none }))
    expect(screen.getByTestId('billing-totals').textContent).toMatch(/To pay —.*To receive —/)
  })

  it.each(['admin', 'manager'])('Bills summary, %s: what is left each way, and no netted or added figure', async (role) => {
    withLoads(role)
    const { result } = renderHook(() => useBill())
    await waitFor(() => expect(result.current.entries).toHaveLength(7))
    const summary = result.current.getBillSummary()
    expect(summary).toMatchObject({ totalPayableRTGS: 60000, totalReceivableRTGS: 42000, totalUnderBillingAmount: 60000, totalOverBillingAmount: 42000 })
    expect(Object.values(summary)).not.toContain(18000)
    expect(Object.values(summary)).not.toContain(102000)
    show(createElement(BillSummaryBar, { summary }))
    expect(text()).toContain('To pay₹60,000.00')
    expect(text()).toContain('To receive₹42,000.00')
    expect(text()).not.toMatch(NETTED)
    expect(text()).not.toMatch(/net /i)
  })

  it('Bill register, Excel and PDF: To pay and To receive have their own column and total', async () => {
    withLoads('admin')
    const bills = await fetchBillSettlements()
    const { result } = renderHook(() => useBill())
    await waitFor(() => expect(result.current.entries).toHaveLength(7))
    for (const summary of [undefined, result.current.getBillSummary()]) {
      const xl = getBillExcelConfig(bills, summary, undefined, true)
      const pdf = getBillPDFConfig(bills, summary, undefined, true)
      expect(xl.headers.map((h) => h.key)).toEqual(expect.arrayContaining(['rtgs_amount', 'to_pay', 'to_receive']))
      expect(pdf.columns.map((c) => c.dataKey)).toEqual(expect.arrayContaining(['rtgs_amount', 'to_pay', 'to_receive']))
      for (const [c, items] of [[xl, xl.summaryData!], [pdf, pdf.summaryItems!]] as const) {
        expect(c.totalsRow).toMatchObject({ to_pay: 60000, to_receive: 42000 })
        expect(c.totalsRow).not.toHaveProperty('rtgs_amount')
        expect(items).toContainEqual({ label: 'To pay', value: '₹60,000.00' })
        expect(items).toContainEqual({ label: 'To receive', value: '₹42,000.00' })
        expect(JSON.stringify(items)).not.toMatch(NETTED)
        expect(JSON.stringify(items)).not.toMatch(/net rtgs/i)
        const cell = (lorry: string) => { const row = c.data.find((d) => d.lorry_number === lorry)!; return [row.to_pay, row.to_receive] }
        expect([cell('PAY-PART'), cell('REC-PART'), cell('PAY-PAID'), cell('UNRATED')]).toEqual([[40000, 0], [0, 30000], [0, 0], ['Not available', 'Not available']])
      }
    }
  })
  it('Bill register, Manager: still no amounts from the agreed rate', async () => {
    withLoads('manager')
    const bills = await fetchBillSettlements()
    const xl = getBillExcelConfig(bills, undefined, undefined, false)
    expect(xl.headers.map((h) => h.key).join()).not.toMatch(/to_pay|to_receive|rtgs_amount/)
    expect(xl.totalsRow).toEqual({ date: 'TOTALS', quantity_mt: 130 })
  })

  it('Unpaid bills table: both totals, using what is left', async () => {
    withLoads('admin')
    const data = (await fetchBillSettlements()).filter((b) => b.payment_status !== 'paid')
    show(createElement(PendingTable, { data, selectedIds: [], onToggleSelectAll: none, onToggleSelectRow: none, onView: none, onEdit: none, onDelete: none, onMarkAsPaid: none, isFiltered: false } as never))
    const foot = document.querySelector('tfoot')!.textContent!
    expect(foot).toContain('To pay₹60,000.00')
    expect(foot).toContain('To receive₹42,000.00')
    expect(foot).not.toMatch(NETTED)
    expect(foot).not.toMatch(/net payable/i)
  })
  it('Settling several bills: both totals, using what is left', async () => {
    withLoads('admin')
    const bulkEntries = (await fetchBillSettlements()).filter((b) => b.payment_status !== 'paid' && b.lorry_number !== 'UNRATED')
    show(createElement(MarkAsPaidModal, { open: true, onClose: none, bulkEntries, onConfirm: async () => {} }))
    expect(text()).toContain('To pay₹60,000.00')
    expect(text()).toContain('To receive₹42,000.00')
    expect(text()).not.toMatch(NETTED)
  })

  /** The same seven loads as the database returns them for Rate Variance. The database still sends its net figure; no screen may show it. */
  const withVariance = () => {
    withLoads('admin')
    const rows = loads.map((l) => ({ id: l.lorry, txn_date: today, lorry_no: l.lorry, party_id: l.supplier, party_code: null, party_name: l.supplier, qty_kg: l.mt * 1000, qty_mt: l.mt, actual_rate: l.agreed, bill_rate: l.inv, rate_diff: l.agreed === null ? null : l.agreed - l.inv, variance_amount: l.signed, variance_type: l.signed === null ? 'UNRATED' : l.signed < 0 ? 'OVER' : 'UNDER' }))
    const party = (id: string, over: number, under: number) => ({ party_id: id, party_code: null, party_name: id, party_city: null, bill_count: 3, total_qty_kg: 1, total_qty_mt: 1, over_billed_total: over, under_billed_total: under, net_variance: over + under, flagged_count: 0 })
    db.rpc = {
      get_rate_variance_report: rows,
      get_rate_variance_summary: [{ row_count: 7, total_qty_kg: 130000, total_qty_mt: 130, net_variance: 48000, over_billed_total: -112000, under_billed_total: 160000, no_contract_count: 0, mismatch_count: 0 }],
      // The database sorts by its net figure: C (net −90,000) first
      get_rate_variance_by_party: [party('Supplier C', -90000, 0), party('Supplier A', -80000, 120000), party('Supplier B', -32000, 40000)],
      get_rate_variance_unbilled: [],
    }
  }
  const openVariance = async (tab?: string) => {
    withVariance()
    show(createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, createElement(RateVarianceReport)))
    await waitFor(() => expect(document.querySelector('tfoot')).toBeTruthy())
    if (tab) fireEvent.click(screen.getByRole('tab', { name: tab }))
  }
  it('Rate Variance, cards and bill list: over-billed and under-billed, no net', async () => {
    await openVariance()
    expect(text()).toContain('Over-billed−₹1,12,000.00')
    expect(text()).toContain('Under-billed+₹1,60,000.00')
    expect(text()).toContain('7 bills')
    const foot = document.querySelector('tfoot')!.textContent!
    expect(foot).toContain('Over-billed −₹1,12,000.00')
    expect(foot).toContain('Under-billed +₹1,60,000.00')
    expect(text()).not.toMatch(NETTED)
    expect(text()).not.toMatch(/net variance/i)
  })
  it('Rate Variance, by firm: no net column or total', async () => {
    await openVariance('Party-wise Summary')
    await waitFor(() => expect(screen.getByRole('columnheader', { name: 'Under-billed ₹' })).toBeTruthy())
    expect(screen.queryByRole('columnheader', { name: /net/i })).toBeNull()
    const foot = document.querySelector('tfoot')!.textContent!
    expect(foot).toContain('−₹1,12,000.00+₹1,60,000.00')
    expect(document.querySelector('table')!.textContent).not.toMatch(NETTED)
    expect(document.querySelector('tbody')!.textContent).not.toMatch(/₹8,000\.00/)
  })
  /** The live app keeps results for 5 minutes (App.tsx). These use the same setting: without it the old fault cannot be seen. */
  const liveClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 5 * 60 * 1000 } } })
  const variancePage = (client: QueryClient) => show(createElement(QueryClientProvider, { client }, createElement(RateVarianceReport)))
  const billBefore = { id: 'x', txn_date: today, lorry_no: 'PART-30', party_id: 'S', party_name: 'Supplier S', qty_kg: 30000, qty_mt: 30, actual_rate: 35, bill_rate: null, rate_diff: null, variance_amount: null, variance_type: 'UNRATED', settlement_status: 'Pending', contract_status: 'MISMATCH' }
  const billAfter = { ...billBefore, bill_rate: 33, rate_diff: 2, variance_amount: 60000, variance_type: 'UNDER' }
  const database = (row: Record<string, unknown>) => {
    const under = Number(row.variance_amount ?? 0)
    db.rpc = {
      get_rate_variance_report: [row],
      get_rate_variance_summary: [{ row_count: 1, total_qty_kg: 30000, total_qty_mt: 30, over_billed_total: 0, under_billed_total: under, no_contract_count: 0, mismatch_count: 1 }],
      get_rate_variance_by_party: [{ party_id: 'S', party_name: 'Supplier S', bill_count: 1, total_qty_kg: 30000, total_qty_mt: 30, over_billed_total: 0, under_billed_total: under, flagged_count: 1 }],
      get_rate_variance_unbilled: [],
    }
  }
  const settlement = () => screen.getByRole('combobox', { name: /Settlement/ })
  const cells = () => [...rowOf('PART-30').querySelectorAll('td')].map((c) => c.textContent).join('|')
  it('Rate Variance: Settlement All and Pending show the same figures after the invoice rate was entered', async () => {
    as('admin')
    database(billBefore)
    const client = liveClient()
    variancePage(client)
    await waitFor(() => expect(cells()).toContain('35.00'))
    expect(cells()).not.toContain('33.00')
    database(billAfter)
    fireEvent.change(settlement(), { target: { value: 'Pending' } })
    await waitFor(() => expect(cells()).toContain('33.00'))
    const pending = cells()
    expect(pending).toContain('60,000.00')
    fireEvent.change(settlement(), { target: { value: 'all' } })
    await waitFor(() => expect(calls('get_rate_variance_report').at(-1)!.payload!.p_filters).not.toHaveProperty('settlement_status', 'Pending'))
    await waitFor(() => expect(cells()).toBe(pending))
  })
  it.each([['Bill-wise', undefined], ['Party-wise Summary', 'Party-wise Summary']])('Rate Variance, %s: leaving the page, changing a bill and coming back shows the new figures', async (_name, tab) => {
    as('admin')
    database(billBefore)
    const client = liveClient()
    const go = async () => {
      variancePage(client)
      await waitFor(() => expect(document.querySelector('tfoot')).toBeTruthy())
      if (tab) fireEvent.click(screen.getByRole('tab', { name: tab }))
    }
    await go()
    await waitFor(() => expect(text()).toContain('Supplier S'))
    cleanup()
    database(billAfter)
    await go()
    await waitFor(() => expect(document.querySelector('tbody')!.textContent).toContain('60,000.00'))
    await waitFor(() => expect(text()).toContain('Under-billed+₹60,000.00')) // the card above the table
  })
  it('Rate Variance, by firm: sorted by under-billed, then over-billed, not by the net', async () => {
    withVariance()
    const f = { dateFrom: today, dateTo: today, partyId: 'all', gradeId: 'all', billType: 'all', settlement: 'all', flaggedOnly: false } as const
    expect((await fetchVarianceByParty(f)).map((r) => r.party_id)).toEqual(['Supplier A', 'Supplier B', 'Supplier C'])
  })

  it('Item-wise CSV: no column with the two directions netted', async () => {
    withLoads('admin')
    db.rpc = { get_item_wise_sauda_summary: [{ scrap_grade_name: 'HMS', hsn_code: '7204', total_deals: 2, total_quantity_mt: 80, weighted_avg_sauda_rate: 42.5, min_sauda_rate: 40, max_sauda_rate: 45, total_sauda_value_inr: 3400000, total_rtgs_difference_inr: 40000 }] }
    const files: Blob[] = []
    Object.assign(URL, { createObjectURL: (b: Blob) => { files.push(b); return 'blob:x' }, revokeObjectURL: none })
    show(createElement(ItemWiseSaudaTable))
    await waitFor(() => expect(screen.getAllByText('HMS').length).toBeGreaterThan(0))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(none)
    fireEvent.click(screen.getByRole('button', { name: /Export CSV/ }))
    click.mockRestore()
    const csv = await new Promise<string>((ok) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.readAsText(files[0]) })
    expect(csv).toContain('"Total agreed value (INR)"')
    expect(csv).toContain('3400000.00')
    expect(csv).not.toMatch(/RTGS Difference|40000\.00/)
  })

  it('Rate Difference totals', async () => {
    withLoads('admin')
    const rows = await fetchRateDifferenceDetails()
    expect(summarizeDeals(rows)).toMatchObject({ toPay: 60000, toReceive: 42000, paid: 100000, received: 70000, unratedCount: 1 })
    expect(groupDealsByParty(rows).map((g) => [g.partyName, g.toPay, g.toReceive, g.paid, g.received])).toEqual([['Supplier A', 40000, 30000, 80000, 50000], ['Supplier B', 20000, 12000, 20000, 20000]])
  })
  it('a bill paid beyond what it owes counts as nothing left, not as money to receive', async () => {
    withLoads('admin')
    const rows = (await fetchRateDifferenceDetails()).filter((r) => r.lorry_no === 'PAY-PAID').map((r) => ({ ...r, paid_amount: 25000, balance_amount: -5000 }))
    expect(summarizeDeals(rows)).toMatchObject({ toPay: 0, toReceive: 0 })
  })

  const openReport = async (tab?: string) => {
    withLoads('admin')
    show(createElement(RateDifferenceReport))
    await waitFor(() => expect(document.querySelector('tfoot')).toBeTruthy())
    if (tab) fireEvent.click(screen.getByText(tab))
    return { head: () => [...document.querySelectorAll('thead th')].map((h) => h.textContent), foot: () => document.querySelector('tfoot')!.textContent!, body: () => document.querySelector('tbody')!.textContent! }
  }
  it('Rate Difference, summary line', async () => {
    await openReport()
    const line = [...document.querySelectorAll('p')].find((p) => /across 7 deals/.test(p.textContent!))!.textContent!
    expect(line).toContain('To pay ₹60,000.00')
    expect(line).toContain('To receive ₹42,000.00')
    expect(line).toContain('paid ₹1,00,000.00')
    expect(line).toContain('received ₹70,000.00')
    expect(line).not.toMatch(NETTED)
    expect(line).not.toMatch(/balance/i)
  })
  it.each([['By supplier'], ['By grade']])('Rate Difference, %s: two columns, two totals', async (tab) => {
    const v = await openReport(tab)
    expect(v.head()).toEqual(expect.arrayContaining(['To pay (₹)', 'To receive (₹)']))
    expect(v.head().join()).not.toMatch(/Net Balance|Total Payable|Total Diff Amount/)
    expect(v.foot()).toContain('₹60,000.00₹42,000.00')
    expect(v.body()).toContain('₹40,000.00')
    expect(v.body()).toContain('₹30,000.00')
    expect(v.body()).toContain('₹20,000.00₹12,000.00')
    expect(v.foot() + v.body()).not.toMatch(NETTED)
  })
  it('Rate Difference, supplier × grade: both amounts in each cell and total', async () => {
    const v = await openReport('Supplier × grade')
    expect(v.head().join()).not.toMatch(/Payable/)
    expect(v.body()).toContain('To pay ₹40,000.00To receive ₹30,000.00')
    expect(v.body()).toContain('To pay ₹20,000.00To receive ₹12,000.00')
    expect(v.foot()).toContain('To pay ₹60,000.00To receive ₹42,000.00')
    expect(v.foot() + v.body()).not.toMatch(NETTED)
  })
  it('Rate Difference, all deals: both totals at the foot', async () => {
    const v = await openReport('All deals')
    expect(v.foot()).toContain('Paid ₹1,00,000.00Received ₹70,000.00')
    expect(v.foot()).toContain('To pay ₹60,000.00To receive ₹42,000.00')
    expect(v.foot()).not.toMatch(NETTED)
  })
  it('Rate Difference, copied text: each load says which way the money goes, and the totals are separate', async () => {
    const copied: string[] = []
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => { copied.push(s) } } })
    await openReport()
    fireEvent.click(screen.getAllByRole('button', { name: 'Copy for WhatsApp' })[0])
    const [t] = copied
    expect(t).toContain('Paid: ₹80,000.00 | To pay: ₹40,000.00 [PARTIAL]')
    expect(t).toContain('Received: ₹50,000.00 | To receive: ₹30,000.00 [PARTIAL]')
    expect(t).toMatch(/\*To pay \(BRS pays you\):\* ₹40,000.00\n/)
    expect(t).toMatch(/\*To receive \(you pay BRS\):\* ₹30,000.00\n/)
    expect(t).toContain('*Paid:* ₹80,000.00')
    expect(t).toContain('*Received:* ₹50,000.00')
    expect(t).toContain('1 not rated, left out')
    expect(t).not.toMatch(/Net Outstanding|Total Payable|₹10,000/)
    const b = statementLines(groupDealsByParty(await fetchRateDifferenceDetails())[1], 'a', 'b').join('\n')
    expect(b).toContain('₹20,000.00')
    expect(b).toMatch(/\*To receive \(you pay BRS\):\* ₹12,000.00\n/)
  })
  it('Rate Difference, All deals: no "Record payment" on a bill that is not rated', async () => {
    await openReport('All deals')
    const rows = [...document.querySelectorAll('tbody tr')]
    const withButton = rows.filter((r) => r.querySelector('button'))
    expect(rows).toHaveLength(7)
    expect(withButton).toHaveLength(4)
    expect(withButton.map((r) => r.textContent).join()).not.toMatch(/Not available/)
  })
  it('Rate Difference, By supplier: no "Record payment" on a bill that is not rated', async () => {
    await openReport('By supplier')
    for (const s of ['Supplier A', 'Supplier B']) fireEvent.click(screen.getAllByText(s).find((e) => e.closest('tbody'))!)
    expect(loads.filter((l) => buttons(l.lorry).includes('Record payment')).map((l) => l.lorry).sort()).toEqual(['PAY-NEW', 'PAY-PART', 'REC-NEW', 'REC-PART'])
    expect(rowOf('UNRATED').textContent).toContain('Not available')
  })
})
