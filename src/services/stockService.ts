import supabase from './supabaseClient'
import type { GradeStock } from '../lib/stockSummary'

/** Under the dashboard key, so whatever refreshes the dashboard refreshes stock too. */
export const STOCK_SUMMARY_KEY = ['dashboard-metrics-live', 'stock'] as const

/**
 * Closing stock per grade, for every role: opening + inward - dispatch + adjustments. The one source for Yard Stock,
 * Stock by Grade and the dispatch form. Weights only: the function also has cost columns, filled for Admin and not read here.
 */
export async function fetchStockSummary(): Promise<GradeStock[]> {
  const { data, error } = await supabase.rpc('get_stock_summary')
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({ gradeId: r.grade_id, gradeName: r.grade_name, closingMt: Number(r.closing_mt) }))
}
