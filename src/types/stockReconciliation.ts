/** Shape of get_stock_reconciliation(). Weights are MT. */
export type StockMatch = 'MATCH' | 'DIFFERENT' | 'NO_RECORD'

export interface StockReconciliationRow {
  grade_id: string
  grade_name: string
  opening_mt: number
  opening_as_of: string | null
  inward_mt: number
  /** Dispatches, outward entries and godown transfers. */
  out_mt: number
  adjustments_mt: number
  computed_mt: number
  /** The figure the app keeps. Null when the grade has none. */
  system_mt: number | null
  /** System minus computed. */
  difference_mt: number | null
  status: StockMatch
  /** Entries dated before the opening stock, which the working counts on top of it. */
  early_entries: number
  early_net_mt: number
  /** ₹/kg. Null for everyone but Admin, and when no purchase of the grade has a rate. */
  avg_cost: number | null
  /** ₹. Null for everyone but Admin, without a cost, and below zero stock. */
  stock_value: number | null
}

export interface StockReconciliation {
  as_at: string
  rows: StockReconciliationRow[]
  totals: {
    opening_mt: number
    inward_mt: number
    out_mt: number
    adjustments_mt: number
    computed_mt: number
    system_mt: number
    not_matching: number
    below_zero: number
    with_early_entries: number
    stock_value: number | null
    not_valued: number | null
  }
}
