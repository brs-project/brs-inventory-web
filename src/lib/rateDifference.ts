/** Rate difference report: totals and exports. Deals with no agreed rate stay in the deal count and weight, never in money or averages. */
import type { RateDifferenceDetailRow } from '@/services/reportService'
import { NOT_RATED, excludedNote } from './agreedRate'

type Deal = RateDifferenceDetailRow
const GRADE_FALLBACK = 'Scrap Material'
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`

export const isHighDiff = (r: Deal): boolean => r.difference !== null && (r.is_high_diff || Math.abs(r.difference) >= 1000)

export function summarizeDeals(rows: Deal[]) {
  let totalQty = 0
  let ratedQty = 0
  let totalPayable = 0
  let totalPaid = 0
  let highDiffCount = 0
  let unratedCount = 0
  for (const r of rows) {
    totalQty += r.qty
    if (r.total_amount === null) {
      unratedCount++
      continue
    }
    ratedQty += r.qty
    totalPayable += r.total_amount
    totalPaid += r.paid_amount
    if (isHighDiff(r)) highDiffCount++
  }
  return {
    totalQty,
    totalPayable,
    totalPaid,
    netBalance: totalPayable - totalPaid,
    weightedAvgDiff: ratedQty > 0 ? totalPayable / (ratedQty * 1000) : null,
    highDiffCount,
    unratedCount,
  }
}

export interface PartyDealGroup {
  partyId: string
  partyName: string
  partyCode?: string
  partyPhone?: string
  rows: Deal[]
  totalDeals: number
  totalQty: number
  totalPayable: number
  totalPaid: number
  netBalance: number
  unratedCount: number
}

export function groupDealsByParty(rows: Deal[]): PartyDealGroup[] {
  const map = new Map<string, PartyDealGroup>()
  for (const r of rows) {
    const pid = r.party_id || r.party_name
    let g = map.get(pid)
    if (!g) {
      g = {
        partyId: pid, partyName: r.party_name, partyCode: r.party_code || undefined, partyPhone: r.party_phone || undefined,
        rows: [], totalDeals: 0, totalQty: 0, totalPayable: 0, totalPaid: 0, netBalance: 0, unratedCount: 0,
      }
      map.set(pid, g)
    }
    g.rows.push(r)
    g.totalDeals += 1
    g.totalQty += r.qty
    if (r.total_amount === null || r.balance_amount === null) {
      g.unratedCount += 1
      continue
    }
    g.totalPayable += r.total_amount
    g.totalPaid += r.paid_amount
    g.netBalance += r.balance_amount
  }
  return Array.from(map.values()).sort((a, b) => b.netBalance - a.netBalance)
}

export function summarizeDealsByItem(rows: Deal[]) {
  const map = new Map<string, {
    itemName: string; hsnCode: string; totalDeals: number; totalQty: number; ratedQty: number; invoicedQty: number
    sumBillAmount: number; sumSaudaAmount: number; totalDiffAmount: number; unratedCount: number
  }>()
  for (const r of rows) {
    const key = r.item_name || GRADE_FALLBACK
    let e = map.get(key)
    if (!e) {
      e = { itemName: key, hsnCode: r.hsn_code || '7204', totalDeals: 0, totalQty: 0, ratedQty: 0, invoicedQty: 0, sumBillAmount: 0, sumSaudaAmount: 0, totalDiffAmount: 0, unratedCount: 0 }
      map.set(key, e)
    }
    e.totalDeals += 1
    e.totalQty += r.qty
    if (r.bill_rate !== null) {
      e.sumBillAmount += r.qty * r.bill_rate
      e.invoicedQty += r.qty
    }
    if (r.sauda_rate === null || r.total_amount === null) {
      e.unratedCount += 1
      continue
    }
    e.ratedQty += r.qty
    e.sumSaudaAmount += r.qty * r.sauda_rate
    e.totalDiffAmount += r.total_amount
  }
  return Array.from(map.values())
    .map((e) => ({
      ...e,
      avgBillRate: e.invoicedQty > 0 ? e.sumBillAmount / e.invoicedQty : null,
      weightedAvgSaudaRate: e.ratedQty > 0 ? e.sumSaudaAmount / e.ratedQty : null,
      weightedAvgDiff: e.ratedQty > 0 ? e.totalDiffAmount / (e.ratedQty * 1000) : null,
    }))
    .sort((a, b) => b.totalDiffAmount - a.totalDiffAmount)
}

/** One matrix cell. `rated` is how many of its deals have an agreed rate; with none, the amount is unknown, not 0. */
export interface MatrixCell { payable: number; qty: number; rated: number }

export function buildPartyItemMatrix(rows: Deal[]) {
  const distinctItems = Array.from(new Set(rows.map((r) => r.item_name || GRADE_FALLBACK))).sort()
  const parties = new Map<string, { partyName: string; items: Record<string, MatrixCell>; rowTotalPayable: number; rowTotalQty: number; rowRated: number }>()
  const columnTotals: Record<string, MatrixCell> = {}
  for (const item of distinctItems) columnTotals[item] = { payable: 0, qty: 0, rated: 0 }
  let grandPayable = 0
  let grandQty = 0
  let grandRated = 0

  for (const r of rows) {
    const item = r.item_name || GRADE_FALLBACK
    let p = parties.get(r.party_name)
    if (!p) {
      p = { partyName: r.party_name, items: {}, rowTotalPayable: 0, rowTotalQty: 0, rowRated: 0 }
      parties.set(r.party_name, p)
    }
    const cell = (p.items[item] ??= { payable: 0, qty: 0, rated: 0 })
    cell.qty += r.qty
    columnTotals[item].qty += r.qty
    p.rowTotalQty += r.qty
    grandQty += r.qty
    if (r.total_amount === null) continue
    cell.payable += r.total_amount
    cell.rated += 1
    columnTotals[item].payable += r.total_amount
    columnTotals[item].rated += 1
    p.rowTotalPayable += r.total_amount
    p.rowRated += 1
    grandPayable += r.total_amount
    grandRated += 1
  }
  return {
    distinctItems,
    rows: Array.from(parties.values()).sort((a, b) => b.rowTotalPayable - a.rowTotalPayable),
    columnTotals,
    grandPayable,
    grandQty,
    grandRated,
  }
}

/** Sheet order. Deals with no value in the sorted column come last in either direction. */
export function compareDeals(a: Deal, b: Deal, field: keyof Deal, dir: 'asc' | 'desc'): number {
  let x: unknown = a[field]
  let y: unknown = b[field]
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
  if (typeof x === 'string') {
    x = x.toLowerCase()
    y = String(y ?? '').toLowerCase()
  }
  if ((x as number) < (y as number)) return dir === 'asc' ? -1 : 1
  if ((x as number) > (y as number)) return dir === 'asc' ? 1 : -1
  return 0
}

/** The statement copied for a supplier. */
export function statementLines(group: Omit<PartyDealGroup, 'partyId'>, dateFrom: string, dateTo: string): string[] {
  const lines = [
    `📋 *BRS SCRAP YARD — RATE DIFFERENCE STATEMENT*`,
    `🏢 *Party:* ${group.partyName}${group.partyCode ? ` (${group.partyCode})` : ''}`,
    `📅 *Period:* ${dateFrom} to ${dateTo}`,
    `─────────────────────────`,
    `📦 *TRANSACTION BREAKDOWN:*`,
  ]
  group.rows.forEach((r, idx) => {
    lines.push(`${idx + 1}. ${r.bill_date} | ${r.item_name}${r.lorry_no ? ` | Lorry: ${r.lorry_no}` : ''}`)
    lines.push(`   • Qty: ${r.qty.toFixed(3)} MT | Invoice: ${r.bill_rate === null ? '—' : `₹${r.bill_rate}`} | Agreed: ${r.sauda_rate === null ? NOT_RATED : `₹${r.sauda_rate}`}`)
    if (r.difference === null || r.total_amount === null || r.balance_amount === null) {
      lines.push(`   • Paid: ${inr(r.paid_amount)} [${r.payment_status.toUpperCase()}]`)
      return
    }
    lines.push(`   • Diff: ${r.difference >= 0 ? '+' : ''}₹${r.difference}/unit | Amount: ${inr(r.total_amount)}`)
    lines.push(`   • Paid: ${inr(r.paid_amount)} | Balance: ${inr(r.balance_amount)} [${r.payment_status.toUpperCase()}]`)
  })
  const total = (n: number) => (group.unratedCount === group.rows.length ? NOT_RATED : inr(n))
  lines.push(`─────────────────────────`)
  lines.push(`⚖️ *Total Tonnage:* ${group.totalQty.toFixed(3)} MT`)
  lines.push(`💰 *Total Payable:* ${total(group.totalPayable)}`)
  lines.push(`💵 *Total Paid:* ${total(group.totalPaid)}`)
  lines.push(`⚠️ *Net Outstanding Balance:* ${total(group.netBalance)}`)
  if (group.unratedCount > 0) lines.push(`ℹ️ ${excludedNote(group.unratedCount)} of the amounts above`)
  lines.push(`─────────────────────────`)
  lines.push(`_Computerized statement issued by BRS Steel Mart._`)
  return lines
}

export const dealExportRows = (rows: Deal[]) =>
  rows.map((r) => ({
    'Bill Date': r.bill_date,
    'Party Name': r.party_name,
    'Party Code': r.party_code || '',
    Item: r.item_name,
    'HSN Code': r.hsn_code || '7204',
    'Lorry no.': r.lorry_no || '',
    'Quantity (MT)': r.qty.toFixed(3),
    'Invoice rate (INR)': r.bill_rate ?? '—',
    'Agreed rate (INR)': r.sauda_rate ?? NOT_RATED,
    'Difference (INR)': r.difference ?? NOT_RATED,
    'Total Amount (INR)': r.total_amount ?? NOT_RATED,
    'Paid Amount (INR)': r.paid_amount,
    'Balance (INR)': r.balance_amount ?? NOT_RATED,
    Status: r.payment_status.toUpperCase(),
    'Payment Mode': r.payment_mode || '',
    'Reference / UTR': r.payment_reference || '',
  }))
