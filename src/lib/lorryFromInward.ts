/** Lorries that came in and may be going out again. Physical fields only: no rate, amount or contract column belongs here. */
export const INWARD_LORRY_COLUMNS = 'id, lorry_number, transporter_id, transaction_date, created_at, status, transporter:transporters!transporter_id(name)'

export interface InwardLorryRow {
  id: string
  lorry_number: string | null
  transporter_id: string | null
  transaction_date: string
  created_at: string | null
  status: string
  transporter: { name: string } | null
}
export interface DispatchedLorryRow {
  lorry_no: string
  created_at: string | null
  status: string | null
}
export interface InwardLorry {
  id: string
  lorryNo: string
  date: string
  /** null = own vehicle. */
  transporterId: string | null
  transporterName: string | null
}

/** A lorry number as it is compared: capitals, letters and digits only. */
export const lorryKey = (n: string | null | undefined): string => (n || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

const at = (t: string | null) => Date.parse(t || '') || 0

/** Each lorry's latest completed Inward since `sinceDate`, newest first, without the lorries dispatched after it. */
export function lorriesFromInward(inwards: InwardLorryRow[], dispatches: DispatchedLorryRow[], sinceDate: string): InwardLorry[] {
  const lastOut = new Map<string, number>()
  for (const d of dispatches) {
    if (d.status === 'cancelled') continue
    const key = lorryKey(d.lorry_no)
    lastOut.set(key, Math.max(lastOut.get(key) ?? 0, at(d.created_at)))
  }
  const seen = new Set<string>()
  return inwards
    .filter((i) => i.status === 'Completed' && i.transaction_date >= sinceDate)
    .sort((a, b) => at(b.created_at) - at(a.created_at))
    .filter((i) => {
      const key = lorryKey(i.lorry_number)
      if (!key || seen.has(key)) return false
      seen.add(key)
      return (lastOut.get(key) ?? 0) <= at(i.created_at)
    })
    .map((i) => ({
      id: i.id,
      lorryNo: (i.lorry_number || '').trim().toUpperCase(),
      date: i.transaction_date,
      transporterId: i.transporter_id,
      transporterName: i.transporter?.name ?? null,
    }))
}
