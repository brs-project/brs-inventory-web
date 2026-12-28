/**
 * A new bill marked Settled is saved in two steps: insert as pending, then settle. When the second step fails the bill
 * already exists, so the user must be told that and must not be left with a form that would insert it again.
 * The Supabase client is replaced by a recorder: nothing here reaches a network or a database.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Reply = { data: unknown; error: null | { message: string; code?: string } }
const ID = 'abcdef12-1111-4111-8111-111111111111'

const db = vi.hoisted(() => ({
  inserts: [] as Record<string, unknown>[],
  settles: [] as unknown[],
  insertReply: null as unknown,
  settleReply: null as unknown,
  /** One reply per read of the bill; the last one repeats. */
  reads: [] as unknown[],
}))

vi.mock('../services/supabaseClient', () => {
  const chain = (reply: () => unknown) => {
    const c: Record<string, unknown> = {}
    let next = reply
    for (const m of ['eq', 'order', 'select', 'single', 'maybeSingle']) c[m] = () => c
    c.insert = (payload: Record<string, unknown>) => {
      db.inserts.push(payload)
      next = () => db.insertReply
      return c
    }
    c.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(() => next()).then(ok, no)
    return c
  }
  const read = () => (db.reads.length > 1 ? db.reads.shift() : db.reads[0])
  const client = {
    from: () => chain(read),
    rpc: (fn: string, args?: unknown) => {
      if (fn !== 'settle_bill') return chain(read)
      db.settles.push(args)
      return chain(() => db.settleReply)
    },
  }
  return { default: client, supabase: client }
})

import { useAuthStore } from '../store/authStore'
import { createBillSettlement, settleBillPayment } from '../services/billingService'
import { BillSavedError } from '../lib/billSavedError'
import { BillSavedNotice } from '../components/billing/BillSavedNotice'

const P = '11111111-1111-4111-8111-111111111111'
const G = '22222222-2222-4222-8222-222222222222'
const REFUSED = 'This bill cannot be marked paid or part paid yet. Ask an Admin to check it.'
const ok = (data: unknown): Reply => ({ data, error: null })
const fail = (message: string): Reply => ({ data: null, error: { message } })
const row = (payment_status: string) => ({
  id: ID, dispatch_id: null, party_id: P, quality_grade_id: G, lorry_no: 'MH12AB1234', bill_date: '2026-12-01',
  quantity_mt: 10, quantity_kg: 10000, bill_rate: 38, payment_status, payment_mode: null, bank_utr: null, notes: null,
  settled_at: null, settled_by: null, created_at: null,
})
const as = (role: string) => useAuthStore.setState({ user: { role } as never })
const bill = (payment_status: string) => ({
  party_id: P, quality_grade_id: G, bill_date: '2026-12-01', quantity_mt: 10, bill_rate: 38, lorry_no: 'MH12AB1234', payment_status,
})
const caught = async (p: Promise<unknown>) => p.then(() => { throw new Error('expected a failure') }, (e: unknown) => e)

beforeEach(() => {
  db.inserts.length = 0
  db.settles.length = 0
  db.insertReply = ok({ id: ID })
  db.settleReply = ok(ID)
  db.reads = [ok(row('pending'))]
  as('manager')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('new bill marked Settled, and settling is refused', () => {
  it.each(['manager', 'accountant'])('%s: the failure says the bill is saved as Pending, with its id, reference and the reason', async (role) => {
    as(role)
    db.settleReply = fail(REFUSED)
    const e = await caught(createBillSettlement(bill('paid')))
    expect(e).toBeInstanceOf(BillSavedError)
    expect(e).toMatchObject({ billId: ID, reference: 'BILL-ABCDEF12', status: 'pending', reason: REFUSED })
    expect((e as Error).message).toMatch(/saved as Pending/)
    expect((e as Error).message).toContain('BILL-ABCDEF12')
    expect((e as Error).message).toMatch(/do not add it again/i)
  })

  it('the bill is inserted once, and settling it later by its id inserts nothing', async () => {
    db.settleReply = fail(REFUSED)
    const e = (await caught(createBillSettlement(bill('paid')))) as BillSavedError
    db.settleReply = ok(ID)
    db.reads = [ok(row('paid'))]
    const settled = await settleBillPayment(e.billId, 'UTR1')
    expect(settled.payment_status).toBe('paid')
    expect(db.inserts).toHaveLength(1)
    expect(db.inserts[0].payment_status).toBe('pending')
    expect(db.settles).toEqual([{ p_id: ID, p_utr: null }, { p_id: ID, p_utr: 'UTR1' }])
  })

  it('says nothing about an agreed rate to a role that may not know of one', async () => {
    db.settleReply = fail(REFUSED)
    const e = (await caught(createBillSettlement(bill('paid')))) as BillSavedError
    const markup = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(BillSavedNotice, { error: e, onAddAnother: () => {} })))
    expect(e.message + markup).not.toMatch(/\brated?\b|agreed|actual/i)
  })
})

describe('the answer to the second step is lost', () => {
  it('settling worked but its reply failed: the bill is read again and returned as settled', async () => {
    db.settleReply = fail('Failed to fetch')
    db.reads = [ok(row('paid'))]
    expect((await createBillSettlement(bill('paid'))).payment_status).toBe('paid')
    expect(db.inserts).toHaveLength(1)
  })

  it('settled, but the bill cannot be read back: saved, and the status is not claimed to be Pending', async () => {
    db.reads = [fail('Failed to fetch')]
    const e = (await caught(createBillSettlement(bill('paid')))) as BillSavedError
    expect(e).toBeInstanceOf(BillSavedError)
    expect(e.status).toBeNull()
    expect(e.message).not.toMatch(/pending/i)
    expect(e.message).toMatch(/do not add it again/i)
  })

  it.each([['manager', 'partial'], ['manager', 'pending'], ['admin', 'pending']])('%s, new %s bill that cannot be read back: saved, not a plain error', async (role, status) => {
    as(role)
    db.reads = [fail('Failed to fetch')]
    const e = await caught(createBillSettlement({ ...bill(status), actual_rate: 40 }))
    expect(e).toBeInstanceOf(BillSavedError)
    expect(e).toMatchObject({ billId: ID, status: null })
  })

  it('a read that fails once and then works is a normal save', async () => {
    db.reads = [fail('Failed to fetch'), ok(row('partial'))]
    expect((await createBillSettlement(bill('partial'))).payment_status).toBe('partial')
  })
})

describe('nothing was saved, or everything was', () => {
  it.each(['paid', 'partial'])('the insert of a new %s bill is refused: a plain error, so trying again is safe', async (status) => {
    db.insertReply = fail(REFUSED)
    const e = await caught(createBillSettlement(bill(status)))
    expect(e).not.toBeInstanceOf(BillSavedError)
    expect(e).toMatchObject({ message: REFUSED })
    expect(db.settles).toHaveLength(0)
  })

  it('both steps work: the settled bill is returned', async () => {
    db.reads = [ok(row('paid'))]
    expect((await createBillSettlement(bill('paid'))).payment_status).toBe('paid')
    expect(db.inserts).toHaveLength(1)
    expect(db.settles).toHaveLength(1)
  })
})

describe('the notice that replaces the form', () => {
  const show = (e: BillSavedError) =>
    renderToStaticMarkup(createElement(MemoryRouter, null, createElement(BillSavedNotice, { error: e, onAddAnother: () => {} })))

  it('saved as Pending: says so, gives the reference and reason, links to the bill, and has nothing to submit', () => {
    const m = show(new BillSavedError(ID, 'pending', REFUSED))
    expect(m).toContain('role="alert"')
    expect(m).toContain('Bill saved as Pending, not settled')
    expect(m).toContain('BILL-ABCDEF12')
    expect(m).toContain(REFUSED)
    expect(m).toContain(`href="/billing/edit/${ID}"`)
    expect(m).toContain('href="/billing/list"')
    expect(m).not.toMatch(/<form|<input|type="submit"/)
  })

  it('status not known: asks the user to check the bill and does not say Pending', () => {
    const m = show(new BillSavedError(ID, null, 'Failed to fetch'))
    expect(m).toContain('Bill saved, but its status could not be checked')
    expect(m).not.toMatch(/pending/i)
  })
})
