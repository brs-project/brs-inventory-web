/**
 * Rate Variance report: things the page needs that are not maths. The maths (rate_diff, quantity unit,
 * rounding, contract status) is done once, in the database: see 20261215000000_rate_variance_report.sql.
 */
import { NOT_AVAILABLE } from './payables'
import type {
  BillTypeFilter,
  BillTypeReason,
  ContractFlag,
  RateVarianceFilters,
  RateVarianceRow,
  ReportTab,
  SortColumn,
  SortDir,
  VarianceType,
} from '../types/rateVariance'

/** Wording kept neutral on purpose: no Recovery / Payable until it is settled whether a firm is a supplier or a customer. */
export const VARIANCE_LABEL: Record<VarianceType, string> = {
  OVER: 'Over-billed',
  UNDER: 'Under-billed',
  MATCHED: 'Matched',
  UNBILLED: 'Valued, not billed',
  UNRATED: 'No agreed rate',
}

export const BILL_TYPE_REASON_LABEL: Record<BillTypeReason, string> = {
  NO_ENTRY: 'No matching inward',
  BLANK: 'Type blank',
}

export const BILL_TYPE_FILTER_LABEL: Record<BillTypeFilter, string> = {
  all: 'All',
  NC: 'NC — Without bill',
  C: 'C — With bill',
  NOT_SET: 'Not set (all)',
  NO_ENTRY: 'Not set: no matching inward',
  BLANK: 'Not set: type blank',
}
const BILL_TYPES = Object.keys(BILL_TYPE_FILTER_LABEL) as BillTypeFilter[]

/** For the export: a type, or "Not set" with the reason. Never an empty cell. */
export const billTypeText = (r: Pick<RateVarianceRow, 'bill_type' | 'bill_type_reason'>): string =>
  r.bill_type ?? (r.bill_type_reason ? `Not set (${BILL_TYPE_REASON_LABEL[r.bill_type_reason]})` : 'Not set')

export const CONTRACT_LABEL: Record<ContractFlag, string> = {
  MATCH: 'Match',
  MISMATCH: 'Mismatch',
  NO_CONTRACT: 'No contract',
}

export const CONTRACT_HINT: Record<ContractFlag, string> = {
  MATCH: 'Rates equal the contract slab for this date',
  MISMATCH: 'Rates differ from the contract slab for this date',
  NO_CONTRACT: 'No rate contract found for this date',
}

export const DEFAULT_PAGE_SIZE = 25

/** Filters sent to the database functions. Empty choices are left out. */
export function toRpcFilters(f: RateVarianceFilters): Record<string, string> {
  const out: Record<string, string> = {}
  if (f.dateFrom) out.date_from = f.dateFrom
  if (f.dateTo) out.date_to = f.dateTo
  if (f.partyId !== 'all') out.party_id = f.partyId
  if (f.gradeId !== 'all') out.grade_id = f.gradeId
  if (f.billType !== 'all') out.bill_type = f.billType
  if (f.settlement !== 'all') out.settlement_status = f.settlement
  if (f.contract) out.contract_status = f.contract
  else if (f.flaggedOnly) out.contract_status = 'FLAGGED'
  return out
}

export interface UrlState {
  filters: RateVarianceFilters
  tab: ReportTab
  page: number
  sort: SortColumn
  dir: SortDir
}

const SORTS: SortColumn[] = ['txn_date', 'party_name', 'variance_amount']

/** Reads the page address. Anything missing or unknown falls back to the default, so a bad link never breaks the page. */
export function parseUrlState(params: URLSearchParams, defaults: { dateFrom: string; dateTo: string }): UrlState {
  const bill = BILL_TYPES.find((t) => t === params.get('type'))
  const status = params.get('status')
  const contract = params.get('contract')
  const sort = params.get('sort') as SortColumn | null
  const page = Number.parseInt(params.get('page') ?? '1', 10)
  const ymd = /^\d{4}-\d{2}-\d{2}$/
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  return {
    filters: {
      dateFrom: ymd.test(from) ? from : defaults.dateFrom,
      dateTo: ymd.test(to) ? to : defaults.dateTo,
      partyId: params.get('party') || 'all',
      gradeId: params.get('grade') || 'all',
      billType: bill ?? 'all',
      settlement: status === 'Pending' || status === 'Settled' ? status : 'all',
      flaggedOnly: params.get('flagged') === '1',
      ...(contract === 'MISMATCH' || contract === 'NO_CONTRACT' ? { contract } : {}),
    },
    tab: params.get('tab') === 'party' ? 'party' : 'ledger',
    page: Number.isFinite(page) && page > 0 ? page : 1,
    sort: sort && SORTS.includes(sort) ? sort : 'txn_date',
    dir: params.get('dir') === 'asc' ? 'asc' : 'desc',
  }
}

/** Writes the page address. Defaults are left out so the link stays short. */
export function toUrlParams(s: UrlState, defaults: { dateFrom: string; dateTo: string }): URLSearchParams {
  const p = new URLSearchParams()
  const f = s.filters
  if (f.dateFrom !== defaults.dateFrom) p.set('from', f.dateFrom)
  if (f.dateTo !== defaults.dateTo) p.set('to', f.dateTo)
  if (f.partyId !== 'all') p.set('party', f.partyId)
  if (f.gradeId !== 'all') p.set('grade', f.gradeId)
  if (f.billType !== 'all') p.set('type', f.billType)
  if (f.settlement !== 'all') p.set('status', f.settlement)
  if (f.flaggedOnly) p.set('flagged', '1')
  if (f.contract) p.set('contract', f.contract)
  if (s.tab !== 'ledger') p.set('tab', s.tab)
  if (s.page > 1) p.set('page', String(s.page))
  if (s.sort !== 'txn_date') p.set('sort', s.sort)
  if (s.dir !== 'desc') p.set('dir', s.dir)
  return p
}

/** Plain-language list of what is filtered, for the export header. */
export function describeFilters(
  f: RateVarianceFilters,
  names: { party: string; grade: string },
  fmtDate: (ymd: string) => string
): string[] {
  const lines = [`Date range: ${fmtDate(f.dateFrom)} to ${fmtDate(f.dateTo)}`]
  lines.push(`Firm: ${f.partyId === 'all' ? 'All' : names.party}`)
  lines.push(`Grade: ${f.gradeId === 'all' ? 'All' : names.grade}`)
  lines.push(`Bill type: ${BILL_TYPE_FILTER_LABEL[f.billType]}`)
  lines.push(`Settlement: ${f.settlement === 'all' ? 'All' : f.settlement}`)
  lines.push(`Contract: ${f.contract ? `${CONTRACT_LABEL[f.contract]} only` : f.flaggedOnly ? 'Flagged only (no contract or mismatch)' : 'All'}`)
  return lines
}

const csvCell = (v: string | number | null): string => {
  if (v === null || v === undefined) return '""'
  if (typeof v === 'number') return String(v)
  return `"${v.replace(/"/g, '""')}"`
}

/** What goes in an empty Actual, Rate diff or Variance cell: the reason is a missing agreed rate, or there is nothing to compare. */
export const gapText = (r: Pick<RateVarianceRow, 'actual_rate'>, otherwise: string): string => (r.actual_rate === null ? NOT_AVAILABLE : otherwise)

/** Which totals the database's 0 stands for "nothing to add up" in: its sums do not say. */
export interface RateGaps {
  /** Firms with at least one bill that has a variance amount. */
  ratedFirms: Set<string>
  /** Valued-not-billed entries whose value is not known. */
  unvalued: number
}
export const rateGaps = (rows: Pick<RateVarianceRow, 'party_id' | 'variance_amount' | 'valued_not_billed' | 'unbilled_value'>[]): RateGaps => ({
  ratedFirms: new Set(rows.filter((r) => r.variance_amount !== null).map((r) => r.party_id)),
  unvalued: rows.filter((r) => r.valued_not_billed && r.unbilled_value === null).length,
})

/**
 * CSV text for the whole filtered set. Numbers are plain (no rupee sign, no commas) so Excel reads them.
 * Columns are in the same order as the ledger on screen. The last three lines are the footer, worked out from
 * the rows above it, so it can never disagree with them.
 */
export function buildVarianceCsv(args: {
  rows: RateVarianceRow[]
  filterLines: string[]
  generatedOn: string
  rateUnit: string
  fmtDate: (ymd: string) => string
}): string {
  const { rows, filterLines, generatedOn, rateUnit, fmtDate } = args
  const lines: string[] = []
  lines.push(csvCell('Rate Variance report (Rate Diff x Qty)'))
  for (const l of filterLines) lines.push(csvCell(l))
  lines.push(csvCell(`Generated on: ${generatedOn} IST`))
  lines.push('')
  lines.push(
    [
      'Date', 'Lorry / Bill No.', 'Firm code', 'Firm', 'City', 'Grade', 'Type', 'Qty (MT)', 'Qty (kg)',
      `Actual rate (${rateUnit})`, `Bill rate (${rateUnit})`, 'Rate diff (Actual - Bill)', 'Variance (INR)', 'Variance type', 'Contract',
    ].map(csvCell).join(',')
  )
  let mt = 0
  let kg = 0
  for (const r of rows) {
    mt += r.qty_mt
    kg += r.qty_kg
    lines.push(
      [
        fmtDate(r.txn_date), r.lorry_no, r.party_code, r.party_name, r.party_city, r.grade_name, billTypeText(r),
        r.qty_mt, r.qty_kg, r.actual_rate ?? NOT_AVAILABLE, r.bill_rate, r.rate_diff ?? gapText(r, ''), r.variance_amount ?? gapText(r, ''),
        VARIANCE_LABEL[r.variance_type], CONTRACT_LABEL[r.contract_status],
      ].map(csvCell).join(',')
    )
  }
  const r3 = (n: number) => Math.round(n * 1000) / 1000
  const { over, under } = varianceTotals(rows)
  const totalLine = (label: string, qtyMt: number | '', qtyKg: number | '', amount: number | string) =>
    lines.push([label, '', '', '', '', '', '', qtyMt, qtyKg, '', '', '', amount, '', ''].map(csvCell).join(','))
  totalLine('Total', r3(mt), r3(kg), '')
  const known = rows.some((r) => r.variance_amount !== null)
  totalLine('Total over-billed', '', '', known ? over : NOT_AVAILABLE)
  totalLine('Total under-billed', '', '', known ? under : NOT_AVAILABLE)
  return '﻿' + lines.join('\r\n')
}

/** Sums of the rounded row values, to 2 decimals. Over-billed (negative) and under-billed are kept apart, never netted. */
export function varianceTotals(rows: Pick<RateVarianceRow, 'variance_amount'>[]): { over: number; under: number } {
  const total = (pick: (n: number) => boolean) =>
    Math.round(rows.reduce((t, r) => t + (r.variance_amount !== null && pick(r.variance_amount) ? r.variance_amount : 0), 0) * 100) / 100
  return { over: total((n) => n < 0), under: total((n) => n > 0) }
}
