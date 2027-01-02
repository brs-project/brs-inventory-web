import { supabase } from './supabaseClient'
import type { Database } from './supabaseClient'

export type PartyRow = Database['public']['Tables']['parties']['Row']
export type PartyInsert = Database['public']['Tables']['parties']['Insert']
export type PartyUpdate = Database['public']['Tables']['parties']['Update']

export interface PartyModel {
  id: string
  code: string
  name: string
  types: ('BUYER' | 'SELLER' | 'TRANSPORTER')[]
  gstin: string | null
  contact_person: string
  phone: string
  city: string
  state: string
  credit_terms_days: number
  is_active: boolean
  created_at: string
  updated_at: string
  // Frontend & legacy compatibility aliases
  party_code: string
  party_name: string
  partyCode: string
  partyName: string
  contactPerson: string
  gst_number?: string
  gstNumber?: string
  creditTermsDays: number
  isActive: boolean
  address?: string
}

export interface FrontendPartyInput {
  id?: string
  code?: string
  name?: string
  party_code?: string
  partyCode?: string
  party_name?: string
  partyName?: string
  types?: ('BUYER' | 'SELLER' | 'TRANSPORTER')[]
  gstin?: string | null
  gst_number?: string | null
  gstNumber?: string | null
  contact_person?: string
  contactPerson?: string
  phone?: string
  phoneNumber?: string
  city?: string
  state?: string
  address?: string
  credit_terms_days?: number
  creditTermsDays?: number
  is_active?: boolean
  isActive?: boolean
}

/**
 * Maps raw database party row to frontend model with camelCase and snake_case compatibility.
 */
// Extended row type that includes the optional credit-terms join (money roles only).
// Supabase returns joined rows as an array even for 1-to-1 FK joins.
type CreditTermsJoin = { credit_terms_days: number }
type PartyRowWithTerms = PartyRow & { party_credit_terms?: CreditTermsJoin[] | CreditTermsJoin | null }

export function mapPartyRowToModel(row: PartyRowWithTerms): PartyModel {
  const state = row.state || 'Maharashtra'
  const created_at = row.created_at || new Date().toISOString()
  const updated_at = row.updated_at || new Date().toISOString()
  const terms = Array.isArray(row.party_credit_terms) ? row.party_credit_terms[0] : row.party_credit_terms
  const creditTermsDays = terms?.credit_terms_days ?? 0

  return {
    ...row,
    state,
    created_at,
    updated_at,
    types: (row.types || []) as ('BUYER' | 'SELLER' | 'TRANSPORTER')[],
    party_code: row.code,
    party_name: row.name,
    partyCode: row.code,
    partyName: row.name,
    contactPerson: row.contact_person,
    gst_number: row.gstin || undefined,
    gstNumber: row.gstin || undefined,
    credit_terms_days: creditTermsDays,
    creditTermsDays,
    isActive: row.is_active,
    address: [row.city, state].filter(Boolean).join(', '),
  }
}

/**
 * Maps frontend party inputs (camelCase or snake_case) to database schema columns.
 */
export function mapFrontendToPartyInsert(input: FrontendPartyInput): PartyInsert & { _creditTermsDays?: number } {
  const code = (input.code || input.party_code || input.partyCode)?.trim()
  const name = (input.name || input.party_name || input.partyName)?.trim()

  if (!code) throw new Error('Party code is required')
  if (!name) throw new Error('Party name is required')

  const gstinRaw = input.gstin ?? input.gst_number ?? input.gstNumber
  const gstin = gstinRaw ? gstinRaw.trim().toUpperCase() : null

  return {
    code,
    name,
    types: input.types && input.types.length > 0 ? input.types : ['BUYER'],
    gstin: gstin || null,
    // These columns do not allow NULL, so a blank is saved as empty text. Never fill in a placeholder.
    contact_person: (input.contact_person || input.contactPerson || '').trim(),
    phone: (input.phone || input.phoneNumber || '').trim(),
    city: (input.city || '').trim(),
    state: (input.state || 'Maharashtra').trim(),
    is_active: input.is_active ?? input.isActive ?? true,
    // Credit terms live in party_credit_terms; keep here only as a passthrough for createParty.
    _creditTermsDays: input.credit_terms_days ?? input.creditTermsDays ?? 0,
  }
}

/**
 * Maps frontend updates to database schema columns.
 */
export function mapFrontendToPartyUpdate(input: Partial<FrontendPartyInput>): PartyUpdate {
  const update: PartyUpdate = {}

  if (input.code !== undefined || input.party_code !== undefined || input.partyCode !== undefined) {
    update.code = (input.code || input.party_code || input.partyCode)!.trim()
  }
  if (input.name !== undefined || input.party_name !== undefined || input.partyName !== undefined) {
    update.name = (input.name || input.party_name || input.partyName)!.trim()
  }
  if (input.types !== undefined) {
    update.types = input.types
  }
  if (input.gstin !== undefined || input.gst_number !== undefined || input.gstNumber !== undefined) {
    const raw = input.gstin ?? input.gst_number ?? input.gstNumber
    update.gstin = raw ? raw.trim().toUpperCase() : null
  }
  if (input.contact_person !== undefined || input.contactPerson !== undefined) {
    update.contact_person = (input.contact_person || input.contactPerson || '').trim()
  }
  if (input.phone !== undefined || input.phoneNumber !== undefined) {
    update.phone = (input.phone || input.phoneNumber || '').trim()
  }
  if (input.city !== undefined) {
    update.city = input.city.trim()
  }
  if (input.state !== undefined) {
    update.state = input.state.trim()
  }
  if (input.is_active !== undefined || input.isActive !== undefined) {
    update.is_active = input.is_active ?? input.isActive
  }

  return update
}

/**
 * Verifies tax ID (GSTIN) uniqueness against live database.
 */
export async function checkDuplicateGstin(gstin: string, excludeId?: string): Promise<boolean> {
  const cleanedGstin = gstin.trim().toUpperCase()
  if (!cleanedGstin) return false

  let query = supabase.from('parties').select('id').eq('gstin', cleanedGstin)

  if (excludeId) {
    query = query.neq('id', excludeId)
  }

  const { data, error } = await query

  if (error) {
    console.error('[partiesService.checkDuplicateGstin] error:', error)
    throw error
  }

  return Boolean(data && data.length > 0)
}

/**
 * Retrieves parties ordered by created_at DESC.
 */
export async function fetchParties(): Promise<PartyModel[]> {
  const { data, error } = await supabase
    .from('parties')
    .select('*, party_credit_terms(credit_terms_days)')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('[partiesService.fetchParties] error:', error)
    throw error
  }

  return (data || []).map(row => mapPartyRowToModel(row as unknown as PartyRowWithTerms))
}

/**
 * Creates a new party record.
 */
export async function createParty(party: FrontendPartyInput): Promise<PartyModel> {
  const { _creditTermsDays, ...insertPayload } = mapFrontendToPartyInsert(party)

  if (insertPayload.gstin) {
    const isDuplicate = await checkDuplicateGstin(insertPayload.gstin)
    if (isDuplicate) {
      throw new Error(`A party with GSTIN '${insertPayload.gstin}' already exists.`)
    }
  }

  const { data, error } = await supabase
    .from('parties')
    .insert(insertPayload)
    .select('*')
    .single()

  if (error) {
    console.error('[partiesService.createParty] error:', error)
    throw error
  }

  // Write credit terms to the private table (silently skipped for non-money roles by RLS).
  await supabase
    .from('party_credit_terms')
    .insert({ party_id: data.id, credit_terms_days: _creditTermsDays ?? 0 })

  return mapPartyRowToModel({ ...data, party_credit_terms: { credit_terms_days: _creditTermsDays ?? 0 } })
}

/**
 * Updates an existing party record.
 */
export async function updateParty(id: string, party: Partial<FrontendPartyInput>): Promise<PartyModel> {
  const updatePayload = mapFrontendToPartyUpdate(party)
  const creditTermsDays = party.credit_terms_days ?? party.creditTermsDays

  if (updatePayload.gstin) {
    const isDuplicate = await checkDuplicateGstin(updatePayload.gstin, id)
    if (isDuplicate) {
      throw new Error(`A party with GSTIN '${updatePayload.gstin}' already exists.`)
    }
  }

  const { data, error } = await supabase
    .from('parties')
    .update(updatePayload)
    .eq('id', id)
    .select('*, party_credit_terms(credit_terms_days)')
    .single()

  if (error) {
    console.error('[partiesService.updateParty] error:', error)
    throw error
  }

  // Upsert credit terms if supplied (silently skipped for non-money roles by RLS).
  if (creditTermsDays !== undefined) {
    await supabase
      .from('party_credit_terms')
      .upsert({ party_id: id, credit_terms_days: creditTermsDays }, { onConflict: 'party_id' })
  }

  return mapPartyRowToModel(data as unknown as PartyRowWithTerms)
}

/**
 * Deletes a party by ID.
 */
export async function deleteParty(id: string): Promise<boolean> {
  const { error } = await supabase.from('parties').delete().eq('id', id)

  if (error) {
    console.error('[partiesService.deleteParty] error:', error)
    throw new Error(error.message)
  }

  return true
}

/**
 * Toggles party active status.
 */
export async function togglePartyStatus(id: string, isActive: boolean): Promise<PartyModel> {
  return updateParty(id, { is_active: isActive })
}