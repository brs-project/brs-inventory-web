export type VarianceType = 'OVER' | 'UNDER' | 'MATCHED' | 'UNBILLED' | 'UNRATED'
export type ContractFlag = 'MATCH' | 'MISMATCH' | 'NO_CONTRACT'
/** Why a bill has no type: no inward entry was found for it, or the entry has its type left empty. */
export type BillTypeReason = 'NO_ENTRY' | 'BLANK'
export type BillTypeFilter = 'all' | 'NC' | 'C' | 'NOT_SET' | BillTypeReason
export type SettlementFilter = 'all' | 'Pending' | 'Settled'
export type ReportTab = 'ledger' | 'party'
export type SortColumn = 'txn_date' | 'party_name' | 'variance_amount'
export type SortDir = 'asc' | 'desc'

/** What the person chose. Dates are India days, 'YYYY-MM-DD'. Lives in the page address. */
export interface RateVarianceFilters {
  dateFrom: string
  dateTo: string
  partyId: string
  gradeId: string
  billType: BillTypeFilter
  settlement: SettlementFilter
  flaggedOnly: boolean
  /** One kind only. Set by a link from the dashboard. */
  contract?: 'MISMATCH' | 'NO_CONTRACT'
}

/** One bill, as the database returns it (view v_rate_variance_rows). */
export interface RateVarianceRow {
  id: string
  txn_date: string
  lorry_no: string | null
  party_id: string
  party_code: string | null
  party_name: string | null
  party_city: string | null
  grade_id: string | null
  grade_name: string | null
  bill_type: 'NC' | 'C' | null
  bill_type_reason: BillTypeReason | null
  settlement_status: 'Pending' | 'Settled'
  qty_kg: number
  qty_mt: number
  rate_unit: string
  /** Null while no agreed rate is known (UNRATED). */
  actual_rate: number | null
  bill_rate: number | null
  /** Null for valued-not-billed and unrated bills: they carry no Over/Under figure. */
  rate_diff: number | null
  variance_amount: number | null
  variance_type: VarianceType
  contract_status: ContractFlag
  /** NC bill with no bill rate: valued, not billed (D1). */
  valued_not_billed: boolean
  unbilled_value: number | null
}

/** The separate "Valued, not billed" bucket (Admin only). */
export interface UnbilledSummary {
  row_count: number
  total_qty_mt: number
  unbilled_value: number
}

export interface RateVarianceSummary {
  row_count: number
  total_qty_kg: number
  total_qty_mt: number
  over_billed_total: number
  under_billed_total: number
  no_contract_count: number
  mismatch_count: number
}

export interface RateVariancePartyRow {
  party_id: string
  party_code: string | null
  party_name: string | null
  party_city: string | null
  bill_count: number
  total_qty_kg: number
  total_qty_mt: number
  over_billed_total: number
  under_billed_total: number
  flagged_count: number
}

export interface RateVariancePage {
  filters: RateVarianceFilters
  page: number
  pageSize: number
  sort: SortColumn
  dir: SortDir
}
