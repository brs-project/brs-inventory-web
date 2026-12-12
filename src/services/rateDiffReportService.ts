import { supabase } from './supabaseClient'
import { billTypeKey, type BillType, type RawBillRow, type SlabLite } from '@lib/rateDiffReport'

export interface PartyLite {
  id: string
  code: string
  name: string
  city: string
}

export interface GradeLite {
  id: string
  name: string
}

export interface RateDiffReportData {
  rows: RawBillRow[]
  slabs: SlabLite[]
  parties: PartyLite[]
  grades: GradeLite[]
}

function fail(error: { message?: string } | null): never {
  throw new Error(error?.message || 'Could not load the report')
}

/**
 * Everything the Rate Diff x Qty report needs for a date range (IST 'YYYY-MM-DD', both ends included).
 * Money tables are protected by row-level security: an Operator or Viewer gets no rows back.
 * The page also never calls this for those roles.
 */
export async function fetchRateDiffReport(from: string, to: string): Promise<RateDiffReportData> {
  const [bills, txns, slabs, parties, grades] = await Promise.all([
    supabase
      .from('bill_settlements')
      .select('id, bill_date, party_id, quality_grade_id, lorry_no, quantity_mt, quantity_kg, actual_rate, bill_rate, payment_status')
      .gte('bill_date', from)
      .lte('bill_date', to)
      .order('bill_date', { ascending: false }),
    supabase
      .from('inventory_transactions')
      .select('party_id, transaction_date, lorry_number, bill_type')
      .eq('transaction_type', 'INWARD')
      .not('bill_type', 'is', null)
      .gte('transaction_date', from)
      .lte('transaction_date', to),
    supabase.from('party_rate_contracts_view').select('party_id, start_date, end_date, actual_rate, over_billing_rate, is_active'),
    supabase.from('parties').select('id, code, name, city').order('name'),
    supabase.from('quality_grades').select('id, name').order('name'),
  ])

  if (bills.error) fail(bills.error)
  if (txns.error) fail(txns.error)
  if (slabs.error) fail(slabs.error)
  if (parties.error) fail(parties.error)
  if (grades.error) fail(grades.error)

  // NC / C is saved on the inward weighment, not on the bill, so match them by firm + day + lorry.
  const typeByKey = new Map<string, BillType>()
  for (const t of txns.data ?? []) {
    if (t.party_id && (t.bill_type === 'NC' || t.bill_type === 'C')) {
      typeByKey.set(billTypeKey(t.party_id, t.transaction_date, t.lorry_number), t.bill_type)
    }
  }

  return {
    rows: (bills.data ?? []).map((b) => ({
      id: b.id,
      bill_date: b.bill_date,
      party_id: b.party_id,
      quality_grade_id: b.quality_grade_id,
      lorry_no: b.lorry_no,
      quantity_mt: Number(b.quantity_mt),
      quantity_kg: b.quantity_kg === null ? null : Number(b.quantity_kg),
      actual_rate: Number(b.actual_rate),
      bill_rate: Number(b.bill_rate),
      payment_status: b.payment_status,
      bill_type: typeByKey.get(billTypeKey(b.party_id, b.bill_date, b.lorry_no)) ?? null,
    })),
    slabs: (slabs.data ?? []).map((s) => ({
      party_id: s.party_id,
      start_date: s.start_date,
      end_date: s.end_date,
      actual_rate: Number(s.actual_rate),
      over_billing_rate: Number(s.over_billing_rate),
      is_active: Boolean(s.is_active),
    })),
    parties: (parties.data ?? []).map((p) => ({ id: p.id, code: p.code, name: p.name, city: p.city })),
    grades: (grades.data ?? []).map((g) => ({ id: g.id, name: g.name })),
  }
}
