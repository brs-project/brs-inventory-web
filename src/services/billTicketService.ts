import { supabase } from './supabaseClient'

/** A completed inward entry that no bill is linked to. */
export interface UnbilledTicket {
  id: string
  transaction_date: string
  invoice_no: string | null
  party_name: string
  grade_name: string | null
  lorry_number: string | null
  weight_mt: number
  /** An unlinked bill has the same supplier, grade, date, lorry and weight. A person has to check it. */
  may_be_billed: boolean
}

// New database functions, not yet in the generated types.
const rpc = async (fn: string, args?: Record<string, unknown>): Promise<unknown> => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

/**
 * Makes the bill for a weighbridge entry. The database copies the supplier, grade, lorry, weight and date from the entry,
 * links the two, and refuses a second bill. `billRate` is ₹ per kg, or null when it is not known yet.
 */
export async function createBillFromTicket(ticketId: string, billRate: number | null): Promise<void> {
  await rpc('create_bill_from_ticket', { p_inward_id: ticketId, p_bill_rate: billRate })
}

export async function fetchUnbilledTickets(): Promise<UnbilledTicket[]> {
  const rows = ((await rpc('get_unbilled_tickets')) ?? []) as UnbilledTicket[]
  return rows.map((r) => ({ ...r, weight_mt: Number(r.weight_mt) || 0 }))
}
