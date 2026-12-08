import { supabase } from './supabaseClient'
import type { Database } from './supabaseClient'
import type { Transporter } from '@types'
import { GSTIN_PATTERN } from '@lib/indianStates'

export type TransporterRow = Database['public']['Tables']['transporters']['Row']
export type TransporterInsert = Database['public']['Tables']['transporters']['Insert']
export type TransporterUpdate = Database['public']['Tables']['transporters']['Update']
export type TransporterListRow = Database['public']['Views']['view_transporters_with_trips']['Row']

export interface CreateTransporterInput {
  name: string
  contact_person?: string | null
  phone?: string | null
  city?: string | null
  state?: string | null
  state_code?: string | null
  gstin?: string | null
  is_active?: boolean
}

export interface UpdateTransporterInput extends Partial<CreateTransporterInput> {}

const LIST_VIEW = 'view_transporters_with_trips'

export function mapTransporterRow(row: TransporterListRow): Transporter {
  return {
    id: row.id ?? '',
    name: row.name ?? '',
    contact_person: row.contact_person,
    phone: row.phone,
    city: row.city,
    state: row.state,
    state_code: row.state_code,
    gstin: row.gstin,
    inward_trips: Number(row.inward_trips) || 0,
    dispatch_trips: Number(row.dispatch_trips) || 0,
    is_active: Boolean(row.is_active),
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || new Date().toISOString(),
  }
}

function normalizeGstin(value?: string | null): string | null {
  const g = (value || '').trim().toUpperCase()
  return g || null
}

/** Throws a user-facing Error when the GSTIN is malformed or contradicts the state code. */
function assertGstin(gstin: string | null, stateCode?: string | null) {
  if (!gstin) return
  if (!GSTIN_PATTERN.test(gstin)) throw new Error('Enter a valid 15-character GSTIN')
  if (stateCode && gstin.slice(0, 2) !== stateCode) {
    throw new Error("GSTIN doesn't match selected state")
  }
}

function toUserError(err: { code?: string; message?: string; constraint?: string }): Error {
  if (err.code === '23505' && /gstin/i.test(err.message || '')) {
    return new Error('This GSTIN is already used by another transporter')
  }
  return new Error(err.message || 'Request failed')
}

async function fetchTransporterById(id: string): Promise<Transporter> {
  const { data, error } = await supabase.from(LIST_VIEW).select('*').eq('id', id).single()
  if (error) throw toUserError(error)
  return mapTransporterRow(data)
}

/**
 * Lists transporters with inward/dispatch trip counts in one aggregated query
 * (public.view_transporters_with_trips), ordered by name.
 */
export async function fetchTransporters(): Promise<Transporter[]> {
  const { data, error } = await supabase
    .from(LIST_VIEW)
    .select('*')
    .order('name', { ascending: true })

  if (error) {
    console.error('[transporterService.fetchTransporters] error:', error)
    throw error
  }

  return (data || []).map(mapTransporterRow)
}

export async function createTransporter(data: CreateTransporterInput): Promise<Transporter> {
  const name = (data.name || '').trim()
  if (!name) throw new Error('Transporter name is required')

  const gstin = normalizeGstin(data.gstin)
  assertGstin(gstin, data.state_code)

  const payload: TransporterInsert = {
    name,
    contact_person: data.contact_person?.trim() || null,
    phone: data.phone?.trim() || null,
    city: data.city?.trim() || null,
    state: data.state?.trim() || null,
    state_code: data.state_code || null,
    gstin,
    is_active: data.is_active !== undefined ? Boolean(data.is_active) : true,
  }

  const { data: created, error } = await supabase
    .from('transporters')
    .insert(payload)
    .select('id')
    .single()

  if (error) {
    console.error('[transporterService.createTransporter] error:', error)
    throw toUserError(error)
  }

  return fetchTransporterById(created.id)
}

export async function updateTransporter(
  id: string,
  data: UpdateTransporterInput
): Promise<Transporter> {
  if (!id) throw new Error('Transporter ID is required for update')

  const payload: TransporterUpdate = {}
  if (data.name !== undefined) {
    const trimmed = data.name.trim()
    if (!trimmed) throw new Error('Transporter name cannot be empty')
    payload.name = trimmed
  }
  if (data.contact_person !== undefined) payload.contact_person = data.contact_person?.trim() || null
  if (data.phone !== undefined) payload.phone = data.phone?.trim() || null
  if (data.city !== undefined) payload.city = data.city?.trim() || null
  if (data.state !== undefined) payload.state = data.state?.trim() || null
  if (data.state_code !== undefined) payload.state_code = data.state_code || null
  if (data.gstin !== undefined) {
    payload.gstin = normalizeGstin(data.gstin)
    assertGstin(payload.gstin ?? null, data.state_code)
  }
  if (data.is_active !== undefined) payload.is_active = Boolean(data.is_active)

  const { error } = await supabase.from('transporters').update(payload).eq('id', id)

  if (error) {
    console.error('[transporterService.updateTransporter] error:', error)
    throw toUserError(error)
  }

  return fetchTransporterById(id)
}

export async function toggleTransporterStatus(id: string, isActive: boolean): Promise<Transporter> {
  return updateTransporter(id, { is_active: isActive })
}

/**
 * Deletes a transporter. Blocked when it is used by any inward or dispatch trip;
 * the foreign keys (ON DELETE RESTRICT) back this up at the database level.
 */
export async function deleteTransporter(id: string): Promise<boolean> {
  if (!id) throw new Error('Transporter ID is required for delete')

  const { data: counts, error: countError } = await supabase
    .from(LIST_VIEW)
    .select('inward_trips, dispatch_trips')
    .eq('id', id)
    .maybeSingle()

  if (countError) {
    console.error('[transporterService.deleteTransporter] count error:', countError)
    throw countError
  }

  const used = (Number(counts?.inward_trips) || 0) + (Number(counts?.dispatch_trips) || 0)
  if (used > 0) {
    throw new Error(`Used in ${used} ${used === 1 ? 'trip' : 'trips'}. Mark inactive instead.`)
  }

  const { error } = await supabase.from('transporters').delete().eq('id', id)

  if (error) {
    console.error('[transporterService.deleteTransporter] error:', error)
    if (error.code === '23503') {
      throw new Error('Used in existing trips. Mark inactive instead.')
    }
    throw error
  }

  return true
}
