/** Status of a rate slab on a given IST day. */
export type RateStatus = 'Active' | 'Upcoming' | 'Expired' | 'Inactive'

/** One row of public.party_rate_contracts_view. Dates are 'YYYY-MM-DD'. */
export interface PartyRateContract {
  id: string
  party_id: string
  start_date: string
  end_date: string
  actual_rate: number
  over_billing_rate: number
  /** Actual rate minus Over Billing rate (same sign as bill_settlements.rate_diff). Worked out by the database. */
  rate_diff: number
  is_active: boolean
  remarks: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string
  status: RateStatus
  party_code: string
  party_name: string
  party_city: string
  party_gstin: string | null
}

/** What the form sends. rate_diff and the audit columns are set by the database. */
export interface PartyRateInput {
  party_id: string
  start_date: string
  end_date: string
  actual_rate: number
  over_billing_rate: number
  remarks: string | null
}

/** Result of get_party_rate(). */
export interface PartyRateLookup {
  contract_id: string
  actual_rate: number
  over_billing_rate: number
}

/** Result of party_rate_contract_usage(). */
export interface PartyRateUsage {
  linked_count: number
  latest_bill_date: string | null
}

export type PartyRateField = 'party_id' | 'start_date' | 'end_date' | 'actual_rate' | 'over_billing_rate'
export type PartyRateErrors = Partial<Record<PartyRateField, string>>

/** What the edit form may change for a given slab. */
export interface PartyRateEditPolicy {
  /** Whole form read-only (expired or switched off). */
  readOnly: boolean
  /** Firm and start date locked because bills already use the slab, or the slab has started. */
  lockFirmAndStart: boolean
  /** Earliest end date allowed (YYYY-MM-DD), or null for no limit beyond the start date. */
  minEndDate: string | null
}
