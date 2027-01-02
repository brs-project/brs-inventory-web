import type { BillBalance, BillEntry } from '@types'

/**
 * A bill may have no agreed rate yet. That is NULL in the database and must never be shown or calculated as 0.
 * A stored 0 is shown as 0, so an Admin can see and correct it, but nothing can be worked out or paid from it.
 */
export const NOT_RATED = 'Not available'

/** The rate as a number, or null when there is none. 0 is a rate; empty, null and NaN are not. */
export function toRateOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** The invoice rate, or null when there is none. An invoice rate of 0 is never real: it is how a missing one used to be stored. */
export function toInvoiceRateOrNull(value: unknown): number | null {
  const n = toRateOrNull(value)
  return n !== null && n > 0 ? n : null
}

/**
 * True when the difference cannot be worked out because a rate is missing. Admin session only: for other roles the
 * agreed rate is hidden, not missing, and billing_type is never 'unrated'.
 */
export const isUnrated = (bill: Pick<BillEntry, 'billing_type'>): boolean => bill.billing_type === 'unrated'

/** What to pay (+) or recover (-), or null when there is no agreed rate to work it out from. */
export const amountDue = (bill: Pick<BillEntry, 'billing_type' | 'rtgs_amount'>): number | null =>
  isUnrated(bill) ? null : bill.rtgs_amount

/** The same amount after what was already paid (or received), with its sign. */
export const amountLeft = (bill: Pick<BillEntry, 'rtgs_amount' | 'amount_paid'>): number =>
  Math.sign(bill.rtgs_amount) * Math.max(0, Math.round((Math.abs(bill.rtgs_amount) - (bill.amount_paid ?? 0)) * 100) / 100)

/** A balance that is known. Without a sign: `direction` says who pays. */
export interface Balance { owed: number; left: number; direction: 'PAY' | 'RECEIVE' }

export const toBalance = (signedAmount: number, paid: number | null | undefined): Balance => ({
  owed: Math.abs(signedAmount),
  left: Math.abs(amountLeft({ rtgs_amount: signedAmount, amount_paid: paid ?? 0 })),
  direction: signedAmount < 0 ? 'RECEIVE' : 'PAY',
})

export const knownBalance = (b: BillBalance | undefined): Balance | null =>
  b && b.owed !== null && b.left !== null ? { owed: b.owed, left: b.left, direction: b.direction ?? 'PAY' } : null

/** What a bill owes and what is left, or null when this session cannot know it: a rate is missing, or it did not load. */
export const billBalance = (bill: Pick<BillEntry, 'balance' | 'rate_difference' | 'rtgs_amount' | 'amount_paid'>): Balance | null =>
  bill.balance ? knownBalance(bill.balance) : bill.rate_difference === null ? null : toBalance(bill.rtgs_amount, bill.amount_paid)

export const signedLeft = (b: Balance): number => (b.direction === 'RECEIVE' ? 0 - b.left : b.left)

/** What is left on these bills, each way. Never netted. Bills with no known amount are in neither figure; `known` counts the others. */
export const sumLeft = (bills: Parameters<typeof billBalance>[0][]) => sumBalances(bills.map(billBalance))

export function sumBalances(balances: (Balance | null)[]): { toPay: number; toReceive: number; known: number } {
  const total = { toPay: 0, toReceive: 0, known: 0 }
  for (const b of balances) {
    if (!b) continue
    total.known += 1
    const key = b.direction === 'PAY' ? 'toPay' : 'toReceive'
    total[key] = Math.round((total[key] + b.left) * 100) / 100
  }
  return total
}

export const hasBeenPaid = (b: Balance): boolean => b.left !== b.owed

/** Shown beside a total that leaves unrated rows out. Empty when nothing was left out. */
export const excludedNote = (count: number): string => (count > 0 ? `${count} not rated, left out` : '')

/** The database refuses to change the rates of such a bill, or to delete it, for every role. Also when it was settled at 0. */
export const isLockedByPayment = (bill: { payment_status?: string | null; amount_paid?: number | null }): boolean =>
  bill.payment_status === 'paid' || bill.payment_status === 'partial' || Number(bill.amount_paid ?? 0) > 0

export const PAYMENT_LOCK_NOTE =
  'This bill has a payment, so its rates cannot be changed and it cannot be deleted. An Admin can reverse the payment first.'

export const SETTLE_NEEDS_RATE = 'Enter the agreed rate before marking this bill paid or part paid.'

export const SETTLE_NEEDS_INVOICE_RATE = 'Enter the invoice rate before marking this bill paid or part paid.'

/** Why this bill cannot be paid yet, or null when it can. Every role can see the invoice rate, so every role is told about it. */
export const payBlock = (bill: Pick<BillEntry, 'billing_type' | 'bill_rate'>): string | null =>
  toInvoiceRateOrNull(bill.bill_rate) === null ? SETTLE_NEEDS_INVOICE_RATE : isUnrated(bill) ? SETTLE_NEEDS_RATE : null
