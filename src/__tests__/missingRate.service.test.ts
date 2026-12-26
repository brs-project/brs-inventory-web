/**
 * A bill with no agreed rate: what the services load, save and refuse. The Supabase client is replaced by a recorder,
 * so nothing here reaches a network or a database.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Call = { target: string; op: string; payload?: Record<string, unknown>; args?: unknown }
const db = vi.hoisted(() => ({
  calls: [] as { target: string; op: string; payload?: Record<string, unknown>; args?: unknown }[],
  saved: {} as Record<string, unknown>,
  readError: null as null | { message: string; code?: string },
  view: [] as Record<string, unknown>[],
}))

vi.mock('../services/supabaseClient', () => {
  const chain = (call: Call, reply: () => unknown) => {
    db.calls.push(call)
    const c: Record<string, unknown> = {}
    for (const m of ['eq', 'order', 'limit', 'or']) c[m] = () => c
    c.select = () => c
    c.insert = (payload: Record<string, unknown>) => { call.op = 'insert'; call.payload = payload; return c }
    c.update = (payload: Record<string, unknown>) => { call.op = 'update'; call.payload = payload; return c }
    let single = false
    c.single = () => { single = true; return c }
    c.maybeSingle = c.single
    c.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => {
      const r = reply() as { data: unknown; error: unknown }
      const data = single && Array.isArray(r.data) ? r.data[0] : r.data
      return Promise.resolve({ ...r, data }).then(ok, no)
    }
    return c
  }
  const client = {
    from: (t: string) => {
      const call: Call = { target: t, op: 'select' }
      return chain(call, () => (call.op === 'select' ? { data: db.readError ? null : [db.saved], error: db.readError } : { data: [{ id: 'b1' }], error: null }))
    },
    rpc: (fn: string, args?: unknown) =>
      chain({ target: fn, op: 'rpc', args }, () => {
        if (fn === 'get_bill_settlements_admin') return { data: db.readError ? null : [db.saved], error: db.readError }
        if (fn === 'get_bill_settlements_billing') return { data: [db.saved], error: null }
        return { data: db.view, error: null }
      }),
  }
  return { default: client, supabase: client }
})

import { useAuthStore } from '../store/authStore'
import { createBillSettlement, fetchBillSettlements, settleBillPayment, updateBillSettlement } from '../services/billingService'
import { fetchItemWiseSaudaSummary, fetchRateDifferenceDetails, recordBillPayment } from '../services/reportService'

const P = '11111111-1111-4111-8111-111111111111'
const G = '22222222-2222-4222-8222-222222222222'
const row = (o: Record<string, unknown> = {}) => ({
  id: 'b1-0000-0000', dispatch_id: null, party_id: P, quality_grade_id: G, lorry_no: 'MH12AB1234', bill_date: '2026-12-01',
  quantity_mt: 10, quantity_kg: 10000, actual_rate: null, bill_rate: 38, rate_diff: null, rtgs_amount: null, billing_type: null,
  payment_status: 'pending', payment_mode: null, bank_utr: null, notes: null, settled_at: null, settled_by: null, created_at: null,
  ...o,
})
const as = (role: string) => useAuthStore.setState({ user: { role } as never })
const writes = () => db.calls.filter((c) => c.op === 'insert' || c.op === 'update')
const newBill = { party_id: P, quality_grade_id: G, bill_date: '2026-12-01', quantity_mt: 10, bill_rate: 38, lorry_no: 'MH12AB1234' }

beforeEach(() => {
  db.calls.length = 0
  db.saved = row()
  db.readError = null
  db.view = []
  as('admin')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('loading bills', () => {
  it('Admin: a missing agreed rate stays null and the bill is "unrated", not an exact match', async () => {
    const [b] = await fetchBillSettlements()
    expect(b.actual_rate).toBeNull()
    expect(b.rate_difference).toBeNull()
    expect(b.billing_type).toBe('unrated')
  })
  it('Admin: difference figures the database sends are ignored when there is no agreed rate', async () => {
    db.saved = row({ rate_diff: -38, rtgs_amount: -380000 })
    const [b] = await fetchBillSettlements()
    expect(b.rate_difference).toBeNull()
    expect(b.rtgs_amount).toBe(0)
  })
  it('Admin: a real stored 0 stays 0 and still counts as a rate', async () => {
    db.saved = row({ actual_rate: 0, rate_diff: -38, rtgs_amount: -380000 })
    const [b] = await fetchBillSettlements()
    expect(b).toMatchObject({ actual_rate: 0, rate_difference: -38, rtgs_amount: -380000, billing_type: 'over' })
  })
  it('a rated bill is unchanged', async () => {
    db.saved = row({ actual_rate: 40, rate_diff: 2, rtgs_amount: 20000 })
    const [b] = await fetchBillSettlements()
    expect(b).toMatchObject({ actual_rate: 40, rate_difference: 2, rtgs_amount: 20000, billing_type: 'under' })
  })
  it('other roles are never told that a bill has no agreed rate', async () => {
    as('accountant')
    const [b] = await fetchBillSettlements()
    expect(b.billing_type).not.toBe('unrated')
    expect(b.actual_rate).toBeNull()
  })
})

describe('Admin edit of an unrated bill', () => {
  it.each([undefined, null, '', NaN])('sends no actual_rate when the rate is %s', async (rate) => {
    await updateBillSettlement('b1', { bill_rate: 39, actual_rate: rate as never, payment_status: 'pending' })
    expect(writes()).toHaveLength(1)
    expect(writes()[0].payload).toEqual({ bill_rate: 39, payment_status: 'pending' })
  })
  it('sends the rate that was entered, including 0', async () => {
    await updateBillSettlement('b1', { actual_rate: 41 })
    await updateBillSettlement('b1', { actual_rate: 0 })
    expect(writes().map((w) => w.payload)).toEqual([{ actual_rate: 41 }, { actual_rate: 0 }])
  })
})

describe('paying a bill with no agreed rate is refused, and nothing is written', () => {
  it('settle', async () => {
    await expect(settleBillPayment('b1', 'UTR1')).rejects.toThrow(/agreed rate/i)
    expect(writes()).toHaveLength(0)
  })
  it.each(['paid', 'partial'])('edit to %s', async (payment_status) => {
    await expect(updateBillSettlement('b1', { payment_status })).rejects.toThrow(/agreed rate/i)
    expect(writes()).toHaveLength(0)
  })
  it.each(['paid', 'partial'])('new bill saved as %s', async (payment_status) => {
    await expect(createBillSettlement({ ...newBill, payment_status })).rejects.toThrow(/agreed rate/i)
    expect(writes()).toHaveLength(0)
  })
  it('report payment', async () => {
    await expect(recordBillPayment('b1', { amountPaidNow: 5, paymentMode: 'Cash', currentPaid: 0, totalAmount: null })).rejects.toThrow(/agreed rate/i)
    expect(writes()).toHaveLength(0)
  })
  it('a failed read is an error, never "no rate" and never 0', async () => {
    db.readError = { message: 'permission denied' }
    await expect(updateBillSettlement('b1', { payment_status: 'paid' })).rejects.toMatchObject({ message: 'permission denied' })
    expect(writes()).toHaveLength(0)
  })
})

describe('still allowed', () => {
  it('a new pending Admin bill without a rate is saved without actual_rate', async () => {
    await createBillSettlement({ ...newBill, payment_status: 'pending' })
    expect(writes()[0].payload).not.toHaveProperty('actual_rate')
  })
  it('editing an unrated bill that is already paid keeps its recorded payment as it is', async () => {
    db.saved = row({ payment_status: 'paid', amount_paid: 123 })
    await updateBillSettlement('b1', { payment_status: 'paid', remarks: 'note' })
    expect(writes()[0].payload).toEqual({ payment_status: 'paid', notes: 'note' })
  })
  it('entering the rate and paying in one edit records the full amount', async () => {
    await updateBillSettlement('b1', { actual_rate: 40, payment_status: 'paid' })
    expect(writes()[0].payload).toMatchObject({ actual_rate: 40, payment_status: 'paid', amount_paid: 20000 })
  })
  it('a rated bill settles for the same amount as before', async () => {
    db.saved = row({ actual_rate: 40 })
    await settleBillPayment('b1', 'UTR1')
    expect(writes()[0].payload).toMatchObject({ payment_status: 'paid', bank_utr: 'UTR1', amount_paid: 20000 })
  })
  it('a real stored 0 still settles as before', async () => {
    db.saved = row({ actual_rate: 0 })
    await settleBillPayment('b1', 'UTR1')
    expect(writes()[0].payload).toMatchObject({ amount_paid: 380000 })
  })
  it('other roles still settle through the database function', async () => {
    as('accountant')
    await settleBillPayment('b1', 'UTR1')
    expect(db.calls[0]).toMatchObject({ target: 'settle_bill', args: { p_id: 'b1', p_utr: 'UTR1' } })
  })
})

describe('reportService', () => {
  const view = { bill_id: 'b1', bill_date: '2026-12-01', party_id: P, party_name: 'A', item_name: 'HMS', qty: 10, bill_rate: 38, paid_amount: 0 }
  it('no agreed rate: rate, difference, amount and balance are null and it is not a high difference', async () => {
    db.view = [{ ...view, sauda_rate: null, difference: -38, is_high_diff: true }]
    expect((await fetchRateDifferenceDetails())[0]).toMatchObject({ sauda_rate: null, difference: null, total_amount: null, balance_amount: null, is_high_diff: false })
  })
  it('a real 0 is still worked out as 0', async () => {
    db.view = [{ ...view, sauda_rate: 0, difference: -38 }]
    expect((await fetchRateDifferenceDetails())[0]).toMatchObject({ sauda_rate: 0, difference: -38, total_amount: -380000, balance_amount: -380000 })
  })
  it('grade summary: averages, minimum and maximum with no rate stay null', async () => {
    db.view = [{ scrap_grade_name: 'HMS', total_deals: 1, total_quantity_mt: 10, weighted_avg_sauda_rate: null, min_sauda_rate: null, max_sauda_rate: null, weighted_avg_diff: null }]
    expect((await fetchItemWiseSaudaSummary())[0]).toMatchObject({ weighted_avg_sauda_rate: null, min_sauda_rate: null, max_sauda_rate: null, weighted_avg_diff: null })
  })
})
