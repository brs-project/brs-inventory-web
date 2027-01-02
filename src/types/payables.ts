/** What the supplier and transport payment functions return. Admin only. null means "not known", never 0. */
export type AgeBucket = '0-15' | '16-30' | '30+'
export type BillTypeChoice = 'NC' | 'C' | 'NOT_SET' | 'NO_ENTRY' | 'BLANK'
export type SupplierSort = 'party_name' | 'mt' | 'invoice_value' | 'agreed_value' | 'paid' | 'open_balance' | 'over_30' | 'oldest_days'

interface SupplierFigures {
  bills: number
  mt: number
  c_mt: number
  nc_mt: number
  not_set_mt: number
  /** null when no bill has an invoice rate. */
  invoice_value: number | null
  no_invoice_rate: number
  /** null when no bill has an agreed rate. */
  agreed_value: number | null
  no_agreed_rate: number
  /** From here to at_invoice_over_30: only once the ledger SQL is in the database. no_rate: bills with neither rate, the only ones with no amount. */
  no_rate?: number
  /** The part of open_balance, and of each age group, that is owed at the invoice rate because no rate is agreed. */
  at_invoice?: number
  at_invoice_15?: number
  at_invoice_30?: number
  at_invoice_over_30?: number
  diff_to_pay: number
  diff_to_recover: number
  diff_paid: number
  diff_received: number
  paid: number
  open_balance: number
  open_bills: number
  to_15: number
  to_30: number
  over_30: number
  oldest_days: number | null
  /** null while a grade, type or age filter is on: an advance belongs to no bill. */
  advance: number | null
}
export interface SupplierRow extends SupplierFigures { party_id: string; code: string | null; party_name: string; city: string | null }
export interface SupplierAging {
  as_on: string
  totals: SupplierFigures & { parties: number }
  rows: SupplierRow[]
  checks: { dispatch_bills: number; customer_bills: number; customers: string[] }
}

export type LedgerKind = 'BILL' | 'PAYMENT' | 'REVERSAL' | 'DIFF_PAID' | 'DIFF_RECEIVED' | 'DIFF_REVERSAL' | 'DIFF_EARLIER'
export interface LedgerEntry {
  date: string
  kind: LedgerKind
  id: string
  bill_id: string | null
  lorry_no: string | null
  grade: string | null
  bill_type: 'NC' | 'C' | null
  bill_type_reason: 'NO_ENTRY' | 'BLANK' | null
  /** Above 0 adds to what we owe. null: a bill whose amount is not known. */
  change: number | null
  balance: number
  payment_mode: string | null
  utr: string | null
  note: string | null
  reversed: boolean
  /** The rest is on bills only. */
  mt?: number
  bill_rate?: number | null
  agreed_rate?: number | null
  invoice_value?: number | null
  agreed_value?: number | null
  diff_value?: number | null
  open_balance?: number | null
  age_days?: number
}
export interface SupplierLedger {
  party: { id: string; code: string | null; name: string; city: string | null }
  from: string | null
  to: string
  opening: number
  closing: number
  open_balance: number
  advance: number
  no_agreed_rate: number
  /** Only once the ledger SQL is in the database, as in SupplierFigures. */
  no_rate?: number
  at_invoice?: number
  moved?: MovedPayment[]
  entries: LedgerEntry[]
}
export type MoveReason = 'AGREED_RATE' | 'RATE_REMOVED' | 'DIFF_PAID' | 'BILL_CHANGED' | 'BILL_DELETED' | 'OTHER_SUPPLIER' | 'PAID_MORE' | 'NO_BILL'
/** Money that no longer fits on the bill it was paid for, so it pays the next unpaid bills or is an advance. */
export interface MovedPayment {
  bill_id: string | null
  bill_date: string | null
  lorry_no: string | null
  amount: number
  reason: MoveReason
  /** null: the day was not recorded. */
  on_day: string | null
  payments: { id: string; date: string; amount: number; payment_mode: string | null; utr: string | null }[]
}

export type TripDirection = 'Inward' | 'Dispatch'
export type TripState = 'NO_FREIGHT' | 'NOT_OURS' | 'NO_TRANSPORTER' | 'PENDING' | 'PART' | 'PAID'
export type FreightPayer = 'US' | 'SUPPLIER' | 'CUSTOMER'
export type FreightBasis = 'PER_MT' | 'PER_TRIP'

interface TransportFigures {
  trips: number
  mt: number
  freight: number
  hamali: number
  weighment: number
  trip_advance: number
  paid: number
  open_balance: number
  older_open: number
  to_15: number
  to_30: number
  over_30: number
  oldest_days: number | null
  /** Paid beyond every trip. null while a trip filter is on. */
  extra_paid: number | null
}
export interface TransporterRow extends TransportFigures { transporter_id: string; transporter: string; avg_per_mt: number | null }
export interface TransportSummary {
  from: string | null
  to: string
  totals: TransportFigures & { transporters: number }
  rows: TransporterRow[]
  unassigned: { trips: number; mt: number; open_balance: number }
  missing: { trips: number; mt: number }
  not_ours: { trips: number; mt: number }
}
export interface TripRow {
  trip_id: string
  freight_id: string | null
  direction: TripDirection
  date: string
  lorry_no: string | null
  party: string | null
  grade: string | null
  mt: number
  payer: FreightPayer | null
  basis: FreightBasis | null
  rate: number | null
  freight: number | null
  hamali: number | null
  weighment: number | null
  advance: number | null
  owed: number | null
  paid: number | null
  open_balance: number | null
  state: TripState
  age_days: number
}
export interface TransporterPayment {
  id: string
  kind: 'PAYMENT' | 'REVERSAL'
  date: string
  amount: number
  payment_mode: string
  utr: string | null
  note: string | null
  reversed: boolean
}
export interface TripLedger {
  /** null for the list of trips that still need a transporter or freight. */
  transporter: { id: string; name: string; city: string | null; phone: string | null; gstin: string | null } | null
  from: string | null
  to: string
  opening: number | null
  closing: number | null
  trips: TripRow[]
  payments: TransporterPayment[]
}
