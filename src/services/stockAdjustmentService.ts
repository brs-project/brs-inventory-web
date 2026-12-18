import supabase from './supabaseClient'
import type { ReasonCode } from '../lib/stockAdjustment'

export interface StockPositionRow {
  grade_id: string
  grade_name: string
  opening_mt: number
  inward_mt: number
  dispatch_mt: number
  adjustments_mt: number
  closing_mt: number
  stored_mt: number | null
  gap_mt: number
}

const n = (v: unknown) => Number(v ?? 0)

/** Every grade with the whole formula and the stored figure beside it. Admin, manager and auditor only; others get nothing. */
export async function fetchStockPosition(): Promise<StockPositionRow[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('get_stock_position')
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    grade_id: String(r.grade_id),
    grade_name: String(r.grade_name),
    opening_mt: n(r.opening_mt),
    inward_mt: n(r.inward_mt),
    dispatch_mt: n(r.dispatch_mt),
    adjustments_mt: n(r.adjustments_mt),
    closing_mt: n(r.closing_mt),
    stored_mt: r.stored_mt == null ? null : n(r.stored_mt),
    gap_mt: n(r.gap_mt),
  }))
}

export interface NewAdjustment {
  grade_id: string
  qty_delta_mt: number
  reason_code: ReasonCode
  inward_transaction_id?: string | null
  party_id?: string | null
  godown?: string | null
  notes?: string | null
  reverses_id?: string | null
}

/** Admin only (row-level rule in the database). Entries are never edited or deleted. */
export async function addStockAdjustment(a: NewAdjustment): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).from('stock_adjustments').insert({
    grade_id: a.grade_id,
    qty_delta_mt: a.qty_delta_mt,
    reason_code: a.reason_code,
    inward_transaction_id: a.inward_transaction_id ?? null,
    party_id: a.party_id ?? null,
    godown: a.godown ?? null,
    notes: a.notes?.trim() || null,
    reverses_id: a.reverses_id ?? null,
  })
  if (error) throw new Error(error.message.replace(/^[A-Z_]+:\s*/, ''))
}
