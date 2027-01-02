import type { BillEntry } from '@types'
import { billBalance, isLockedByPayment, isUnrated } from './agreedRate'
import { invoiceAmount } from './billCalculations'
import { count, rupees } from './payables'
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

/**
 * What stands beside To pay and To receive. Those are rate differences, so a bill with no agreed rate has none: its invoice value
 * is named instead, and never added in. For everyone but Admin it only says that Admin must check. text: screen. label, value: exports.
 */
export function amountNotes(bills: BillEntry[], isAdmin: boolean): { text: string; label: string; value: string }[] {
  const noInvoice = bills.filter((b) => b.bill_rate === null).length
  const waiting = bills.filter((b) => b.bill_rate !== null && (isAdmin ? isUnrated(b) : b.balance?.owed === null))
  const worth = rupees(waiting.reduce((sum, b) => sum + (invoiceAmount(b) ?? 0), 0))
  return [
    ...(waiting.length === 0 ? [] : isAdmin
      ? [{ text: `${waiting.length} not rated, ${worth} at invoice rate`, label: 'Not rated, at invoice rate', value: `${count(waiting.length, 'bill')}, ${worth}` }]
      : [{ text: `${waiting.length} ${waiting.length === 1 ? 'needs' : 'need'} Admin check`, label: BILL_STATE['needs-admin'].label, value: `${waiting.length}` }]),
    ...(noInvoice > 0 ? [{ text: `${noInvoice} without an invoice rate, left out`, label: 'No invoice rate (left out)', value: `${noInvoice}` }] : []),
  ]
}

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
