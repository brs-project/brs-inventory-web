import type { BillEntry } from '@types'
import { billBalance, isLockedByPayment, isUnrated } from './agreedRate'
import { canEditBilling } from './permissions'

/** Where a bill stands. The Bills page, the bill details and the Dashboard count all use this. */
export type BillState = 'needs-invoice' | 'needs-agreed' | 'needs-admin' | 'pending' | 'part' | 'settled' | 'nothing'

export const BILL_STATE: Record<BillState, { label: string; tone: 'success' | 'warning' | 'neutral' }> = {
  'needs-invoice': { label: 'Needs invoice rate', tone: 'warning' },
  'needs-agreed': { label: 'Needs agreed rate', tone: 'warning' },
  // For everyone but Admin. It must not say what is missing.
  'needs-admin': { label: 'Needs Admin check', tone: 'warning' },
  pending: { label: 'Pending', tone: 'warning' },
  part: { label: 'Part paid', tone: 'warning' },
  settled: { label: 'Settled', tone: 'success' },
  nothing: { label: 'Nothing to pay', tone: 'neutral' },
}

export function billState(bill: BillEntry, isAdmin: boolean): BillState {
  if (bill.payment_status === 'paid') return 'settled'
  if (bill.bill_rate === null) return 'needs-invoice'
  if (isAdmin && isUnrated(bill)) return 'needs-agreed'
  // The database answered, and has no amount although there is an invoice rate. Without an answer nothing is claimed.
  if (!isAdmin && bill.balance?.owed === null) return 'needs-admin'
  if (bill.payment_status === 'na' || (isAdmin && bill.billing_type === 'exact') || billBalance(bill)?.left === 0) return 'nothing'
  return bill.payment_status === 'partial' ? 'part' : 'pending'
}

export const INVOICE_RATE_ADMIN_ONLY = 'Only an Admin can change the invoice rate on this bill.'

/**
 * With no agreed rate the invoice rate decides what is owed, so the database lets only Admin change it. Known here only for a
 * bill that has an invoice rate; on one without, the database's own refusal is shown. It must not say what is missing.
 */
export const isInvoiceRateAdminOnly = (bill: Pick<BillEntry, 'bill_rate' | 'balance'>, isAdmin: boolean): boolean =>
  !isAdmin && bill.bill_rate !== null && bill.balance?.owed === null

/** Everything not fully paid. Nothing can be paid on a bill with nothing to pay, so it is not open. */
export const isOpenBill = (bill: BillEntry, isAdmin: boolean): boolean => !['settled', 'nothing'].includes(billState(bill, isAdmin))

/** The states a tab can hold, for its Status filter. */
export const statesFor = (tab: 'open' | 'all', isAdmin: boolean): BillState[] => [
  'needs-invoice', isAdmin ? 'needs-agreed' : 'needs-admin', 'pending', 'part', ...(tab === 'all' ? (['settled', 'nothing'] as const) : []),
]

/** The one main button on a bill, or none. The database checks the same rules. */
export function billAction(bill: BillEntry, role: string | null | undefined): 'pay' | 'rate' | null {
  if (!canEditBilling(role)) return null
  const state = billState(bill, (role || '').toLowerCase() === 'admin')
  if (state === 'pending' || state === 'part') return 'pay'
  // 'needs-agreed' is a state only Admin sees, and only Admin may enter that rate.
  return (state === 'needs-invoice' || state === 'needs-agreed') && !isLockedByPayment(bill) ? 'rate' : null
}
