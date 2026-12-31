import type { InventoryTransaction } from '@types'
import type { SavedWeighbridgeRecord } from '@components/inventory/inward/types'
import { NOT_AVAILABLE } from './payables'

/** Where the material went, as saved. Never a guess: an entry without one says so. */
export function savedPlace(e: Pick<InventoryTransaction, 'bill_to' | 'bill_to_target'>): string {
  if (e.bill_to === 'Ship to') return 'Ship to'
  return (e.bill_to === 'Godown' && e.bill_to_target) || NOT_AVAILABLE
}

/** Next slip number of a day (WB-YYYYMMDD-n), one above the highest already used. The first is 1001. */
export function nextSlipNumber(ymd: string, used: Array<string | null | undefined>): string {
  const prefix = slipPrefix(ymd)
  // The database treats small letters, and spaces at the ends, as the same number.
  const serials = used.map((s) => (s ?? '').trim().toUpperCase()).filter((s) => s.startsWith(prefix)).map((s) => s.slice(prefix.length)).filter((s) => /^\d+$/.test(s)).map(Number)
  return `${prefix}${Math.max(1000, ...serials) + 1}`
}
export const slipPrefix = (ymd: string) => `WB-${ymd.replace(/-/g, '')}-`

/** The slip of an entry saved earlier. Gross, tare, deduction and time are not stored, so they stay empty (null). */
export function slipFromEntry(e: InventoryTransaction): SavedWeighbridgeRecord {
  return {
    transactionId: e.id,
    slipNumber: e.bill_number || null,
    transactionDate: e.transaction_date,
    inwardTime: null,
    partyName: e.parties?.party_name || NOT_AVAILABLE,
    partyCode: e.parties?.party_code,
    partyCity: e.parties?.city,
    qualityName: e.qualities?.quality_name || NOT_AVAILABLE,
    qualityCode: e.qualities?.quality_code,
    targetYardLot: savedPlace(e),
    billType: e.bill_type,
    billTo: e.bill_to ?? undefined,
    shipToAddress: e.bill_to === 'Ship to' ? e.bill_to_target || undefined : undefined,
    lorryNumber: e.lorry_number || NOT_AVAILABLE,
    // No transporter saved means own vehicle; one that cannot be named does not.
    transporterName: e.transporter_id ? e.transporter_name || NOT_AVAILABLE : undefined,
    grossWeightMt: null,
    tareWeightMt: null,
    deductionMt: null,
    netWeightMt: e.inward_weight,
    netWeightKg: Math.round(e.inward_weight * 1000),
    cancelled: e.status === 'cancelled',
  }
}
