import type { BillEntry } from '@types'

/**
 * A bill may have no agreed rate yet. That is NULL in the database and must never be shown or calculated as 0.
 * A stored 0 is a real value and is treated like any other rate.
 */
export const NOT_RATED = 'Not rated'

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

/** Shown beside a total that leaves unrated rows out. Empty when nothing was left out. */
export const excludedNote = (count: number): string => (count > 0 ? `${count} not rated, left out` : '')

export const SETTLE_NEEDS_RATE = 'Enter the agreed rate before marking this bill paid or part paid.'

export const SETTLE_NEEDS_INVOICE_RATE = 'Enter the invoice rate before marking this bill paid or part paid.'

/** Why this bill cannot be paid yet, or null when it can. Every role can see the invoice rate, so every role is told about it. */
export const payBlock = (bill: Pick<BillEntry, 'billing_type' | 'bill_rate'>): string | null =>
  toInvoiceRateOrNull(bill.bill_rate) === null ? SETTLE_NEEDS_INVOICE_RATE : isUnrated(bill) ? SETTLE_NEEDS_RATE : null

const isPayment = (status?: string | null) => status === 'paid' || status === 'partial'

/** Why this bill may not be saved with this payment status, or null when it may. Keeping a status it already has is fine. */
export function settleProblem(rate: number | null, status?: string | null, savedStatus?: string | null): string | null {
  return rate !== null || !isPayment(status) || status === savedStatus ? null : SETTLE_NEEDS_RATE
}

/** The same check for the invoice rate. */
export function invoiceProblem(invoiceRate: number | null, status?: string | null, savedStatus?: string | null): string | null {
  return invoiceRate !== null || !isPayment(status) || status === savedStatus ? null : SETTLE_NEEDS_INVOICE_RATE
}
