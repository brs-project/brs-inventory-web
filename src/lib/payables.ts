/** Wording, number formats and export rows for Supplier Ledger and Transport Payments. The sums are done in the database. */
import { getISTTodayDateString } from './dateUtils'
import { BILL_TYPE_REASON_LABEL } from './rateVariance'
import type { FreightBasis, LedgerEntry, LedgerKind, MoveReason, SupplierLedger, SupplierRow, TransporterRow, TripRow, TripState } from '../types/payables'

const two = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const three = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
export const NOT_AVAILABLE = 'Not available'

export const rupees = (n: number): string => `${n < 0 ? '−' : ''}₹${two.format(Math.abs(n))}`
export const plain2 = (n: number): string => two.format(n)
export const tonnes = (n: number): string => three.format(n)
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100

/**
 * Once the ledger SQL is in the database, a bill with no agreed rate is owed at its invoice rate, and only a bill with neither
 * rate has no amount (no_rate). Before that no_rate is not sent, and every bill with no agreed rate is left out.
 */
interface RateGaps { no_agreed_rate: number; no_rate?: number }
export const usesInvoiceRate = (r: RateGaps): boolean => r.no_rate !== undefined
/** No bill here has an amount: what is owed is not known, so it is never shown as 0. */
export const owedUnknown = (r: RateGaps & { bills: number }): boolean => r.bills > 0 && (r.no_rate ?? r.no_agreed_rate) === r.bills
export const unknownWhy = (r: RateGaps): string => (usesInvoiceRate(r) ? 'No agreed or invoice rate' : 'No agreed rate')
/** "at invoice rate" beside an amount, with the part when it is not all of it. Empty when none of it is. */
export const atInvoiceText = (part: number | undefined, whole: number): string => (!part ? '' : part === whole ? 'at invoice rate' : `${rupees(part)} at invoice rate`)
export const noRateText = (n: number): string => `${count(n, 'bill')} with no rate yet, not included`

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Values from the page address. Anything broken is ignored, so a bad link never breaks the page. */
export const uuidOrNull = (v: string | null): string | null => (v && UUID.test(v) ? v : null)
export const oneOf = <T extends string>(v: string | null, allowed: readonly T[]): T | null => allowed.find((a) => a === v) ?? null
export const pastDate = (v: string | null): string | null => {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v > getISTTodayDateString()) return null
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : null
}

export const KIND_LABEL: Record<LedgerKind, string> = {
  BILL: 'Bill',
  PAYMENT: 'Payment',
  REVERSAL: 'Payment reversed',
  DIFF_PAID: 'Rate difference paid',
  DIFF_RECEIVED: 'Rate difference received',
  DIFF_REVERSAL: 'Rate difference reversed',
  DIFF_EARLIER: 'Rate difference settled earlier (no details)',
}
export const MOVE_REASON: Record<MoveReason, string> = {
  AGREED_RATE: 'The agreed rate was entered later and is less than what was paid',
  RATE_REMOVED: 'The bill no longer has a rate',
  DIFF_PAID: 'The rate difference on this bill was also settled',
  BILL_CHANGED: 'The weight or rate of this bill was changed',
  BILL_DELETED: 'The bill was deleted',
  OTHER_SUPPLIER: 'The bill was changed to another supplier',
  PAID_MORE: 'The payment was more than the chosen bills needed',
  NO_BILL: 'No bill was chosen for this payment',
}
export const STATE_LABEL: Record<TripState, string> = {
  NO_FREIGHT: 'No freight entered',
  NOT_OURS: 'Not paid by us',
  NO_TRANSPORTER: 'No transporter',
  PENDING: 'Pending',
  PART: 'Part paid',
  PAID: 'Paid',
}
export const tripStateText = (t: TripRow): string => (t.payer === 'SUPPLIER' ? 'Supplier pays' : t.payer === 'CUSTOMER' ? 'Customer pays' : STATE_LABEL[t.state])
export const basisText = (b: FreightBasis): string => (b === 'PER_MT' ? 'per MT' : 'per trip')
export const typeText = (e: Pick<LedgerEntry, 'bill_type' | 'bill_type_reason'>): string =>
  e.bill_type ?? (e.bill_type_reason ? `Not set (${BILL_TYPE_REASON_LABEL[e.bill_type_reason]})` : 'Not set')

/** Same sum as the database, to show the total while typing. */
export function freightFigures(f: { basis: FreightBasis; rate: number; hamali: number; weighment: number; advance: number }, mt: number): { freight: number; owed: number } {
  // Whole paise x whole kg, so a half paisa rounds up as it does in the database.
  const freight = f.basis === 'PER_MT' ? Math.round((Math.round(f.rate * 100) * Math.round(mt * 1000)) / 1000) / 100 : round2(f.rate)
  return { freight, owed: round2(freight + f.hamali + f.weighment - f.advance) }
}

type Cell = string | number
export type CsvRow = Record<string, Cell>
const known = (n: number | null | undefined): Cell => n ?? NOT_AVAILABLE

export const SUPPLIER_CSV = [
  ['supplier', 'Supplier'], ['code', 'Code'], ['city', 'City'], ['bills', 'Bills'], ['mt', 'MT'], ['c_mt', 'C MT'], ['nc_mt', 'NC MT'], ['not_set_mt', 'Not set MT'], ['invoice', 'Invoice value (₹)'],
  ['agreed', 'Agreed value (₹)'], ['diff_to_pay', 'Rate diff to pay (₹)'], ['diff_to_recover', 'Rate diff to recover (₹)'], ['paid', 'Paid (₹)'], ['diff_paid', 'Rate diff paid (₹)'], ['diff_received', 'Rate diff received (₹)'],
  ['net_payable', 'Net payable (₹)'], ['at_invoice', 'Net payable, part at invoice rate (₹)'], ['advance', 'Advance (₹)'], ['to_15', '0-15 days (₹)'], ['at_invoice_15', '0-15 days, part at invoice rate (₹)'],
  ['to_30', '16-30 days (₹)'], ['at_invoice_30', '16-30 days, part at invoice rate (₹)'], ['over_30', 'Over 30 days (₹)'], ['at_invoice_over_30', 'Over 30 days, part at invoice rate (₹)'], ['oldest_days', 'Oldest unpaid bill (days)'],
  ['no_agreed_rate', 'Bills without an agreed rate'], ['no_invoice_rate', 'Bills without an invoice rate'],
].map(([key, label]) => ({ key, label }))

export const supplierCsv = (rows: SupplierRow[]): CsvRow[] =>
  rows.map((r) => {
    const unknown = owedUnknown(r)
    const owed = (n: number): Cell => (unknown ? NOT_AVAILABLE : n)
    const part = (n: number | undefined): Cell => (n === undefined ? '' : owed(n))
    return {
      supplier: r.party_name, code: r.code ?? '', city: r.city ?? '', bills: r.bills, mt: r.mt, c_mt: r.c_mt, nc_mt: r.nc_mt, not_set_mt: r.not_set_mt,
      invoice: r.bills === 0 ? 0 : known(r.invoice_value), agreed: r.bills === 0 ? 0 : known(r.agreed_value), diff_to_pay: r.diff_to_pay, diff_to_recover: r.diff_to_recover, paid: r.paid,
      diff_paid: r.diff_paid, diff_received: r.diff_received, net_payable: owed(r.open_balance), at_invoice: part(r.at_invoice), advance: r.advance ?? '',
      to_15: owed(r.to_15), at_invoice_15: part(r.at_invoice_15), to_30: owed(r.to_30), at_invoice_30: part(r.at_invoice_30), over_30: owed(r.over_30), at_invoice_over_30: part(r.at_invoice_over_30),
      oldest_days: r.oldest_days ?? '', no_agreed_rate: r.no_agreed_rate, no_invoice_rate: r.no_invoice_rate,
    }
  })

export const SUPPLIER_LEDGER_CSV = [
  ['date', 'Date'], ['entry', 'Entry'], ['lorry', 'Lorry No.'], ['grade', 'Grade'], ['bill_type', 'Type'], ['mt', 'MT'], ['agreed_rate', 'Agreed rate (₹/kg)'], ['bill_rate', 'Invoice rate (₹/kg)'], ['invoice', 'Invoice value (₹)'],
  ['diff', 'Rate difference (₹)'], ['adds', 'Adds (₹)'], ['reduces', 'Reduces (₹)'], ['balance', 'Balance (₹)'], ['due', 'Due on this bill (₹)'], ['rate_used', 'Rate used'], ['mode', 'Mode'], ['utr', 'UTR / Cheque No.'], ['note', 'Note'],
].map(([key, label]) => ({ key, label }))

/** A bill with no agreed rate that has an amount: it is owed at the invoice rate. */
export const isAtInvoiceRate = (e: LedgerEntry): boolean => e.kind === 'BILL' && e.agreed_rate == null && e.change !== null

/** One supplier's ledger where no bill has an amount: what is owed is unknown, not 0. The opening balance is too, when such a bill is older than the first date. */
export function ledgerUnknown(l: SupplierLedger): { owed: boolean; opening: boolean } {
  const noRate = l.no_rate ?? l.no_agreed_rate
  const bills = l.entries.filter((e) => e.kind === 'BILL')
  const owed = noRate > 0 && l.opening === 0 && bills.every((e) => e.change === null)
  return { owed, opening: owed && noRate > bills.length }
}

const EMPTY_LEDGER: CsvRow = Object.fromEntries(SUPPLIER_LEDGER_CSV.map((c) => [c.key, '']))

export function supplierLedgerCsv(l: SupplierLedger): CsvRow[] {
  const unknown = ledgerUnknown(l)
  return [
    { ...EMPTY_LEDGER, date: l.from ?? '', entry: 'Opening balance', balance: unknown.opening ? NOT_AVAILABLE : l.opening },
    ...l.entries.map((e): CsvRow => {
      const bill = e.kind === 'BILL'
      return {
        ...EMPTY_LEDGER, date: e.date, entry: KIND_LABEL[e.kind] + (e.reversed ? ' (reversed)' : ''), lorry: e.lorry_no ?? '', grade: e.grade ?? '', bill_type: e.bill_id ? typeText(e) : '',
        ...(bill ? { mt: known(e.mt), agreed_rate: known(e.agreed_rate), bill_rate: known(e.bill_rate), invoice: known(e.invoice_value), diff: known(e.diff_value), due: known(e.open_balance), rate_used: isAtInvoiceRate(e) ? 'Invoice rate' : e.change === null ? NOT_AVAILABLE : 'Agreed rate' } : {}),
        adds: e.change === null ? NOT_AVAILABLE : e.change > 0 ? e.change : '', reduces: e.change !== null && e.change < 0 ? -e.change : '', balance: unknown.owed ? NOT_AVAILABLE : e.balance,
        mode: e.payment_mode ?? '', utr: e.utr ?? '', note: e.note ?? '',
      }
    }),
    { ...EMPTY_LEDGER, date: l.to, entry: 'Closing balance', balance: unknown.owed ? NOT_AVAILABLE : l.closing },
  ]
}

export const TRANSPORT_CSV = [
  ['transporter', 'Transporter'], ['trips', 'Trips'], ['mt', 'MT'], ['avg', 'Average freight (₹/MT)'], ['freight', 'Freight (₹)'], ['hamali', 'Hamali (₹)'], ['weighment', 'Weighment (₹)'], ['advance', 'Trip advance (₹)'],
  ['paid', 'Paid (₹)'], ['pending', 'Pending (₹)'], ['older', 'Pending from before (₹)'], ['extra', 'Paid beyond trips (₹)'], ['to_15', '0-15 days (₹)'], ['to_30', '16-30 days (₹)'], ['over_30', 'Over 30 days (₹)'], ['oldest_days', 'Oldest unpaid trip (days)'],
].map(([key, label]) => ({ key, label }))

const EMPTY_TRANSPORT: CsvRow = Object.fromEntries(TRANSPORT_CSV.map((c) => [c.key, '']))

/** The last lines carry the trips that belong to no transporter, so the export never drops them. */
export const transportCsv = (s: { rows: TransporterRow[]; unassigned: { trips: number; mt: number; open_balance: number }; missing: { trips: number; mt: number }; not_ours: { trips: number; mt: number } }): CsvRow[] => [
  ...s.rows.map((r) => ({
    transporter: r.transporter, trips: r.trips, mt: r.mt, avg: r.avg_per_mt ?? NOT_AVAILABLE, freight: r.freight, hamali: r.hamali, weighment: r.weighment, advance: r.trip_advance, paid: r.paid, pending: r.open_balance,
    older: r.older_open, extra: r.extra_paid ?? '', to_15: r.to_15, to_30: r.to_30, over_30: r.over_30, oldest_days: r.oldest_days ?? '',
  })),
  { ...EMPTY_TRANSPORT, transporter: 'No transporter', trips: s.unassigned.trips, mt: s.unassigned.mt, pending: s.unassigned.open_balance },
  { ...EMPTY_TRANSPORT, transporter: 'No freight entered (may include trips with a transporter)', trips: s.missing.trips, mt: s.missing.mt, pending: NOT_AVAILABLE },
  { ...EMPTY_TRANSPORT, transporter: 'Freight paid by supplier or customer', trips: s.not_ours.trips, mt: s.not_ours.mt },
]

export const TRIP_CSV = [
  ['date', 'Date'], ['direction', 'Direction'], ['lorry', 'Lorry No.'], ['party', 'Party'], ['grade', 'Grade'], ['mt', 'MT'], ['basis', 'Basis'], ['rate', 'Rate (₹)'], ['freight', 'Freight (₹)'], ['hamali', 'Hamali (₹)'],
  ['weighment', 'Weighment (₹)'], ['advance', 'Advance (₹)'], ['paid', 'Paid (₹)'], ['balance', 'Balance (₹)'], ['status', 'Status'],
].map(([key, label]) => ({ key, label }))

export const tripCsv = (trips: TripRow[]): CsvRow[] =>
  trips.map((t) => {
    const money = (n: number | null): Cell => (t.payer === 'US' ? known(n) : t.payer === null ? NOT_AVAILABLE : '')
    return {
      date: t.date, direction: t.direction, lorry: t.lorry_no ?? '', party: t.party ?? '', grade: t.grade ?? '', mt: t.mt, basis: t.basis ? basisText(t.basis) : '', rate: money(t.rate), freight: money(t.freight),
      hamali: money(t.hamali), weighment: money(t.weighment), advance: money(t.advance), paid: money(t.paid), balance: money(t.open_balance), status: tripStateText(t),
    }
  })
