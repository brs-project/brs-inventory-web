import { supabase } from './supabaseClient'
import { SETTLE_NEEDS_RATE, toRateOrNull, toInvoiceRateOrNull } from '../lib/agreedRate'

export interface RateDifferenceDetailRow {
  bill_id: string
  bill_date: string
  party_id: string
  party_code: string | null
  party_name: string
  party_phone: string | null
  quality_grade_id: string | null
  item_name: string
  hsn_code: string | null
  lorry_no: string | null
  qty: number
  /** Null when the supplier's bill rate has not been entered yet. */
  bill_rate: number | null
  /** Null when the bill has no agreed rate; then difference, total and balance are null too. */
  sauda_rate: number | null
  difference: number | null
  total_amount: number | null
  paid_amount: number
  balance_amount: number | null
  is_high_diff: boolean
  payment_status: 'pending' | 'partial' | 'paid' | string
  payment_mode: string | null
  payment_reference: string | null
  notes: string | null
}

export interface PartyPayableSummaryRow {
  party_id: string
  party_code: string | null
  party_name: string
  party_phone: string | null
  total_deals: number
  total_qty: number
  total_payable: number
  total_paid: number
  net_balance: number
  weighted_avg_diff: number
  max_discrepancy: number
}

export interface ItemWiseSaudaSummaryRow {
  quality_grade_id?: string | null
  scrap_grade_name: string | null
  hsn_code: string | null
  total_deals: number
  total_quantity_mt: number
  total_sauda_value_inr: number
  /** Null when no bill of this grade has an agreed rate. */
  weighted_avg_sauda_rate: number | null
  min_sauda_rate: number | null
  max_sauda_rate: number | null
  weighted_avg_bill_rate?: number | null
  weighted_avg_diff?: number | null
  total_rtgs_difference_inr: number
}

/**
 * The three report views carry agreed (sauda) rates, so they are read through Admin-only functions
 * (20261222). Until that file is applied the function is missing and this reads the view instead.
 */
async function readReportView(fn: string, view: string, orderBy?: { column: string; ascending: boolean }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any
  const order = (q: any) => (orderBy ? q.order(orderBy.column, { ascending: orderBy.ascending }) : q)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let res: { data: any[] | null; error: { code?: string; message: string } | null } = await order(sb.rpc(fn).select('*'))
  if (res.error && (res.error.code === 'PGRST202' || /could not find the function/i.test(res.error.message))) {
    res = await order(sb.from(view).select('*'))
  }
  return res
}

/**
 * Fetches granular transaction-level rate difference details.
 * Directly queries view: public.view_rate_difference_details
 */
export async function fetchRateDifferenceDetails(): Promise<RateDifferenceDetailRow[]> {
  const { data, error } = await readReportView('get_rate_difference_details', 'view_rate_difference_details', { column: 'bill_date', ascending: false })

  if (error) {
    console.error('Error fetching view_rate_difference_details:', error)
    throw new Error(error.message || 'Failed to fetch rate difference details')
  }

  return (data || []).map((row) => {
    const qty = Number(row.qty || 0)
    const billRate = toInvoiceRateOrNull(row.bill_rate)
    const paid = Number(row.paid_amount || 0)
    const rate = toRateOrNull(row.sauda_rate)
    // Rates are rupees per kg and weight is in MT, so the amount is MT x 1,000 x difference.
    // The database view leaves out the x 1,000, so work it out here from the same inputs.
    const diff = rate === null || billRate === null ? null : rate - billRate
    const amount = diff === null ? null : qty * 1000 * diff
    return {
      bill_id: String(row.bill_id || ''),
      bill_date: String(row.bill_date || ''),
      party_id: String(row.party_id || ''),
      party_code: row.party_code || null,
      party_name: row.party_name || 'Unknown Party',
      party_phone: row.party_phone || null,
      quality_grade_id: row.quality_grade_id || null,
      item_name: row.item_name || 'Scrap Material',
      hsn_code: row.hsn_code || '7204',
      lorry_no: row.lorry_no || (row.notes ? row.notes.match(/Lorry:\s*([^\n,]+)/i)?.[1] || null : null),
      qty,
      bill_rate: billRate,
      sauda_rate: rate,
      difference: diff === null ? null : Number(row.difference ?? diff),
      total_amount: amount === null ? null : Math.round(amount * 100) / 100,
      paid_amount: paid,
      // What is still open, with the sign of the total: over-billed loads are negative and move towards 0 as they are paid.
      balance_amount: amount === null ? null : Math.round((amount < 0 ? amount + paid : amount - paid) * 100) / 100,
      is_high_diff: diff !== null && (row.is_high_diff ?? Math.abs(diff) >= 1000),
      payment_status: (row.payment_status || 'pending').toLowerCase(),
      payment_mode: row.payment_mode || null,
      payment_reference: row.payment_reference || null,
      notes: row.notes || null,
    }
  })
}

/**
 * Fetches vendor/party-level aggregated payable & settlement summary.
 * Directly queries view: public.view_party_payable_summary
 */
export async function fetchPartyPayableSummary(): Promise<PartyPayableSummaryRow[]> {
  const { data, error } = await readReportView('get_party_payable_summary', 'view_party_payable_summary', { column: 'net_balance', ascending: false })

  if (error) {
    console.error('Error fetching view_party_payable_summary:', error)
    throw new Error(error.message || 'Failed to fetch party payable summary')
  }

  return (data || []).map((row) => ({
    party_id: String(row.party_id || ''),
    party_code: row.party_code || null,
    party_name: row.party_name || 'Unknown Party',
    party_phone: row.party_phone || null,
    total_deals: Number(row.total_deals || 0),
    total_qty: Number(row.total_qty || 0),
    total_payable: Number(row.total_payable || 0),
    total_paid: Number(row.total_paid || 0),
    net_balance: Number(row.net_balance || 0),
    weighted_avg_diff: Number(row.weighted_avg_diff || 0),
    max_discrepancy: Number(row.max_discrepancy || 0),
  }))
}

/**
 * Fetches commercial Sauda rate analytics aggregated by scrap quality grade.
 * Directly queries analytical view: public.view_item_wise_sauda_summary
 */
export async function fetchItemWiseSaudaSummary(): Promise<ItemWiseSaudaSummaryRow[]> {
  const { data, error } = await readReportView('get_item_wise_sauda_summary', 'view_item_wise_sauda_summary')

  if (error) {
    console.error('Error fetching view_item_wise_sauda_summary:', error)
    throw new Error(error.message || 'Failed to fetch item-wise sauda summary')
  }

  return (data || []).map((row) => ({
    quality_grade_id: row.quality_grade_id || null,
    scrap_grade_name: row.scrap_grade_name,
    hsn_code: row.hsn_code,
    total_deals: Number(row.total_deals || 0),
    total_quantity_mt: Number(row.total_quantity_mt || 0),
    weighted_avg_bill_rate: Number(row.weighted_avg_bill_rate || 0),
    weighted_avg_sauda_rate: toRateOrNull(row.weighted_avg_sauda_rate),
    weighted_avg_diff: toRateOrNull(row.weighted_avg_diff),
    min_sauda_rate: toRateOrNull(row.min_sauda_rate),
    max_sauda_rate: toRateOrNull(row.max_sauda_rate),
    total_sauda_value_inr: Number(row.total_sauda_value_inr || 0),
    total_rtgs_difference_inr: Number(row.total_rtgs_difference_inr || 0),
  }))
}

export interface RecordPaymentPayload {
  amountPaidNow: number
  paymentMode: string
  paymentReference?: string
  currentPaid: number
  /** Null when the bill has no agreed rate, so there is no total to pay against. */
  totalAmount: number | null
}

/**
 * Records payment settlement for a specific bill settlement.
 * Updates public.bill_settlements table.
 */
export async function recordBillPayment(
  billId: string,
  payload: RecordPaymentPayload
): Promise<void> {
  if (payload.totalAmount === null) throw new Error(SETTLE_NEEDS_RATE)
  const newAmountPaid = (payload.currentPaid || 0) + payload.amountPaidNow
  let newStatus = 'pending'
  // Payments are stored as positive amounts, and the total of an over-billed load is negative.
  if (newAmountPaid >= Math.abs(payload.totalAmount)) {
    newStatus = 'paid'
  } else if (newAmountPaid > 0) {
    newStatus = 'partial'
  }

  const { error } = await supabase
    .from('bill_settlements')
    .update({
      amount_paid: newAmountPaid,
      payment_status: newStatus,
      payment_mode: payload.paymentMode,
      payment_reference: payload.paymentReference?.trim() || null,
      bank_utr: payload.paymentReference?.trim() || null,
      settled_at: new Date().toISOString(),
    })
    .eq('id', billId)

  if (error) {
    console.error('Error updating bill settlement payment:', error)
    throw new Error(error.message || 'Failed to record payment in Supabase')
  }
}

export default {
  fetchRateDifferenceDetails,
  fetchPartyPayableSummary,
  fetchItemWiseSaudaSummary,
  recordBillPayment,
}
