/** Rate difference report: totals and exports. Deals with no agreed rate stay in the deal count and weight, never in money or averages. */
import { formatISTDate } from './dateUtils'
import type { RateDifferenceDetailRow } from '@/services/reportService'
import { NOT_RATED, excludedNote, toBalance } from './agreedRate'

type Deal = RateDifferenceDetailRow
const GRADE_FALLBACK = 'Scrap Material'
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export const isHighDiff = (r: Deal): boolean => r.difference !== null && (r.is_high_diff || Math.abs(r.difference) >= 1000)

/** What is left to pay and to receive, and what was paid and received. Money in and money out are never netted. */
export interface MoneyTotals { toPay: number; toReceive: number; paid: number; received: number }

const noMoney = (): MoneyTotals => ({ toPay: 0, toReceive: 0, paid: 0, received: 0 })
const sum = (a: number, b: number) => Math.round((a + b) * 100) / 100

function addMoney(t: MoneyTotals, r: Deal): void {
  if (r.total_amount === null) return
  const { left, direction } = toBalance(r.total_amount, r.paid_amount)
  if (direction === 'PAY') {
    t.toPay = sum(t.toPay, left)
    t.paid = sum(t.paid, r.paid_amount)
  } else {
    t.toReceive = sum(t.toReceive, left)
    t.received = sum(t.received, r.paid_amount)
  }
}

/** Most to pay first, then most to receive. */
const byMoneyLeft = (a: MoneyTotals, b: MoneyTotals) => b.toPay - a.toPay || b.toReceive - a.toReceive

export function summarizeDeals(rows: Deal[]) {
  const money = noMoney()
  let totalQty = 0
  let ratedQty = 0
  let totalDiff = 0
  let highDiffCount = 0
  let unratedCount = 0
  for (const r of rows) {
    totalQty += r.qty
    if (r.total_amount === null) {
      unratedCount++
      continue
    }
    ratedQty += r.qty
    totalDiff += r.total_amount
    addMoney(money, r)
    if (isHighDiff(r)) highDiffCount++
  }
  return {
    totalQty,
    ...money,
    weightedAvgDiff: ratedQty > 0 ? totalDiff / (ratedQty * 1000) : null,
    highDiffCount,
    unratedCount,
  }
}

export interface PartyDealGroup extends MoneyTotals {
  partyId: string
  partyName: string
  partyCode?: string
  partyPhone?: string
  rows: Deal[]
  totalDeals: number
  totalQty: number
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
        rows: [], totalDeals: 0, totalQty: 0, ...noMoney(), unratedCount: 0,
      }
      map.set(pid, g)
    }
    g.rows.push(r)
    g.totalDeals += 1
    g.totalQty += r.qty
    if (r.total_amount === null) g.unratedCount += 1
    addMoney(g, r)
  }
  return Array.from(map.values()).sort(byMoneyLeft)
}

export function summarizeDealsByItem(rows: Deal[]) {
  const map = new Map<string, MoneyTotals & {
    itemName: string; hsnCode: string; totalDeals: number; totalQty: number; ratedQty: number; invoicedQty: number
    sumBillAmount: number; sumSaudaAmount: number; totalDiffAmount: number; unratedCount: number
  }>()
  for (const r of rows) {
    const key = r.item_name || GRADE_FALLBACK
    let e = map.get(key)
    if (!e) {
      e = { itemName: key, hsnCode: r.hsn_code || '7204', totalDeals: 0, totalQty: 0, ratedQty: 0, invoicedQty: 0, sumBillAmount: 0, sumSaudaAmount: 0, totalDiffAmount: 0, unratedCount: 0, ...noMoney() }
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
    addMoney(e, r)
  }
  return Array.from(map.values())
    .map((e) => ({
      ...e,
      avgBillRate: e.invoicedQty > 0 ? e.sumBillAmount / e.invoicedQty : null,
      weightedAvgSaudaRate: e.ratedQty > 0 ? e.sumSaudaAmount / e.ratedQty : null,
      weightedAvgDiff: e.ratedQty > 0 ? e.totalDiffAmount / (e.ratedQty * 1000) : null,
    }))
    .sort(byMoneyLeft)
}

/** One matrix cell or total. `rated` is how many of its deals have an agreed rate; with none, the amounts are unknown, not 0. */
export interface MatrixCell extends MoneyTotals { qty: number; rated: number }

const newCell = (): MatrixCell => ({ ...noMoney(), qty: 0, rated: 0 })

export function buildPartyItemMatrix(rows: Deal[]) {
  const distinctItems = Array.from(new Set(rows.map((r) => r.item_name || GRADE_FALLBACK))).sort()
  const parties = new Map<string, { partyName: string; items: Record<string, MatrixCell>; total: MatrixCell }>()
  const columnTotals: Record<string, MatrixCell> = {}
  for (const item of distinctItems) columnTotals[item] = newCell()
  const grand = newCell()

  for (const r of rows) {
    const item = r.item_name || GRADE_FALLBACK
    let p = parties.get(r.party_name)
    if (!p) {
      p = { partyName: r.party_name, items: {}, total: newCell() }
      parties.set(r.party_name, p)
    }
    for (const cell of [(p.items[item] ??= newCell()), columnTotals[item], p.total, grand]) {
      cell.qty += r.qty
      if (r.total_amount !== null) cell.rated += 1
      addMoney(cell, r)
    }
  }
  return {
    distinctItems,
    rows: Array.from(parties.values()).sort((a, b) => byMoneyLeft(a.total, b.total)),
    columnTotals,
    grand,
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
    `📅 *Period:* ${formatISTDate(dateFrom, dateFrom)} to ${formatISTDate(dateTo, dateTo)}`,
    `─────────────────────────`,
    `📦 *TRANSACTION BREAKDOWN:*`,
  ]
  group.rows.forEach((r, idx) => {
    lines.push(`${idx + 1}. ${formatISTDate(r.bill_date)} | ${r.item_name}${r.lorry_no ? ` | Lorry: ${r.lorry_no}` : ''}`)
    lines.push(`   • Qty: ${r.qty.toFixed(3)} MT | Invoice: ${r.bill_rate === null ? '—' : `₹${r.bill_rate.toFixed(2)}`} | Agreed: ${r.sauda_rate === null ? NOT_RATED : `₹${r.sauda_rate.toFixed(2)}`}`)
    if (r.difference === null || r.total_amount === null || r.balance_amount === null) {
      lines.push(`   • Paid: ${inr(r.paid_amount)} [${r.payment_status.toUpperCase()}]`)
      return
    }
    lines.push(`   • Diff: ${r.difference >= 0 ? '+' : ''}₹${r.difference.toFixed(2)}/unit | Amount: ${inr(r.total_amount)}`)
    const { left, direction } = toBalance(r.total_amount, r.paid_amount)
    lines.push(`   • ${direction === 'PAY' ? 'Paid' : 'Received'}: ${inr(r.paid_amount)} | ${direction === 'PAY' ? 'To pay' : 'To receive'}: ${inr(left)} [${r.payment_status.toUpperCase()}]`)
  })
  const total = (n: number) => (group.unratedCount === group.rows.length ? NOT_RATED : inr(n))
  lines.push(`─────────────────────────`)
  lines.push(`⚖️ *Total Tonnage:* ${group.totalQty.toFixed(3)} MT`)
  lines.push(`💵 *Paid:* ${total(group.paid)}`)
  lines.push(`💵 *Received:* ${total(group.received)}`)
  lines.push(`💰 *To pay (BRS pays you):* ${total(group.toPay)}`)
  lines.push(`💰 *To receive (you pay BRS):* ${total(group.toReceive)}`)
  if (group.unratedCount > 0) lines.push(`ℹ️ ${excludedNote(group.unratedCount)} of the amounts above`)
  lines.push(`─────────────────────────`)
  lines.push(`_Computerized statement issued by BRS Steel Mart._`)
  return lines
}

export const dealExportRows = (rows: Deal[]) =>
  rows.map((r) => ({
    'Bill Date': formatISTDate(r.bill_date),
    'Party Name': r.party_name,
    'Party Code': r.party_code || '',
    Item: r.item_name,
    'HSN Code': r.hsn_code || '7204',
    'Lorry no.': r.lorry_no || '',
    'Quantity (MT)': r.qty.toFixed(3),
    'Invoice rate (INR)': r.bill_rate?.toFixed(2) ?? '—',
    'Agreed rate (INR)': r.sauda_rate?.toFixed(2) ?? NOT_RATED,
    'Difference (INR)': r.difference?.toFixed(2) ?? NOT_RATED,
    'Total Amount (INR)': r.total_amount?.toFixed(2) ?? NOT_RATED,
    'Paid Amount (INR)': r.paid_amount.toFixed(2),
    'Balance (INR)': r.balance_amount?.toFixed(2) ?? NOT_RATED,
    Status: r.payment_status.toUpperCase(),
    'Payment Mode': r.payment_mode || '',
    'Reference / UTR': r.payment_reference || '',
  }))
