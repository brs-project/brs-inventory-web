import { supabase } from './supabaseClient'
import type { Database } from './supabaseClient'
import { clearGradeRate, fetchRateMap, saveRate } from './masterRatesService'

export type QualityGradeRow = Database['public']['Tables']['quality_grades']['Row']
export type QualityGradeInsert = Database['public']['Tables']['quality_grades']['Insert']
export type QualityGradeUpdate = Database['public']['Tables']['quality_grades']['Update']

export interface QualityGradeWithStock {
  id: string
  name: string
  hsn_code: string
  /** null = no rate entered. */
  default_rate_per_kg: number | null
  is_active: boolean
  created_at: string
  updated_at: string
  current_stock_kg: number
  current_stock_mt: number
  // Frontend & legacy compatibility aliases
  quality_code: string
  quality_name: string
  unit_of_measure: string
  category: string
  description?: string
  hsnCode: string
  defaultRatePerKg: number | null
  isActive: boolean
  currentStockKg: number
  currentStockMt: number
}

export interface FrontendGradeInput {
  id?: string
  name?: string
  quality_name?: string
  qualityName?: string
  quality_code?: string
  qualityCode?: string
  hsn_code?: string
  hsnCode?: string
  default_rate_per_kg?: number | null
  defaultRatePerKg?: number | null
  default_rate?: number | null
  is_active?: boolean
  isActive?: boolean
  category?: string
  unit_of_measure?: string
  description?: string
}

export function mapGradeRowToModel(item: any, rates?: Map<string, number>): QualityGradeWithStock {
  const stock = Array.isArray(item.inventory_stocks)
    ? item.inventory_stocks[0]
    : item.inventory_stocks

  const current_stock_kg = Number(stock?.current_stock_kg ?? 0)
  const current_stock_mt = Number(stock?.current_stock_mt ?? 0)
  const name = item.name || item.quality_name || ''
  const hsn = item.hsn_code || ''
  const stored = rates?.get(item.id) ?? item.default_rate_per_kg
  const rate = stored == null ? null : Number(stored)
  const active = Boolean(item.is_active)

  return {
    id: item.id,
    name,
    hsn_code: hsn,
    default_rate_per_kg: rate,
    is_active: active,
    created_at: item.created_at || new Date().toISOString(),
    updated_at: item.updated_at || new Date().toISOString(),
    current_stock_kg,
    current_stock_mt,
    // Frontend compatibility
    quality_code: item.quality_code || name,
    quality_name: name,
    unit_of_measure: item.unit_of_measure || 'MT',
    category: item.category || undefined,
    description:
      item.description || (rate !== null && rate > 0 ? `HSN: ${hsn} | Rate: ₹${rate.toFixed(2)}/kg` : `HSN: ${hsn}`),
    hsnCode: hsn,
    defaultRatePerKg: rate,
    isActive: active,
    currentStockKg: current_stock_kg,
    currentStockMt: current_stock_mt,
  }
}

/**
 * Retrieves quality grades joined with inventory_stocks(current_stock_kg, current_stock_mt).
 * `ratesMustLoad` is for screens that show the default rate; the others need only the names.
 */
export async function fetchQualityGrades(ratesMustLoad = false): Promise<QualityGradeWithStock[]> {
  const [{ data, error }, rates] = await Promise.all([
    supabase
      .from('quality_grades')
      .select('*, inventory_stocks(current_stock_kg, current_stock_mt)')
      .order('created_at', { ascending: false }),
    fetchRateMap('grade', ratesMustLoad),
  ])

  if (error) {
    console.error('[gradesService.fetchQualityGrades] error:', error)
    throw error
  }

  return (data || []).map((row) => mapGradeRowToModel(row, rates))
}

/**
 * Creates a new quality grade record.
 */
export async function createQualityGrade(grade: FrontendGradeInput): Promise<QualityGradeWithStock> {
  const name = (grade.name || grade.quality_name || grade.qualityName)?.trim()
  if (!name) throw new Error('Quality grade name is required')

  const rate = grade.default_rate_per_kg ?? grade.defaultRatePerKg ?? grade.default_rate ?? null

  const payload: QualityGradeInsert = {
    name,
    // Left out, the database would fill in 7204. A blank is saved as blank.
    hsn_code: (grade.hsn_code || grade.hsnCode || '').trim(),
    is_active: grade.is_active ?? grade.isActive ?? true,
  }

  const { data, error } = await supabase
    .from('quality_grades')
    .insert(payload)
    .select('*, inventory_stocks(current_stock_kg, current_stock_mt)')
    .single()

  if (error) {
    console.error('[gradesService.createQualityGrade] error:', error)
    throw error
  }

  if (rate === null) return mapGradeRowToModel(data, new Map())
  await saveRate('grade', data.id, rate)
  return mapGradeRowToModel(data, new Map([[data.id, rate]]))
}

/**
 * Updates an existing quality grade record.
 */
export async function updateQualityGrade(
  id: string,
  grade: Partial<FrontendGradeInput>
): Promise<QualityGradeWithStock> {
  const updatePayload: QualityGradeUpdate = {}

  if (grade.name !== undefined || grade.quality_name !== undefined || grade.qualityName !== undefined) {
    updatePayload.name = (grade.name || grade.quality_name || grade.qualityName)!.trim()
  }
  if (grade.hsn_code !== undefined || grade.hsnCode !== undefined) {
    updatePayload.hsn_code = (grade.hsn_code || grade.hsnCode)!.trim()
  }
  // undefined = leave the rate alone, null = clear it.
  const rateInput = [grade.default_rate_per_kg, grade.defaultRatePerKg, grade.default_rate].find((r) => r !== undefined)
  if (grade.is_active !== undefined || grade.isActive !== undefined) {
    updatePayload.is_active = grade.is_active ?? grade.isActive
  }

  // An update with no columns would be rejected; a rate-only change still marks the grade as edited.
  if (Object.keys(updatePayload).length === 0) updatePayload.updated_at = new Date().toISOString()

  const { data, error } = await supabase
    .from('quality_grades')
    .update(updatePayload)
    .eq('id', id)
    .select('*, inventory_stocks(current_stock_kg, current_stock_mt)')
    .single()

  if (error) {
    console.error('[gradesService.updateQualityGrade] error:', error)
    throw error
  }

  if (rateInput === null) await clearGradeRate(id)
  else if (rateInput !== undefined) await saveRate('grade', id, Number(rateInput))
  const rates = await fetchRateMap('grade')
  return mapGradeRowToModel(data, rates)
}

/**
 * Toggles quality grade active status.
 */
export async function toggleGradeStatus(id: string, isActive: boolean): Promise<QualityGradeWithStock> {
  return updateQualityGrade(id, { is_active: isActive })
}

/**
 * Deletes a quality grade by ID.
 */
export async function deleteQualityGrade(id: string): Promise<boolean> {
  const { error } = await supabase.from('quality_grades').delete().eq('id', id)

  if (error) {
    console.error('[gradesService.deleteQualityGrade] error:', error)
    throw error
  }

  return true
}
