import { databaseError } from '@lib/databaseError'
import type { BillBalance } from '@types'
import { readAllRpc } from '@lib/readAll'
import { supabase } from './supabaseClient'

export const PAYMENT_MODES = [
  { value: 'RTGS', label: 'RTGS' },
  { value: 'Bank Transfer', label: 'Bank Transfer (NEFT/IMPS)' },
  { value: 'Cheque', label: 'Cheque' },
  { value: 'Cash', label: 'Cash' },
] as const

export interface BillPayment {
  id: string
  kind: 'PAYMENT' | 'REVERSAL'
  amount: number
  paid_on: string
  payment_mode: string | null
  utr: string | null
  reason: string | null
  reverses_id: string | null
  recorded_by_name: string | null
  recorded_at: string
  reversed: boolean
}

/** What a bill owes and what was paid. The amount is the rate difference, without its sign. */
export interface BillPayments {
  /** Null while a rate is missing. */
  owed: number | null
  paid: number
  left: number | null
  /** Paid before payment records existed, so there are no details. */
  earlier: number
  /** RECEIVE: the supplier was over-billed and owes the money. */
  direction: 'PAY' | 'RECEIVE'
  status: string
  /** Why it cannot be paid, or null when it can. */
  blocked: string | null
  entries: BillPayment[]
}

const rpc = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
  // New database functions, not yet in the generated types.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc(fn, args)
  if (error) throw databaseError(error)
  return data
}

export async function fetchBillPayments(billId: string): Promise<BillPayments> {
  return (await rpc('get_bill_payments', { p_bill_id: billId })) as BillPayments
}

/**
 * What every bill owes and what is left, by bill ID, for roles that may not see the agreed rate.
 * Empty when it cannot be read: the lists then show a dash instead of failing.
 */
export async function fetchBillBalances(): Promise<Map<string, BillBalance>> {
  try {
    const { data: rows, error } = await readAllRpc<{ bill_id: string; owed: number | null; amount_left: number | null; direction: BillBalance['direction'] }>(supabase, 'get_bill_balances', 'bill_id')
    if (error) throw databaseError(error)
    const num = (v: number | null) => (v === null ? null : Number(v))
    return new Map(rows.map((r) => [r.bill_id, { owed: num(r.owed), left: num(r.amount_left), direction: r.direction }]))
  } catch (err) {
    console.error('Error fetching what is left on each bill:', err)
    return new Map()
  }
}

/** `requestId` belongs to one open form: the database accepts it once, so sending it again cannot pay twice. */
export async function recordPayment(billId: string, p: { amount: number; paidOn: string; mode: string; utr: string; requestId: string }): Promise<void> {
  await rpc('record_bill_payment', {
    p_bill_id: billId, p_amount: p.amount, p_paid_on: p.paidOn, p_mode: p.mode, p_utr: p.utr.trim() || null, p_request_id: p.requestId,
  })
}

/** Admin only. The whole payment is reversed, and both entries stay visible. */
export async function reversePayment(paymentId: string, reason: string, requestId: string): Promise<void> {
  await rpc('reverse_bill_payment', { p_payment_id: paymentId, p_reason: reason.trim(), p_request_id: requestId })
}
