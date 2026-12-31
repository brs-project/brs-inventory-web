import { supabase } from '@/services/supabaseClient'
import { INWARD_LORRY_COLUMNS, lorriesFromInward, type DispatchedLorryRow, type InwardLorry, type InwardLorryRow } from '@lib/lorryFromInward'
import { pageRange, readAll } from '@lib/readAll'

const DAY_MS = 86_400_000

/** Lorries with a completed Inward today or yesterday (IST) and no dispatch since. Reads only. */
export async function fetchLorriesFromInward(): Promise<InwardLorry[]> {
  const since = new Date(Date.now() - DAY_MS).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const [inwards, dispatches] = await Promise.all([
    readAll((from) =>
      supabase.from('inventory_transactions').select(INWARD_LORRY_COLUMNS)
        .eq('transaction_type', 'INWARD').eq('status', 'Completed').gte('transaction_date', since).order('id').range(...pageRange(from))),
    // By when it was entered, not by its date: that is what tells whether it came after the Inward.
    readAll((from) =>
      supabase.from('dispatch_records').select('lorry_no, created_at, status')
        .gte('created_at', `${since}T00:00:00+05:30`).order('id').range(...pageRange(from))),
  ])
  if (inwards.error || dispatches.error) throw new Error('The Inward lorries could not be loaded.')
  return lorriesFromInward(inwards.data as unknown as InwardLorryRow[], dispatches.data as DispatchedLorryRow[], since)
}
