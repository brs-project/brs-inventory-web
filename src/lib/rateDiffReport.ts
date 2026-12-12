/**
 * Rate Diff x Qty report: pure maths and grouping. No database or React in here, so it is easy to test.
 *
 * Sign rule (same as bill_settlements.rate_diff and the Party Rates screen):
 *   rate_diff = Actual rate - Bill rate        e.g. 40.00 - 42.00 = -2.00
 *   Actual < Bill  -> negative  (over-billed: the bill is higher than the real rate)
 *   Actual > Bill  -> positive  (under-billed)
 */

export type RateUnit = '₹/kg' | '₹/MT'
export type BillType = 'NC' | 'C'
export type Direction = 'actual_lower' | 'actual_higher' | 'equal'
export type ContractStatus = 'ok' | 'mismatch' | 'missing'
export type SettlementGroup = 'pending' | 'settled'

/** Anything other than "₹/MT" is treated as per kg, which is the app default. */
export function parseRateUnit(raw: string | null | undefined): RateUnit {
  return (raw ?? '').trim().toUpperCase().endsWith('/MT') ? '₹/MT' : '₹/kg'
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100

/** Actual minus Bill, to 2 decimals. */
export function calcRateDiff(actualRate: number, billRate: number): number {
  return round2(actualRate - billRate)
}

/** 1 MT = 1,000 kg. */
export const mtToKg = (mt: number): number => Math.round(mt * 1000 * 1000) / 1000

/**
 * Weight in the same unit as the rate, so a per-kg rate is never multiplied by tonnes.
 * Prefers the database's own kg figure when there is one.
 */
export function normalizedQty(quantityMt: number, quantityKg: number | null | undefined, unit: RateUnit): number {
  if (unit === '₹/MT') return quantityMt
  return quantityKg != null && Number.isFinite(quantityKg) ? quantityKg : mtToKg(quantityMt)
}

/** Rate difference x quantity in rupees. */
export function calcRateDiffAmount(rateDiff: number, qtyInRateUnit: number): number {
  return round2(rateDiff * qtyInRateUnit)
}

export function directionOf(rateDiff: number): Direction {
  if (rateDiff < 0) return 'actual_lower'
  if (rateDiff > 0) return 'actual_higher'
  return 'equal'
}

export const DIRECTION_LABEL: Record<Direction, string> = {
  actual_lower: 'Actual < Bill',
  actual_higher: 'Actual > Bill',
  equal: 'Actual = Bill',
}

/** Payment status as stored: pending / partial / paid. "Settled" is paid; the rest is still pending. */
export function settlementGroup(status: string | null | undefined): SettlementGroup {
  return (status ?? '').toLowerCase() === 'paid' ? 'settled' : 'pending'
}

/** The slice of a rate slab the report needs. Dates are 'YYYY-MM-DD'. */
export interface SlabLite {
  party_id: string
  start_date: string
  end_date: string
  actual_rate: number
  over_billing_rate: number
  is_active: boolean
}

/** The active slab covering a firm on a day, or null. Dates compare as plain text because they are YYYY-MM-DD. */
export function findSlab<T extends SlabLite>(slabs: T[], partyId: string, ymd: string): T | null {
  return slabs.find((s) => s.is_active && s.party_id === partyId && ymd >= s.start_date && ymd <= s.end_date) ?? null
}

const RATE_TOLERANCE = 0.005

/** missing: no slab covers the date. mismatch: the bill's rates differ from the slab. ok: they agree. */
export function contractStatus(slab: SlabLite | null, actualRate: number, billRate: number): ContractStatus {
  if (!slab) return 'missing'
  const same =
    Math.abs(slab.actual_rate - actualRate) < RATE_TOLERANCE && Math.abs(slab.over_billing_rate - billRate) < RATE_TOLERANCE
  return same ? 'ok' : 'mismatch'
}

/** A bill row as the report receives it, before maths. */
export interface RawBillRow {
  id: string
  bill_date: string
  party_id: string
  quality_grade_id: string | null
  lorry_no: string | null
  quantity_mt: number
  quantity_kg: number | null
  actual_rate: number
  bill_rate: number
  payment_status: string | null
  bill_type: BillType | null
}

export interface ReportRow extends RawBillRow {
  rate_diff: number
  direction: Direction
  qty: number
  rate_diff_amount: number
  contract: ContractStatus
  settlement: SettlementGroup
}

export function buildRow(raw: RawBillRow, slabs: SlabLite[], unit: RateUnit): ReportRow {
  const rate_diff = calcRateDiff(raw.actual_rate, raw.bill_rate)
  const qty = normalizedQty(raw.quantity_mt, raw.quantity_kg, unit)
  return {
    ...raw,
    rate_diff,
    direction: directionOf(rate_diff),
    qty,
    rate_diff_amount: calcRateDiffAmount(rate_diff, qty),
    contract: contractStatus(findSlab(slabs, raw.party_id, raw.bill_date), raw.actual_rate, raw.bill_rate),
    settlement: settlementGroup(raw.payment_status),
  }
}

export interface Totals {
  rows: number
  quantityMt: number
  quantityKg: number
  net: number
  /** Sum of the negative rows (Actual < Bill). Zero or below. */
  negative: number
  /** Sum of the positive rows (Actual > Bill). Zero or above. */
  positive: number
  missingSlab: number
  mismatch: number
}

export function summarize(rows: ReportRow[]): Totals {
  const t: Totals = { rows: rows.length, quantityMt: 0, quantityKg: 0, net: 0, negative: 0, positive: 0, missingSlab: 0, mismatch: 0 }
  for (const r of rows) {
    t.quantityMt += r.quantity_mt
    t.quantityKg += r.quantity_kg ?? mtToKg(r.quantity_mt)
    t.net += r.rate_diff_amount
    if (r.rate_diff_amount < 0) t.negative += r.rate_diff_amount
    else if (r.rate_diff_amount > 0) t.positive += r.rate_diff_amount
    if (r.contract === 'missing') t.missingSlab += 1
    if (r.contract === 'mismatch') t.mismatch += 1
  }
  t.quantityMt = Math.round(t.quantityMt * 1000) / 1000
  t.quantityKg = Math.round(t.quantityKg * 1000) / 1000
  t.net = round2(t.net)
  t.negative = round2(t.negative)
  t.positive = round2(t.positive)
  return t
}

export interface PartyGroup extends Totals {
  party_id: string
}

/** One line per firm, largest absolute net first. */
export function groupByParty(rows: ReportRow[]): PartyGroup[] {
  const byParty = new Map<string, ReportRow[]>()
  for (const r of rows) {
    const list = byParty.get(r.party_id)
    if (list) list.push(r)
    else byParty.set(r.party_id, [r])
  }
  return [...byParty.entries()]
    .map(([party_id, list]) => ({ party_id, ...summarize(list) }))
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net))
}

export interface ReportFilters {
  partyId: string
  gradeId: string
  billType: 'all' | BillType
  settlement: 'all' | SettlementGroup
  problemOnly: boolean
}

export function applyFilters(rows: ReportRow[], f: ReportFilters): ReportRow[] {
  return rows.filter(
    (r) =>
      (f.partyId === 'all' || r.party_id === f.partyId) &&
      (f.gradeId === 'all' || r.quality_grade_id === f.gradeId) &&
      (f.billType === 'all' || r.bill_type === f.billType) &&
      (f.settlement === 'all' || r.settlement === f.settlement) &&
      (!f.problemOnly || r.contract !== 'ok')
  )
}

/** Key used to attach an inward bill type (NC / C) to a bill row: firm + day + lorry. */
export function billTypeKey(partyId: string, ymd: string, lorry: string | null | undefined): string {
  return `${partyId}|${ymd}|${(lorry ?? '').replace(/\s+/g, '').toUpperCase()}`
}
