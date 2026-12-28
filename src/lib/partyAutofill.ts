/** Pure helpers for party auto-fill. Physical, non-financial fields only. */

/** Only these columns are ever requested. No rate, amount or contract column belongs here. */
export const INWARD_AUTOFILL_COLUMNS = 'quality_grade_id, bill_type, bill_to, bill_to_target, transporter_id'
export const DISPATCH_AUTOFILL_COLUMNS = 'quality_grade_id, transporter_id'

/** Rows in these states are ignored when looking for a party's last entry. */
export const INWARD_SKIPPED_STATUSES = ['Draft', 'Cancelled', 'Void', 'Voided']
export const DISPATCH_SKIPPED_STATUSES = ['draft', 'cancelled', 'void', 'voided']

export const YARD_LOTS = ['Main Yard', 'Bay 1', 'Bay 2', 'Sponge Bay', 'Open Lot'] as const

const MONEY_WORDS = /rate|amount|price|diff|rtgs|contract|variance|cost|value/i

export function columnsAreFinancialFree(columns: string): boolean {
  return !columns.split(',').some((c) => MONEY_WORDS.test(c.trim()))
}

export interface InwardAutofillRow {
  quality_grade_id: string | null
  bill_type: string | null
  bill_to: string | null
  bill_to_target: string | null
  transporter_id: string | null
}

export interface DispatchAutofillRow {
  quality_grade_id: string | null
  transporter_id: string | null
}

export interface InwardSuggestion {
  qualityGradeId?: string
  billType?: 'NC' | 'C'
  billTo?: 'Ship to' | 'Godown'
  targetYardLot?: (typeof YARD_LOTS)[number]
  transporterId?: string
}

export interface DispatchSuggestion {
  qualityGradeId?: string
  transporterId?: string
}

/** A NULL or unknown bill type stays unset: it is never turned into C or NC. */
export function toInwardSuggestion(row: InwardAutofillRow | null | undefined): InwardSuggestion {
  if (!row) return {}
  const s: InwardSuggestion = {}
  if (row.quality_grade_id) s.qualityGradeId = row.quality_grade_id
  if (row.bill_type === 'NC' || row.bill_type === 'C') s.billType = row.bill_type
  if (row.bill_to === 'Godown' || row.bill_to === 'Ship to') s.billTo = row.bill_to
  // A ship-to address is free text for one consignment, so only a godown bay is carried over.
  if (row.bill_to === 'Godown' && row.bill_to_target && (YARD_LOTS as readonly string[]).includes(row.bill_to_target)) {
    s.targetYardLot = row.bill_to_target as (typeof YARD_LOTS)[number]
  }
  if (row.transporter_id) s.transporterId = row.transporter_id
  return s
}

export function toDispatchSuggestion(row: DispatchAutofillRow | null | undefined): DispatchSuggestion {
  if (!row) return {}
  const s: DispatchSuggestion = {}
  if (row.quality_grade_id) s.qualityGradeId = row.quality_grade_id
  if (row.transporter_id) s.transporterId = row.transporter_id
  return s
}

/**
 * Which fields may be pre-filled. A field is written only when the user has not touched it and it
 * still holds its starting value (or the value an earlier auto-fill put there). Never overwrites typing.
 */
export function computeAutofillPatch<T extends object>(
  current: T,
  suggestion: Partial<T>,
  touched: ReadonlySet<keyof T>,
  lastAuto: Partial<T>,
  defaults: Partial<T>
): Partial<T> {
  const patch: Partial<T> = {}
  for (const key of Object.keys(suggestion) as Array<keyof T>) {
    const next = suggestion[key]
    if (next === undefined || next === current[key]) continue
    if (touched.has(key)) continue
    const isStart = current[key] === defaults[key]
    const isEarlierAuto = key in lastAuto && current[key] === lastAuto[key]
    if (isStart || isEarlierAuto) patch[key] = next
  }
  return patch
}

/** A lorry number as it is compared: capitals, no spaces. */
export const plateKey = (plate: string | null | undefined): string => (plate || '').toUpperCase().replace(/\s+/g, '')

export interface LorryTrip {
  lorry_number?: string
  /** Set only on outward trips. */
  vehicle_out_id?: string
  transporter_id?: string | null
  transaction_date: string
  created_at: string
  status: string
}

/** Each lorry's last transporter id, by plateKey: from its latest completed inward trip that names one. */
export function lastTransporterByLorry(trips: readonly LorryTrip[]): Map<string, string> {
  const latest = new Map<string, LorryTrip>()
  const when = (t: LorryTrip) => `${t.transaction_date}|${t.created_at}`
  for (const t of trips) {
    const plate = plateKey(t.lorry_number)
    if (!plate || !t.transporter_id || t.vehicle_out_id || t.status !== 'completed') continue
    const seen = latest.get(plate)
    if (!seen || when(t) > when(seen)) latest.set(plate, t)
  }
  return new Map([...latest].map(([plate, t]) => [plate, t.transporter_id as string]))
}
