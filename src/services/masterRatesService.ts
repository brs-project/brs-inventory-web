import { supabase } from './supabaseClient'

/**
 * Default rates for grades and transports live in private tables (see migration
 * 20261212000000_master_rates_private.sql, and 20261231090000_lorry_charges_private.sql for the trip charge). Row-level security returns nothing to Operators and
 * Viewers, so for them every rate reads as "not set".
 *
 * The tables are newer than the generated types, so the client is used untyped here.
 */
const db = supabase as any

export type RateKind = 'grade' | 'transport' | 'trip'

const CONFIG = {
  grade: { table: 'quality_grade_rates', key: 'grade_id', value: 'default_rate_per_kg' },
  transport: { table: 'transport_rates', key: 'transport_id', value: 'default_freight_rate_per_mt' },
  trip: { table: 'transport_rates', key: 'transport_id', value: 'fixed_trip_charge' },
} as const

/**
 * id -> rate. Empty when the person may not read rates (the database sends no rows).
 * `mustLoad`: a failed read throws, so a screen that shows rates never takes "could not read" for "not set" or 0.
 */
export async function fetchRateMap(kind: RateKind, mustLoad = false): Promise<Map<string, number>> {
  const c = CONFIG[kind]
  const { data, error } = await db.from(c.table).select(`${c.key}, ${c.value}`)
  const map = new Map<string, number>()
  if (error) {
    if (mustLoad) throw error
    console.warn(`[masterRatesService] could not read ${c.table}:`, error.message)
    return map
  }
  for (const row of data || []) map.set(row[c.key], Number(row[c.value] ?? 0))
  return map
}

/**
 * Rate for one row: the private table wins; the old column is only a fallback until
 * 20261212010000_master_rates_drop_columns.sql has run.
 */
export function pickRate(map: Map<string, number>, id: string, legacy: unknown): number {
  return map.has(id) ? (map.get(id) as number) : Number(legacy ?? 0)
}

/** Removes the rate of one grade: no row means "no rate". The column itself cannot be empty, and 0 would read as a rate. */
export async function clearGradeRate(id: string): Promise<void> {
  const { error } = await db.from(CONFIG.grade.table).delete().eq(CONFIG.grade.key, id)
  if (error) {
    console.error('[masterRatesService] could not clear the grade rate:', error)
    throw new Error('Could not clear the rate. Check that you are allowed to change rates.')
  }
}

/** Saves one rate. Throws if the database refuses it, so the form shows the error. */
export async function saveRate(kind: RateKind, id: string, rate: number): Promise<void> {
  const c = CONFIG[kind]
  const value = Number.isFinite(rate) && rate >= 0 ? rate : 0
  const { error } = await db
    .from(c.table)
    .upsert({ [c.key]: id, [c.value]: value, updated_at: new Date().toISOString() }, { onConflict: c.key })
  if (error) {
    console.error(`[masterRatesService] could not save ${c.table}:`, error)
    throw new Error('Could not save the rate. Check that you are allowed to change rates.')
  }
}
