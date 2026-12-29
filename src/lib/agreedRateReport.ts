/** Agreed rate report: per-grade figures. Deals with no agreed rate stay in the deal count and weight, never in the rates or value. */
import { NOT_RATED, toInvoiceRateOrNull, toRateOrNull } from './agreedRate'

export interface AgreedRateDeal {
  billDate: string
  qualityGradeId: string | null
  itemName: string
  hsnCode: string
  qty: number
  /** Null when the bill has no agreed rate. */
  saudaRate: number | null
  billId: string
  partyId: string
  partyName: string
  lorryNo: string | null
  /** Null when the invoice rate has not been entered. */
  billRate: number | null
  /** (agreed - invoice) x kg, to the paisa. Null when either rate is missing. */
  variance: number | null
}

/** Null means "cannot be worked out", never 0. Under-billed and over-billed are kept apart; the net only sits beside them. Settled bills count too. */
export interface VarianceFigures {
  avgBillRate: number | null
  noInvoiceRate: number
  underBilled: number
  overBilled: number
  netVariance: number | null
}

export interface PartySplitRow extends VarianceFigures {
  partyId: string
  partyName: string
  deals: number
  volumeMt: number
  avgAgreedRate: number | null
}

export interface SaudaReportItem {
  qualityGradeId: string | null
  scrapGradeName: string
  hsnCode: string
  totalDeals: number
  totalVolumeMt: number
  /** Weight of the deals that have an agreed rate; the averages divide by this. */
  ratedVolumeMt: number
  minSaudaRate: number | null
  maxSaudaRate: number | null
  weightedAvgSaudaRate: number | null
  totalTurnoverValue: number
  unratedDeals: number
}

const r2 = (n: number) => Math.round(n * 100) / 100

export const toAgreedRateDeal = (row: {
  bill_date: string | null; quality_grade_id: string | null; item_name: string | null; hsn_code: string | null; qty: number | null; sauda_rate: number | null
  bill_id?: string | null; party_id?: string | null; party_name?: string | null; lorry_no?: string | null; bill_rate?: number | null
}): AgreedRateDeal => ({
  billDate: row.bill_date || '',
  qualityGradeId: row.quality_grade_id || null,
  itemName: row.item_name || 'Scrap Material',
  hsnCode: row.hsn_code || '7204',
  qty: Number(row.qty || 0),
  saudaRate: toRateOrNull(row.sauda_rate),
  billId: row.bill_id || '',
  partyId: row.party_id || '',
  partyName: row.party_name || 'Unknown Party',
  lorryNo: row.lorry_no || null,
  billRate: toInvoiceRateOrNull(row.bill_rate),
  variance: varianceOf(Number(row.qty || 0), toRateOrNull(row.sauda_rate), toInvoiceRateOrNull(row.bill_rate)),
})

/** An agreed rate of 0 is not a rate, so no amount can come from it (same rule as the Rate Difference report). */
function varianceOf(qty: number, agreed: number | null, billed: number | null): number | null {
  return agreed === null || agreed <= 0 || billed === null ? null : r2(qty * 1000 * (agreed - billed))
}

export function varianceFigures(deals: AgreedRateDeal[]): VarianceFigures {
  let billedMt = 0, billedValue = 0, noInvoiceRate = 0, underBilled = 0, overBilled = 0, compared = 0
  for (const d of deals) {
    if (d.billRate === null) noInvoiceRate += 1
    else { billedMt += d.qty; billedValue += d.qty * d.billRate }
    if (d.variance === null) continue
    compared += 1
    if (d.variance > 0) underBilled += d.variance
    else overBilled -= d.variance
  }
  return {
    avgBillRate: billedMt > 0 ? billedValue / billedMt : null, noInvoiceRate,
    underBilled: r2(underBilled), overBilled: r2(overBilled), netVariance: compared > 0 ? r2(underBilled - overBilled) : null,
  }
}

/** The deals of one grade, by party. Largest weight first. */
export function partySplit(deals: AgreedRateDeal[]): PartySplitRow[] {
  const map = new Map<string, AgreedRateDeal[]>()
  for (const d of deals) map.set(d.partyId, [...(map.get(d.partyId) ?? []), d])
  return [...map.values()]
    .map((list) => {
      const rated = list.filter((d) => d.saudaRate !== null)
      const ratedMt = rated.reduce((t, d) => t + d.qty, 0)
      return {
        partyId: list[0].partyId, partyName: list[0].partyName, deals: list.length, volumeMt: list.reduce((t, d) => t + d.qty, 0),
        avgAgreedRate: ratedMt > 0 ? rated.reduce((t, d) => t + d.qty * (d.saudaRate ?? 0), 0) / ratedMt : null,
        ...varianceFigures(list),
      }
    })
    .sort((a, b) => b.volumeMt - a.volumeMt)
}

export function aggregateAgreedRates(deals: AgreedRateDeal[]): SaudaReportItem[] {
  const map = new Map<string, SaudaReportItem>()
  for (const deal of deals) {
    let item = map.get(deal.itemName)
    if (!item) {
      item = {
        qualityGradeId: deal.qualityGradeId, scrapGradeName: deal.itemName, hsnCode: deal.hsnCode, totalDeals: 0, totalVolumeMt: 0, ratedVolumeMt: 0,
        minSaudaRate: null, maxSaudaRate: null, weightedAvgSaudaRate: null, totalTurnoverValue: 0, unratedDeals: 0,
      }
      map.set(deal.itemName, item)
    }
    item.totalDeals += 1
    item.totalVolumeMt += deal.qty
    if (deal.saudaRate === null) {
      item.unratedDeals += 1
      continue
    }
    item.ratedVolumeMt += deal.qty
    item.minSaudaRate = item.minSaudaRate === null ? deal.saudaRate : Math.min(item.minSaudaRate, deal.saudaRate)
    item.maxSaudaRate = item.maxSaudaRate === null ? deal.saudaRate : Math.max(item.maxSaudaRate, deal.saudaRate)
    item.totalTurnoverValue += deal.qty * 1000 * deal.saudaRate
  }
  return Array.from(map.values())
    .map((r) => ({ ...r, weightedAvgSaudaRate: r.ratedVolumeMt > 0 ? r.totalTurnoverValue / (r.ratedVolumeMt * 1000) : null }))
    .sort((a, b) => b.totalTurnoverValue - a.totalTurnoverValue)
}

export function agreedRateTotals(rows: SaudaReportItem[]) {
  const sum = (pick: (r: SaudaReportItem) => number) => rows.reduce((n, r) => n + pick(r), 0)
  const totalTurnover = sum((r) => r.totalTurnoverValue)
  const ratedVolume = sum((r) => r.ratedVolumeMt)
  return {
    totalDeals: sum((r) => r.totalDeals),
    totalVolume: sum((r) => r.totalVolumeMt),
    weightedAvgSaudaRate: ratedVolume > 0 ? totalTurnover / (ratedVolume * 1000) : null,
    totalTurnover,
    unratedDeals: sum((r) => r.unratedDeals),
  }
}

export const NO_AMOUNT = 'Not available'
const cell = (n: number | null) => (n === null ? NOT_RATED : n.toFixed(2))

export const agreedRateExportRows = (rows: SaudaReportItem[], deals: AgreedRateDeal[] = []) =>
  rows.map((r) => ({ ...r, v: varianceFigures(deals.filter((d) => d.itemName === r.scrapGradeName)) })).map((r) => ({
    'Item / Scrap Grade': r.scrapGradeName,
    'HSN Code': r.hsnCode,
    'Total Deals': r.totalDeals,
    'Total Volume (MT)': r.totalVolumeMt.toFixed(3),
    'Lowest agreed rate (INR/kg)': cell(r.minSaudaRate),
    'Highest agreed rate (INR/kg)': cell(r.maxSaudaRate),
    'Average agreed rate (INR/kg)': cell(r.weightedAvgSaudaRate),
    'Total Turnover Value (INR)': r.weightedAvgSaudaRate === null ? NOT_RATED : r.totalTurnoverValue.toFixed(2),
    'Not rated (left out)': r.unratedDeals,
    'Average billed rate (INR/kg)': r.v.avgBillRate?.toFixed(2) ?? NO_AMOUNT,
    'Net variance (INR)': r.v.netVariance?.toFixed(2) ?? NO_AMOUNT,
    'Under-billed (INR)': r.v.netVariance === null ? NO_AMOUNT : r.v.underBilled.toFixed(2),
    'Over-billed (INR)': r.v.netVariance === null ? NO_AMOUNT : r.v.overBilled.toFixed(2),
    'No invoice rate (left out)': r.v.noInvoiceRate,
  }))
