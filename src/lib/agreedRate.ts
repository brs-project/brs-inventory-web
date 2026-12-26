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

/** True only for an Admin session: for other roles the rate is hidden, not missing, and billing_type is never 'unrated'. */
export const isUnrated = (bill: Pick<BillEntry, 'billing_type'>): boolean => bill.billing_type === 'unrated'

/** What to pay (+) or recover (-), or null when there is no agreed rate to work it out from. */
export const amountDue = (bill: Pick<BillEntry, 'billing_type' | 'rtgs_amount'>): number | null =>
  isUnrated(bill) ? null : bill.rtgs_amount

/** Shown beside a total that leaves unrated rows out. Empty when nothing was left out. */
export const excludedNote = (count: number): string => (count > 0 ? `${count} not rated, left out` : '')

export const SETTLE_NEEDS_RATE = 'Enter the agreed rate before marking this bill paid or part paid.'

/** Why this bill may not be saved with this payment status, or null when it may. Keeping a status it already has is fine. */
export function settleProblem(rate: number | null, status?: string | null, savedStatus?: string | null): string | null {
  if (rate !== null || (status !== 'paid' && status !== 'partial')) return null
  return status === savedStatus ? null : SETTLE_NEEDS_RATE
}
