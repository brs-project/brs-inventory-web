import { supabase } from './supabaseClient'
import { friendlyRateError } from '../lib/partyRates'
import type {
  PartyRateContract,
  PartyRateInput,
  PartyRateLookup,
  PartyRateUsage,
} from '../types/partyRates'

/** Error whose message is already fit to show to the person using the screen. */
export class PartyRateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PartyRateError'
  }
}

function fail(err: { code?: string; message?: string }): never {
  console.error('[partyRatesService]', err)
  throw new PartyRateError(friendlyRateError(err))
}

/** All slabs with firm details and the IST status, newest start first. */
export async function fetchPartyRates(): Promise<PartyRateContract[]> {
  const { data, error } = await supabase
    .from('party_rate_contracts_view')
    .select('*')
    .order('start_date', { ascending: false })
  if (error) fail(error)
  return (data ?? []).map((r) => ({
    ...r,
    actual_rate: Number(r.actual_rate),
    over_billing_rate: Number(r.over_billing_rate),
    rate_diff: Number(r.rate_diff),
  }))
}

/** Adds a slab. created_by and the audit entry are set by the database. */
export async function createPartyRate(input: PartyRateInput): Promise<string> {
  const { data, error } = await supabase
    .from('party_rate_contracts')
    .insert({ ...input, is_active: true })
    .select('id')
    .single()
  if (error) fail(error)
  return data.id
}

/** Changes a slab. The database refuses edits that break the rules (expired, linked bills, end date). */
export async function updatePartyRate(id: string, input: Partial<PartyRateInput>): Promise<void> {
  const { error } = await supabase.from('party_rate_contracts').update(input).eq('id', id)
  if (error) fail(error)
}

/** Ends a running slab today, or switches an upcoming one off. Recorded as EXPIRE / DEACTIVATE. */
export async function expirePartyRate(id: string): Promise<void> {
  const { error } = await supabase.rpc('expire_party_rate_contract', { p_id: id })
  if (error) fail(error)
}

/** Switches a slab off without deleting it. Recorded as DEACTIVATE. */
export async function deactivatePartyRate(id: string): Promise<void> {
  const { error } = await supabase.from('party_rate_contracts').update({ is_active: false }).eq('id', id)
  if (error) fail(error)
}

/** Bills that use a slab and the latest bill date. */
export async function fetchPartyRateUsage(id: string): Promise<PartyRateUsage> {
  const { data, error } = await supabase.rpc('party_rate_contract_usage', { p_id: id })
  if (error) fail(error)
  const row = data?.[0]
  return { linked_count: Number(row?.linked_count ?? 0), latest_bill_date: row?.latest_bill_date ?? null }
}

/**
 * Rate that applies to a firm on a date, or null if no slab covers it.
 * Callers must not call this for operators; the database also returns nothing for them.
 */
export async function getPartyRate(partyId: string, txnDate: string, gradeId?: string | null): Promise<PartyRateLookup | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc('get_party_rate', {
    p_party_id: partyId, p_txn_date: txnDate, p_grade_id: gradeId || null,
  })
  if (error) {
    console.warn('[partyRatesService.getPartyRate]', error.message)
    return null
  }
  const row = data?.[0]
  return row
    ? { contract_id: row.contract_id, actual_rate: Number(row.actual_rate), over_billing_rate: Number(row.over_billing_rate) }
    : null
}
