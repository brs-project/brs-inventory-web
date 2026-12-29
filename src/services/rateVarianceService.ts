import { supabase } from './supabaseClient'
import { toRpcFilters } from '@lib/rateVariance'
import type {
  RateVarianceFilters,
  RateVariancePartyRow,
  RateVarianceRow,
  RateVarianceSummary,
  SortColumn,
  SortDir,
  UnbilledSummary,
  VarianceType,
} from '../types/rateVariance'

const EMPTY_SUMMARY: RateVarianceSummary = {
  row_count: 0, total_qty_kg: 0, total_qty_mt: 0,
  over_billed_total: 0, under_billed_total: 0, no_contract_count: 0, mismatch_count: 0,
}

function fail(error: { message?: string; code?: string }): never {
  // 42501 is what the database raises for a role that may not see this report.
  if (error.code === '42501') throw new Error('You do not have access to this report.')
  throw new Error(error.message || 'Could not load the report')
}

const num = (v: unknown): number => Number(v ?? 0)
const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v))
const toVarianceType = (v: unknown): VarianceType =>
  v === 'OVER' || v === 'UNDER' || v === 'UNBILLED' || v === 'UNRATED' ? v : 'MATCHED'

const toRow = (r: Record<string, unknown>): RateVarianceRow => ({
  id: String(r.id),
  txn_date: String(r.txn_date),
  lorry_no: (r.lorry_no as string | null) ?? null,
  party_id: String(r.party_id),
  party_code: (r.party_code as string | null) ?? null,
  party_name: (r.party_name as string | null) ?? null,
  party_city: (r.party_city as string | null) ?? null,
  grade_id: (r.grade_id as string | null) ?? null,
  grade_name: (r.grade_name as string | null) ?? null,
  bill_type: r.bill_type === 'NC' || r.bill_type === 'C' ? r.bill_type : null,
  bill_type_reason: r.bill_type_reason === 'NO_ENTRY' || r.bill_type_reason === 'BLANK' ? r.bill_type_reason : null,
  settlement_status: r.settlement_status === 'Settled' ? 'Settled' : 'Pending',
  qty_kg: num(r.qty_kg),
  qty_mt: num(r.qty_mt),
  rate_unit: String(r.rate_unit ?? '₹/kg'),
  actual_rate: numOrNull(r.actual_rate),
  bill_rate: numOrNull(r.bill_rate),
  rate_diff: numOrNull(r.rate_diff),
  variance_amount: numOrNull(r.variance_amount),
  variance_type: toVarianceType(r.variance_type),
  valued_not_billed: r.valued_not_billed === true,
  unbilled_value: numOrNull(r.unbilled_value),
  contract_status: r.contract_status === 'MATCH' || r.contract_status === 'MISMATCH' ? r.contract_status : 'NO_CONTRACT',
})

export async function fetchVarianceRows(
  filters: RateVarianceFilters, page: number, pageSize: number, sort: SortColumn, dir: SortDir
): Promise<RateVarianceRow[]> {
  const { data, error } = await supabase.rpc('get_rate_variance_report', {
    p_filters: toRpcFilters(filters), p_page: page, p_page_size: pageSize, p_sort: sort, p_dir: dir,
  })
  if (error) fail(error)
  return (data ?? []).map((r) => toRow(r as unknown as Record<string, unknown>))
}

/** Every row for the filters, for the export. Goes through the same role-checked function, in pages of 1,000. */
export async function fetchAllVarianceRows(filters: RateVarianceFilters, sort: SortColumn, dir: SortDir): Promise<RateVarianceRow[]> {
  const all: RateVarianceRow[] = []
  for (let page = 1; page <= 100; page += 1) {
    const chunk = await fetchVarianceRows(filters, page, 1000, sort, dir)
    all.push(...chunk)
    if (chunk.length < 1000) break
  }
  return all
}

export async function fetchVarianceSummary(filters: RateVarianceFilters): Promise<RateVarianceSummary> {
  const { data, error } = await supabase.rpc('get_rate_variance_summary', { p_filters: toRpcFilters(filters) })
  if (error) fail(error)
  const r = data?.[0]
  if (!r) return EMPTY_SUMMARY
  return {
    row_count: num(r.row_count), total_qty_kg: num(r.total_qty_kg), total_qty_mt: num(r.total_qty_mt),
    over_billed_total: num(r.over_billed_total),
    under_billed_total: num(r.under_billed_total), no_contract_count: num(r.no_contract_count),
    mismatch_count: num(r.mismatch_count),
  }
}

/** Valued-not-billed bucket: NC bills with no bill rate, kept out of every Over/Under total. */
export async function fetchUnbilledSummary(filters: RateVarianceFilters): Promise<UnbilledSummary> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('get_rate_variance_unbilled', { p_filters: toRpcFilters(filters) })
  if (error) fail(error)
  const r = (data as Record<string, unknown>[] | null)?.[0]
  return { row_count: num(r?.row_count), total_qty_mt: num(r?.total_qty_mt), unbilled_value: num(r?.unbilled_value) }
}

/** Most under-billed first, then most over-billed. The database sorts by its net figure, which is not shown anywhere. */
export async function fetchVarianceByParty(filters: RateVarianceFilters): Promise<RateVariancePartyRow[]> {
  const { data, error } = await supabase.rpc('get_rate_variance_by_party', { p_filters: toRpcFilters(filters) })
  if (error) fail(error)
  return (data ?? []).map((r) => ({
    party_id: r.party_id, party_code: r.party_code, party_name: r.party_name, party_city: r.party_city,
    bill_count: num(r.bill_count), total_qty_kg: num(r.total_qty_kg), total_qty_mt: num(r.total_qty_mt),
    over_billed_total: num(r.over_billed_total), under_billed_total: num(r.under_billed_total),
    flagged_count: num(r.flagged_count),
  })).sort((a, b) => b.under_billed_total - a.under_billed_total || a.over_billed_total - b.over_billed_total)
}

export async function fetchFirmsAndGrades(): Promise<{ parties: { id: string; code: string; name: string; city: string }[]; grades: { id: string; name: string }[] }> {
  const [p, g] = await Promise.all([
    supabase.from('parties').select('id, code, name, city').order('name'),
    supabase.from('quality_grades').select('id, name').order('name'),
  ])
  if (p.error) fail(p.error)
  if (g.error) fail(g.error)
  return { parties: p.data ?? [], grades: g.data ?? [] }
}
