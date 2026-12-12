import { daysInclusive } from './dateUtils'
import type {
  PartyRateContract,
  PartyRateEditPolicy,
  PartyRateErrors,
  PartyRateInput,
  PartyRateUsage,
  RateStatus,
} from '../types/partyRates'

/** Dates are 'YYYY-MM-DD' strings, so they compare correctly as plain strings. No Date objects here. */

/** Active / Upcoming / Expired / Inactive on a given IST day (pass getISTTodayDateString()). */
export function deriveStatus(
  c: Pick<PartyRateContract, 'start_date' | 'end_date' | 'is_active'>,
  today: string
): RateStatus {
  if (!c.is_active) return 'Inactive'
  if (c.end_date < today) return 'Expired'
  if (c.start_date > today) return 'Upcoming'
  return 'Active'
}

/** Two date ranges overlap if each starts on or before the other ends (both ends included). */
export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && aEnd >= bStart
}

/** An active slab of the same firm that clashes with the dates, ignoring the slab being edited. */
export function findOverlap(
  existing: readonly PartyRateContract[],
  candidate: Pick<PartyRateInput, 'party_id' | 'start_date' | 'end_date'>,
  excludeId?: string
): PartyRateContract | undefined {
  if (!candidate.party_id || !candidate.start_date || !candidate.end_date) return undefined
  return existing.find(
    (c) =>
      c.is_active &&
      c.id !== excludeId &&
      c.party_id === candidate.party_id &&
      rangesOverlap(c.start_date, c.end_date, candidate.start_date, candidate.end_date)
  )
}

/** Actual minus Over Billing, to 2 decimals (same sign as bill_settlements.rate_diff). */
export function calcRateDiff(actual: number, overBilling: number): number {
  return Math.round((actual - overBilling) * 100) / 100
}

export { daysInclusive }

export const isPositiveRate = (n: number): boolean => Number.isFinite(n) && n > 0

/** Field errors for the form. Empty object means valid. */
export function validateRateForm(v: {
  party_id: string
  start_date: string
  end_date: string
  actual_rate: number | null
  over_billing_rate: number | null
}): PartyRateErrors {
  const e: PartyRateErrors = {}
  if (!v.party_id) e.party_id = 'Choose a firm.'
  if (!v.start_date) e.start_date = 'Enter a start date.'
  if (!v.end_date) e.end_date = 'Enter an end date.'
  else if (v.start_date && v.end_date < v.start_date) e.end_date = 'End date cannot be before the start date.'
  if (v.actual_rate === null || !isPositiveRate(v.actual_rate)) e.actual_rate = 'Enter a rate above 0.'
  if (v.over_billing_rate === null || !isPositiveRate(v.over_billing_rate)) {
    e.over_billing_rate = 'Enter a rate above 0.'
  }
  return e
}

/** What may be edited, given the slab's state today and the bills that use it. */
export function getEditPolicy(
  c: Pick<PartyRateContract, 'start_date' | 'end_date' | 'is_active'>,
  today: string,
  usage: PartyRateUsage | null
): PartyRateEditPolicy {
  const status = deriveStatus(c, today)
  if (status === 'Expired' || status === 'Inactive') {
    return { readOnly: true, lockFirmAndStart: true, minEndDate: null }
  }
  if (status === 'Upcoming') {
    return { readOnly: false, lockFirmAndStart: false, minEndDate: null }
  }
  // Active: the start has passed. The end cannot go before today or the latest bill.
  const lastBill = usage?.latest_bill_date ?? ''
  const minEnd = lastBill > today ? lastBill : today
  return { readOnly: false, lockFirmAndStart: (usage?.linked_count ?? 0) > 0, minEndDate: minEnd }
}

/** Turns a database error into a sentence for the person using the screen. */
export function friendlyRateError(err: { code?: string; message?: string } | null | undefined): string {
  const msg = err?.message ?? ''
  if (err?.code === '23P01' || msg.includes('party_rate_contracts_no_overlap')) {
    return 'This firm already has an active rate for some of these dates. Adjust the dates or expire the existing slab first.'
  }
  const tagged = /RATE_[A-Z_]+:\s*(.+)$/s.exec(msg)
  if (tagged) return tagged[1].trim()
  if (err?.code === '42501' || /row-level security|permission denied/i.test(msg)) {
    return 'You are not allowed to change rate slabs.'
  }
  if (msg.includes('party_rate_contracts_dates_check')) return 'End date cannot be before the start date.'
  if (/_actual_check|_over_check/.test(msg)) return 'Both rates must be above 0.'
  return 'Could not save the rate slab. Check the values and try again.'
}
