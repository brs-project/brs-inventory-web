/** Periods, wording and report links for the Director Overview. The sums are done in the database. */
import { formatISTDate } from './dateUtils'
import { pastDate } from './payables'
import type { AttentionKey, CheckKey, TypeSplit } from '../types/directorOverview'

export type PeriodKind = 'today' | 'week' | 'mtd' | 'last' | 'fy'
export interface Period { kind: PeriodKind | 'custom'; from: string; to: string }
export const PERIODS: { kind: PeriodKind; label: string }[] = [
  { kind: 'today', label: 'Today' }, { kind: 'week', label: 'This week' }, { kind: 'mtd', label: 'This month' }, { kind: 'last', label: 'Last month' }, { kind: 'fy', label: 'Financial year' },
]

/** Works on calendar days only ("2026-12-30"), so the computer's own time zone never moves a date. */
export function periodRange(kind: PeriodKind, today: string): { from: string; to: string } {
  const [y, m, d] = today.split('-').map(Number)
  const day = (yy: number, mm: number, dd: number) => new Date(Date.UTC(yy, mm - 1, dd)).toISOString().slice(0, 10)
  switch (kind) {
    case 'today': return { from: today, to: today }
    case 'week': return { from: day(y, m, d - ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7)), to: today }   // from Monday
    case 'mtd': return { from: day(y, m, 1), to: today }
    case 'last': return { from: day(y, m - 1, 1), to: day(y, m, 0) }
    case 'fy': return { from: day(m >= 4 ? y : y - 1, 4, 1), to: today }   // 1 April
  }
}

/** Reads the page address. Anything broken falls back to this month. */
export function periodFromAddress(get: (key: string) => string | null, today: string): Period {
  const kind = get('period')
  if (kind === 'custom') {
    const from = pastDate(get('from'))
    const to = pastDate(get('to'))
    if (from && to && from <= to) return { kind, from, to }
  }
  const known = PERIODS.find((p) => p.kind === kind)?.kind ?? 'mtd'
  return { kind: known, ...periodRange(known, today) }
}

const link = (path: string, params: Record<string, string>) => `/reports/${path}?${new URLSearchParams(params)}`
export const varianceLink = (from: string, to: string, extra: Record<string, string> = {}) => link('rate-diff-qty', { from, to, ...extra })
export const supplierLink = (params: Record<string, string>) => link('supplier-ledger', params)
export const transportLink = (params: Record<string, string>) => link('transport-payments', params)

/** The attention list covers bills of any age. That report needs a first date, so this is one before any bill. */
const ALWAYS = '2000-01-01'

export function attentionLink(key: AttentionKey, to: string): string {
  switch (key) {
    case 'OVERDUE': return supplierLink({ asOn: to, bucket: '30+' })
    case 'DIFF_TO_PAY': return varianceLink(ALWAYS, to, { status: 'Pending', sort: 'variance_amount' })
    case 'DIFF_TO_RECOVER': return varianceLink(ALWAYS, to, { status: 'Pending', sort: 'variance_amount', dir: 'asc' })
    case 'NO_AGREED_RATE': return supplierLink({ asOn: to })
    case 'MISMATCH': case 'NO_CONTRACT': return varianceLink(ALWAYS, to, { contract: key })
    case 'TYPE_NOT_SET': return varianceLink(ALWAYS, to, { type: 'NOT_SET' })
    case 'TRIP_NO_FREIGHT': case 'TRIP_NO_TRANSPORTER': return transportLink({ to, view: 'missing' })
    case 'STOCK': return '/reports/stock-reconciliation?only=check'
  }
}

/** title: the row. clear: how it is named when there is none. what: what the amount means. */
export const ATTENTION: Record<AttentionKey, { title: string; clear: string; what: string }> = {
  OVERDUE: { title: 'Over 30 days unpaid', clear: 'overdue bills', what: 'Still to pay at the agreed rate' },
  DIFF_TO_PAY: { title: 'Rate difference to pay', clear: 'rate difference to pay', what: 'Under-billed. Opens all pending bills, these first' },
  DIFF_TO_RECOVER: { title: 'Over-billed, not yet recovered', clear: 'over-billed amounts', what: 'Suppliers owe us this. Opens all pending bills, these first' },
  NO_AGREED_RATE: { title: 'Bills without an agreed rate', clear: 'bills without an agreed rate', what: 'Invoice value. Not in Net Supplier Payable' },
  MISMATCH: { title: 'Rate differs from the contract', clear: 'contract mismatches', what: 'Value of these bills' },
  NO_CONTRACT: { title: 'Bills with no contract', clear: 'bills with no contract', what: 'Value of these bills' },
  TYPE_NOT_SET: { title: 'Bill type not set', clear: 'bill types not set', what: 'Value of these bills' },
  TRIP_NO_FREIGHT: { title: 'Trips without freight', clear: 'trips without freight', what: 'Freight has not been entered' },
  TRIP_NO_TRANSPORTER: { title: 'Trips without a transporter', clear: 'trips without a transporter', what: 'Freight owed, but to nobody yet' },
  STOCK: { title: 'Stock grades to check', clear: 'stock differences', what: 'Different from the working, or below zero' },
}

/** With the ledger SQL in the database, bills with no agreed rate are owed at the invoice rate. */
export const attentionWhat = (key: AttentionKey, invoiceRates: boolean): string =>
  !invoiceRates ? ATTENTION[key].what : key === 'OVERDUE' ? 'Still to pay' : key === 'NO_AGREED_RATE' ? 'Invoice value. Counted in Net Supplier Payable at invoice rate' : ATTENTION[key].what

export const CHECKS: Record<CheckKey, { title: string; left: string; right: string; why: string; unit: 'MT' | '₹' }> = {
  STOCK: { title: 'Yard stock = sum of the grades', left: 'Worked out from entries', right: 'Stock the app keeps', why: 'Checked grade by grade, so two differences cannot hide each other. Always as of now.', unit: 'MT' },
  PAYABLE_AGING: { title: 'Age groups = net payable', left: 'Sum of the three age groups', right: 'Net payable', why: 'Every unpaid bill must fall in exactly one age group.', unit: '₹' },
  SUPPLIER_LEDGER: { title: 'Supplier ledger = bills less payments', left: 'Ledger: payable less advance', right: 'Bills less payments, added up again', why: 'A bill or payment is missing from the ledger, or counted twice.', unit: '₹' },
  TRANSPORT_LEDGER: { title: 'Transporter ledger = trips less payments', left: 'Ledger: pending less extra paid', right: 'Trips less payments, added up again', why: 'A trip or payment is missing from the ledger, or counted twice.', unit: '₹' },
}
export const checkLink = (key: CheckKey, to: string): string =>
  key === 'STOCK' ? '/reports/stock-reconciliation' : key === 'TRANSPORT_LEDGER' ? transportLink({ to }) : supplierLink({ asOn: to })

export const TYPE_LABEL: Record<TypeSplit['type'], string> = { C: 'C: Bill', NC: 'NC: Without bill', NOT_SET: 'Not set' }

/** "Dec 2026" */
export const monthLabel = (ymd: string): string => formatISTDate(ymd).slice(3)

/** For the chart's scale only: "₹5L", "₹1.2Cr". Exact amounts are in the tooltip and the table. */
export function shortRupees(n: number): string {
  const a = Math.abs(n)
  const [by, unit] = a >= 1e7 ? [1e7, 'Cr'] : a >= 1e5 ? [1e5, 'L'] : a >= 1e3 ? [1e3, 'K'] : [1, '']
  return `${n < 0 ? '−' : ''}₹${Number((a / by).toFixed(1))}${unit}`
}
