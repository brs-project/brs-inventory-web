/** Shape of get_director_financial_overview(). Money is ₹, weights are MT. NULL means "not known", never 0. */
export type AttentionKey =
  | 'OVERDUE' | 'DIFF_TO_PAY' | 'DIFF_TO_RECOVER' | 'NO_AGREED_RATE' | 'MISMATCH' | 'NO_CONTRACT' | 'TYPE_NOT_SET' | 'TRIP_NO_FREIGHT' | 'TRIP_NO_TRANSPORTER' | 'STOCK'
export type CheckKey = 'STOCK' | 'PAYABLE_AGING' | 'SUPPLIER_LEDGER' | 'TRANSPORT_LEDGER'

export interface AttentionItem {
  key: AttentionKey
  count: number
  amount: number | null
  mt: number
  /** Bills in the count that have no rate at all, so they are not in the amount. */
  no_value: number
}
export interface BooksCheck { key: CheckKey; ok: boolean; left: number; right: number }
export interface TopRow { id: string; name: string; amount: number; oldest_days: number | null; at_invoice?: number }
export interface TypeSplit { type: 'C' | 'NC' | 'NOT_SET'; bills: number; mt: number; invoice_value: number | null; agreed_value: number | null; no_invoice_rate: number; no_agreed_rate: number }
export interface TrendMonth { month: string; until: string; bills: number; invoice_value: number | null; agreed_value: number | null; paid: number; payable: number; no_agreed_rate: number; no_rate?: number }

export interface DirectorOverview {
  as_at: string
  from: string
  to: string
  purchases: { bills: number; mt: number; invoice_value: number | null; no_invoice_rate: number; agreed_value: number | null; no_agreed_rate: number; agreed_without_invoice: number; invoice_without_agreed: number }
  variance: { to_pay: number; to_recover: number; bills_compared: number }
  /** Bills of a customer or a dispatch. The Rate Variance report lists them too. */
  not_purchases: { bills: number; to_pay: number; to_recover: number }
  paid: { suppliers: number; diff_paid: number; diff_received: number }
  /** no_rate and at_invoice, here and below: only once the ledger SQL is in the database. See SupplierFigures. */
  payable: { open_balance: number; open_bills: number; advance: number; bills: number; no_agreed_rate: number; no_rate?: number; at_invoice?: number }
  freight: { trips: number; pending: number; extra_paid: number; no_transporter_trips: number; no_transporter_amount: number; no_freight_trips: number; no_freight_mt: number }
  aging: { bucket: '0-15' | '16-30' | '30+'; amount: number; bills: number; at_invoice?: number }[]
  top_suppliers: TopRow[]
  top_transporters: TopRow[]
  types: TypeSplit[]
  trend: TrendMonth[]
  attention: AttentionItem[]
  checks: BooksCheck[]
}
