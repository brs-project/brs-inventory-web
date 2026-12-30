/** Supplier and transporter money. Every function here refuses anyone but Admin, in the database. */
import { databaseError } from '@lib/databaseError'
import type { AgeBucket, BillTypeChoice, FreightBasis, FreightPayer, SupplierAging, SupplierLedger, SupplierRow, SupplierSort, TransportSummary, TripDirection, TripLedger } from '../types/payables'
import { supabase } from './supabaseClient'

export type PayeeKind = 'supplier' | 'transporter'

interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  // These functions are newer than the generated types.
  const { data, error } = await (supabase as unknown as RpcClient).rpc(fn, args)
  if (error) {
    if (error.code === 'PGRST202') throw new Error('This page needs a database update that has not been run yet.')
    if (error.code === '42501') throw new Error('You do not have access to this.')
    throw databaseError({ ...error, message: error.message.replace(/^[A-Z_]+: /, '') })
  }
  return data as T
}

export interface SupplierQuery { asOn: string; gradeId: string | null; billType: BillTypeChoice | null; bucket: AgeBucket | null; onlyOpen: boolean; search: string; sort: SupplierSort; desc: boolean }

export const fetchSupplierAging = (q: SupplierQuery, limit: number, offset: number) =>
  call<SupplierAging>('get_supplier_aging', {
    p_as_on: q.asOn, p_party_id: null, p_grade_id: q.gradeId, p_bill_type: q.billType, p_bucket: q.bucket, p_only_open: q.onlyOpen,
    p_search: q.search || null, p_sort: q.sort, p_desc: q.desc, p_limit: limit, p_offset: offset,
  })

/** Every supplier for the filters, for the export. */
export async function fetchAllSupplierRows(q: SupplierQuery): Promise<SupplierRow[]> {
  const all: SupplierRow[] = []
  for (;;) {
    const { rows } = await fetchSupplierAging(q, 1000, all.length)
    all.push(...rows)
    if (rows.length < 1000) return all
  }
}

export const fetchSupplierLedger = (partyId: string, from: string | null, to: string | null) =>
  call<SupplierLedger>('get_supplier_ledger', { p_party_id: partyId, p_from: from, p_to: to })

export interface TransportQuery { from: string | null; to: string; direction: TripDirection | null; status: 'PENDING' | 'PART' | 'PAID' | null; search: string }

export const fetchTransportSummary = (q: TransportQuery) =>
  call<TransportSummary>('get_transport_payment_summary', { p_from: q.from, p_to: q.to, p_transporter_id: null, p_direction: q.direction, p_status: q.status, p_search: q.search || null })

/** transporterId null: the trips that still need a transporter or freight. */
export const fetchTripLedger = (transporterId: string | null, from: string | null, to: string | null) =>
  call<TripLedger>('get_transport_trip_ledger', { p_transporter_id: transporterId, p_from: from, p_to: to })

export interface FreightInput { payer: FreightPayer; basis: FreightBasis; rate: number; hamali: number; weighment: number; advance: number; note: string }

export async function saveTripFreight(tripId: string, f: FreightInput): Promise<void> {
  const ours = f.payer === 'US'
  await call('save_trip_freight', {
    p_trip_id: tripId, p_payer: f.payer, p_basis: ours ? f.basis : null, p_rate: ours ? f.rate : null, p_hamali: ours ? f.hamali : 0,
    p_weighment: ours ? f.weighment : 0, p_advance: ours ? f.advance : 0, p_note: f.note.trim() || null,
  })
}

export async function removeTripFreight(freightId: string, reason: string): Promise<void> {
  await call('remove_trip_freight', { p_freight_id: freightId, p_reason: reason.trim() })
}

/** The note is not part of the report, so the form reads it: saving without it would clear it. */
export async function fetchFreightNote(freightId: string): Promise<string> {
  const { data, error } = await supabase.from('trip_freight' as 'transporters').select('note' as 'name').eq('id', freightId).single()
  if (error) throw databaseError(error)
  return (data as unknown as { note: string | null }).note ?? ''
}

export interface PaymentInput { amount: number; paidOn: string; mode: string; utr: string; note: string; itemIds: string[]; requestId: string }

/** `requestId` belongs to one open form: the database accepts it once, so sending it again cannot pay twice. */
export async function recordPayeePayment(kind: PayeeKind, payeeId: string, p: PaymentInput): Promise<void> {
  const common = { p_amount: p.amount, p_paid_on: p.paidOn, p_mode: p.mode, p_utr: p.utr.trim() || null, p_note: p.note.trim() || null, p_request_id: p.requestId }
  if (kind === 'supplier') await call('record_supplier_payment', { p_party_id: payeeId, p_bill_ids: p.itemIds, ...common })
  else await call('record_transporter_payment', { p_transporter_id: payeeId, p_freight_ids: p.itemIds, ...common })
}

export async function reversePayeePayment(kind: PayeeKind, paymentId: string, reason: string, requestId: string): Promise<void> {
  await call(kind === 'supplier' ? 'reverse_supplier_payment' : 'reverse_transporter_payment', { p_payment_id: paymentId, p_reason: reason.trim(), p_request_id: requestId })
}

export interface Payee { id: string; name: string; sub: string }

/** Suppliers to choose from. A party that is only a buyer is left out, and the database refuses it too. */
export async function fetchPayees(kind: PayeeKind): Promise<Payee[]> {
  if (kind === 'transporter') {
    const { data, error } = await supabase.from('transporters').select('id, name, city').order('name')
    if (error) throw databaseError(error)
    return (data ?? []).map((t) => ({ id: t.id, name: t.name, sub: t.city ?? '' }))
  }
  const { data, error } = await supabase.from('parties').select('id, code, name, city, types').order('name')
  if (error) throw databaseError(error)
  return (data ?? [])
    .filter((p) => {
      const types = ((p.types as string[] | null) ?? []).map((t) => t.toLowerCase())
      return types.some((t) => t === 'supplier' || t === 'seller') || !types.some((t) => t === 'customer' || t === 'buyer')
    })
    .map((p) => ({ id: p.id, name: p.name, sub: [p.code, p.city].filter(Boolean).join(' · ') }))
}

export async function fetchGrades(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase.from('quality_grades').select('id, name').order('name')
  if (error) throw databaseError(error)
  return data ?? []
}
