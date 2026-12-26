/** Agreed rate report: per-grade figures. Deals with no agreed rate stay in the deal count and weight, never in the rates or value. */
import { NOT_RATED, toRateOrNull } from './agreedRate'

export interface AgreedRateDeal {
  billDate: string
  qualityGradeId: string | null
  itemName: string
  hsnCode: string
  qty: number
  /** Null when the bill has no agreed rate. */
  saudaRate: number | null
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

export const toAgreedRateDeal = (row: {
  bill_date: string | null; quality_grade_id: string | null; item_name: string | null; hsn_code: string | null; qty: number | null; sauda_rate: number | null
}): AgreedRateDeal => ({
  billDate: row.bill_date || '',
  qualityGradeId: row.quality_grade_id || null,
  itemName: row.item_name || 'Scrap Material',
  hsnCode: row.hsn_code || '7204',
  qty: Number(row.qty || 0),
  saudaRate: toRateOrNull(row.sauda_rate),
})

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

const cell = (n: number | null) => (n === null ? NOT_RATED : n.toFixed(2))

export const agreedRateExportRows = (rows: SaudaReportItem[]) =>
  rows.map((r) => ({
    'Item / Scrap Grade': r.scrapGradeName,
    'HSN Code': r.hsnCode,
    'Total Deals': r.totalDeals,
    'Total Volume (MT)': r.totalVolumeMt.toFixed(3),
    'Lowest agreed rate (INR/kg)': cell(r.minSaudaRate),
    'Highest agreed rate (INR/kg)': cell(r.maxSaudaRate),
    'Average agreed rate (INR/kg)': cell(r.weightedAvgSaudaRate),
    'Total Turnover Value (INR)': r.weightedAvgSaudaRate === null ? NOT_RATED : r.totalTurnoverValue.toFixed(2),
    'Not rated (left out)': r.unratedDeals,
  }))
