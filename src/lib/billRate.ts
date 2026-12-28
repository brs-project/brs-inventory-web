import { canEditBilling } from './permissions'

/**
 * Bill rate on an Inward entry. Admin and Manager (the billing tier) may enter it; Operator and Viewer never see it.
 * It is stored per kg in bill_settlements.bill_rate. The screen shows it in the unit set in Settings (₹/kg or ₹/MT).
 */
export const canEnterBillRate = (role?: string | null) => canEditBilling(role)

export const BILL_RATE_HELP = 'Rate on the bill. Leave empty if not known yet.'

export const billRateLabel = (unit: string) => `Bill rate (${unit})`

/** What the person typed, in the screen unit, to ₹ per kg for storage. Empty or invalid gives null. */
export function billRateToPerKg(input: number | '' | null | undefined, unit: string): number | null {
  if (input === '' || input == null) return null
  const n = Number(input)
  if (!Number.isFinite(n) || n < 0) return null
  const perKg = unit === '₹/MT' ? n / 1000 : n
  return Math.round(perKg * 1_000_000) / 1_000_000
}

/** The value that goes in the save request. Roles that may not enter a bill rate always give null, so nothing is sent. */
export function inwardBillRatePayload(
  role: string | null | undefined,
  input: number | '' | null | undefined,
  unit: string,
): number | null {
  return canEnterBillRate(role) ? billRateToPerKg(input, unit) : null
}

/** Message when the bill row could not be created after the weighment was saved. */
export const BILL_ROW_FAILED_MESSAGE =
  'The entry was saved, but its bill was not created, so the bill rate was not stored. In Billing, use Create bill next to this entry.'
