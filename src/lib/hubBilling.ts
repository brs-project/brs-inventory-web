import type { BillSettlementItem } from '@components/inventory/hub/QuickSettleModal'
import { formatISTDate } from './dateUtils'
import { NOT_RATED, knownBalance, signedLeft, toBalance, toInvoiceRateOrNull, type Balance } from './agreedRate'

/** Admin figures for one bill in the Inventory Hub. No agreed rate (or 0), or no invoice rate yet, means no difference and no amount. */
export function hubBillMoney(item: BillSettlementItem): { unrated: boolean; diff: number | null; amount: number | null } {
  const rate = Number(item.actual_rate ?? 0)
  if (!(rate > 0)) return { unrated: true, diff: null, amount: null }
  const invoiceRate = toInvoiceRateOrNull(item.bill_rate)
  if (invoiceRate === null) return { unrated: false, diff: null, amount: null }
  const kg = Number(item.quantity_kg || Number(item.quantity_mt || 0) * 1000)
  const diff = Math.round((rate - invoiceRate) * 100) / 100
  // The database's own amount when there is one, so every screen shows the same paise.
  const amount = Number(item.rtgs_amount ?? Math.round(diff * kg * 100) / 100)
  return { unrated: false, diff, amount }
}

/** What is left on one bill, for any role. Null when this session cannot know it. */
export function hubBalance(item: BillSettlementItem, isAdmin: boolean): Balance | null {
  if (!isAdmin) return knownBalance(item.balance)
  const { amount } = hubBillMoney(item)
  return amount === null ? null : toBalance(amount, item.amount_paid)
}

/** One row of the Hub's bill CSV. Rate columns are added for Admin only. */
export function hubBillExportRow(s: BillSettlementItem, isAdmin: boolean): Record<string, unknown> {
  const qty = Number(s.quantity_mt || 0)
  const invoiceRate = toInvoiceRateOrNull(s.bill_rate)
  const hasInvoice = invoiceRate !== null
  const base: Record<string, unknown> = {
    date: formatISTDate(s.bill_date),
    from: s.parties?.code || '—',
    quality: s.quality_grades?.name || 'Melting',
    lorry_no: s.lorry_no || '—',
    quantity: qty.toFixed(3),
    bill_rate: hasInvoice ? invoiceRate.toFixed(2) : '—',
    payment_status: !hasInvoice ? 'Pending Bill' : s.payment_status || 'Pending',
  }
  const balance = hubBalance(s, isAdmin)
  const left = balance ? signedLeft(balance) : '—'
  if (!isAdmin) {
    base.invoice_amount = hasInvoice ? Math.round(invoiceRate * Number(s.quantity_kg || qty * 1000)) : '—'
    base.paid = Number(s.amount_paid ?? 0)
    base.left = left
    return base
  }
  const { unrated, diff, amount } = hubBillMoney(s)
  base.rate_per_kg = unrated ? NOT_RATED : Number(s.actual_rate) > 0 ? Number(s.actual_rate).toFixed(2) : '—'
  base.difference = unrated ? NOT_RATED : diff === null ? '—' : diff.toFixed(2)
  base.amount = unrated ? NOT_RATED : (amount ?? '—')
  base.paid = Number(s.amount_paid ?? 0)
  base.left = unrated ? NOT_RATED : left
  return base
}
