import type { BillSettlementItem } from '@components/inventory/hub/QuickSettleModal'
import { formatISTDate } from './dateUtils'
import { NOT_RATED, toInvoiceRateOrNull, toRateOrNull } from './agreedRate'

/** Admin figures for one bill in the Inventory Hub. No agreed rate, or no invoice rate yet, means no difference and no amount. */
export function hubBillMoney(item: BillSettlementItem): { unrated: boolean; diff: number | null; amount: number | null } {
  const rate = toRateOrNull(item.actual_rate)
  if (rate === null) return { unrated: true, diff: null, amount: null }
  const invoiceRate = toInvoiceRateOrNull(item.bill_rate)
  if (invoiceRate === null) return { unrated: false, diff: null, amount: null }
  const kg = Number(item.quantity_kg || Number(item.quantity_mt || 0) * 1000)
  const diff = Math.round((rate - invoiceRate) * 100) / 100
  return { unrated: false, diff, amount: Math.round(diff * kg) }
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
  if (!isAdmin) {
    base.invoice_amount = hasInvoice ? Math.round(invoiceRate * Number(s.quantity_kg || qty * 1000)) : '—'
    return base
  }
  const { unrated, diff, amount } = hubBillMoney(s)
  base.rate_per_kg = unrated ? NOT_RATED : Number(s.actual_rate) > 0 ? Number(s.actual_rate).toFixed(2) : '—'
  base.difference = unrated ? NOT_RATED : diff === null ? '—' : diff.toFixed(2)
  base.amount = unrated ? NOT_RATED : (amount ?? '—')
  return base
}
