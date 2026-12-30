// @vitest-environment jsdom
/** Release 0: what is saved and refused. The Supabase client is a recorder, so nothing here reaches a network or a database. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Call = { target: string; op: string; payload?: Record<string, unknown> }
const db = vi.hoisted(() => ({ refuse: null as null | string, calls: [] as { target: string; op: string; payload?: Record<string, unknown> }[], saved: {} as Record<string, unknown>, view: [] as Record<string, unknown>[] }))

vi.mock('../services/supabaseClient', () => {
  const chain = (call: Call, rows: () => unknown[]) => {
    db.calls.push(call)
    const c: Record<string, unknown> = {}
    for (const m of ['eq', 'order', 'range', 'limit', 'or', 'select', 'in']) c[m] = () => c
    c.insert = (payload: Record<string, unknown>) => { call.op = 'insert'; call.payload = payload; return c }
    c.update = (payload: Record<string, unknown>) => { call.op = 'update'; call.payload = payload; return c }
    let single = false
    c.single = () => { single = true; return c }
    c.maybeSingle = c.single
    c.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) =>
      Promise.resolve(db.refuse && ['settle_bill', 'record_bill_payment'].includes(call.target) ? { data: null, error: { message: db.refuse } } : { data: single ? rows()[0] : rows(), error: null }).then(ok, no)
    return c
  }
  const client = {
    from: (t: string) => chain({ target: t, op: 'select' }, () => [db.saved]),
    rpc: (fn: string, payload?: Record<string, unknown>) => chain({ target: fn, op: 'rpc', payload }, () => (fn.startsWith('get_bill_settlements') ? [db.saved] : db.view)),
  }
  return { default: client, supabase: client }
})

import { useAuthStore } from '../store/authStore'
import { useBill } from '../hooks/useBill'
import { createBillSettlement, fetchBillSettlements, settleBillPayment, updateBillSettlement } from '../services/billingService'
import { updateInventoryTransaction } from '../services/inventoryService'
import { fetchRateDifferenceDetails } from '../services/reportService'
import { recordPayment } from '../services/paymentService'

const REFUSED = 'Enter the invoice rate before marking this bill paid or part paid.'
const PAYMENT_FIELDS = /payment_status|amount_paid|bank_utr|payment_mode|payment_reference|settled_at/
const P = '11111111-1111-4111-8111-111111111111'
const G = '22222222-2222-4222-8222-222222222222'
const G2 = '33333333-3333-4333-8333-333333333333'
const row = (o: Record<string, unknown> = {}) => ({
  id: 'b1-0000-0000', dispatch_id: null, party_id: P, quality_grade_id: G, lorry_no: 'MH12AB1234', bill_date: '2026-12-01',
  quantity_mt: 10, quantity_kg: 10000, actual_rate: 40, bill_rate: null, rate_diff: null, rtgs_amount: null, billing_type: null,
  payment_status: 'pending', payment_mode: null, bank_utr: null, notes: null, settled_at: null, settled_by: null, created_at: null, ...o,
})
const as = (role: string) => useAuthStore.setState({ user: { role } as never })
const writes = () => db.calls.filter((c) => c.op === 'insert' || c.op === 'update')
const newBill = { party_id: P, quality_grade_id: G, bill_date: '2026-12-01', quantity_mt: 10, lorry_no: 'MH12AB1234' }

beforeEach(() => {
  db.calls.length = 0
  db.saved = row()
  db.view = []
  db.refuse = null
  as('admin')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('a missing invoice rate is empty, never 0', () => {
  it.each([null, 0])('a stored %s loads as missing, with no difference and no amount', async (bill_rate) => {
    db.saved = row({ bill_rate })
    const [b] = await fetchBillSettlements()
    expect(b).toMatchObject({ bill_rate: null, rate_difference: null, rtgs_amount: 0, billing_type: 'unrated' })
  })
  it.each([undefined, null, '', 0])('a new bill with rate %s sends no invoice rate', async (bill_rate) => {
    await createBillSettlement({ ...newBill, bill_rate: bill_rate as never, payment_status: 'pending' } as never)
    expect(writes()[0].payload).not.toHaveProperty('bill_rate')
  })
  it.each([null, '', 0])('editing with rate %s leaves the saved one alone', async (bill_rate) => {
    await updateBillSettlement('b1', { bill_rate: bill_rate as never, remarks: 'x' })
    expect(writes()[0].payload).toEqual({ notes: 'x' })
  })
  it('the rate difference report has no amount for it', async () => {
    db.view = [{ bill_id: 'b1', qty: 10, bill_rate: null, sauda_rate: 40, paid_amount: 0 }]
    expect((await fetchRateDifferenceDetails())[0]).toMatchObject({ bill_rate: null, difference: null, total_amount: null, balance_amount: null, is_high_diff: false })
  })
})

describe('a bill with no invoice rate cannot be paid, and nothing is written', () => {
  it('settle', async () => {
    db.refuse = REFUSED
    await expect(settleBillPayment('b1', 'U')).rejects.toThrow(/invoice rate/i)
    expect(writes()).toHaveLength(0)
  })
  it.each(['admin', 'accountant'])('%s: edit to paid or part paid', async (role) => {
    as(role)
    for (const payment_status of ['paid', 'partial']) {
      expect((await updateBillSettlement('b1', { payment_status, bill_rate: null } as never)).payment_status).toBe('pending')
    }
    expect(writes()).toHaveLength(0)
  })
  it.each(['admin', 'accountant'])('%s: new bill saved as paid or part paid', async (role) => {
    as(role)
    for (const payment_status of ['paid', 'partial']) {
      expect((await createBillSettlement({ ...newBill, actual_rate: 40, payment_status } as never)).payment_status).toBe('pending')
    }
    expect(writes()).toHaveLength(2)
    for (const w of writes()) expect(Object.keys(w.payload!).join()).not.toMatch(PAYMENT_FIELDS)
  })
  it('entering the rate and a status in one edit saves the rate only', async () => {
    await updateBillSettlement('b1', { bill_rate: 38, payment_status: 'paid' } as never)
    expect(writes()[0].payload).toEqual({ bill_rate: 38 })
  })
  it('an old paid bill without one can still have its note edited, and keeps its payment', async () => {
    db.saved = row({ payment_status: 'paid', amount_paid: 123 })
    const saved = await updateBillSettlement('b1', { payment_status: 'paid', remarks: 'note' } as never)
    expect(writes()[0].payload).toEqual({ notes: 'note' })
    expect(saved).toMatchObject({ payment_status: 'paid', amount_paid: 123 })
  })
})

describe('bill edit saves the grade and the lorry', () => {
  it('sends both to the database', async () => {
    db.saved = row({ bill_rate: 38 })
    const { result } = renderHook(() => useBill())
    await waitFor(() => expect(result.current.entries).toHaveLength(1))
    db.calls.length = 0
    await act(async () => { await result.current.updateBillEntry('b1', { quality_id: G2, lorry_number: 'mh14zz9999', remarks: 'x' }) })
    expect(writes()[0].payload).toMatchObject({ quality_grade_id: G2, lorry_no: 'MH14ZZ9999' })
  })
})

describe('inward edit uses the status words the database accepts', () => {
  it.each([['completed', 'Completed'], ['draft', 'Draft'], ['Completed', 'Completed']])('%s is saved as %s', async (status, stored) => {
    db.saved = { id: 't1', status: stored }
    await updateInventoryTransaction('t1', { status } as never)
    expect(writes()[0].payload).toEqual({ status: stored })
  })
})

describe('payments on the rate difference report', () => {
  /** Sends the amount only. Status and total are worked out by the database: see section F of supabase/tests/bill_payments.sql. */
  const pay = async (amount: number) => {
    await recordPayment('b1', { amount, paidOn: '2026-12-01', mode: 'Cash', utr: '', requestId: P })
    expect(writes()).toHaveLength(0)
    return db.calls.filter((c) => c.target === 'record_bill_payment').map((c) => c.payload!.p_amount)
  }
  const load = async (sauda_rate: number, paid_amount: number, payment_status: string) => {
    db.view = [{ bill_id: 'b1', qty: 4, bill_rate: 42, sauda_rate, paid_amount, payment_status }]
    return (await fetchRateDifferenceDetails())[0]
  }
  it('over-billed 8,000: a payment of 5,000 is part paid', async () => {
    expect(await pay(5000)).toEqual([5000])
    expect(await load(40, 5000, 'partial')).toMatchObject({ payment_status: 'partial', paid_amount: 5000, balance_amount: -3000 })
  })
  it('over-billed 8,000: 5,000 then 3,000 is paid', async () => {
    await pay(5000)
    expect(await pay(3000)).toEqual([5000, 3000])
    const r = await load(40, 8000, 'paid')
    expect(r).toMatchObject({ payment_status: 'paid', paid_amount: 8000 })
    expect(Math.abs(r.balance_amount!)).toBe(0)
  })
  it('under-billed is as before', async () => {
    expect(await pay(5000)).toEqual([5000])
    expect(await load(44, 5000, 'partial')).toMatchObject({ payment_status: 'partial', balance_amount: 3000 })
  })
  it('the balance of an over-billed load goes down as it is paid', async () => {
    db.view = [{ bill_id: 'b1', qty: 4, bill_rate: 42, sauda_rate: 40, paid_amount: 5000 }]
    expect((await fetchRateDifferenceDetails())[0]).toMatchObject({ total_amount: -8000, balance_amount: -3000 })
  })
})
