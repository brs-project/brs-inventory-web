import { supabase } from '@/services/supabaseClient'
import {
  DISPATCH_AUTOFILL_COLUMNS,
  DISPATCH_SKIPPED_STATUSES,
  INWARD_AUTOFILL_COLUMNS,
  INWARD_SKIPPED_STATUSES,
  type DispatchAutofillRow,
  type InwardAutofillRow,
} from '@lib/partyAutofill'

const notIn = (values: string[]) => `(${values.join(',')})`

/** The party's most recent inward entry that is not a draft or cancelled. Physical columns only. */
export async function fetchLastInwardForParty(partyId: string): Promise<InwardAutofillRow | null> {
  const { data, error } = await supabase
    .from('inventory_transactions')
    .select(INWARD_AUTOFILL_COLUMNS)
    .eq('party_id', partyId)
    .eq('transaction_type', 'INWARD')
    .not('status', 'in', notIn(INWARD_SKIPPED_STATUSES))
    .order('transaction_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) return null
  return (data as unknown as InwardAutofillRow) ?? null
}

/** The party's most recent dispatch that is not a draft or cancelled. Physical columns only. */
export async function fetchLastDispatchForParty(partyId: string): Promise<DispatchAutofillRow | null> {
  const { data, error } = await supabase
    .from('dispatch_records')
    .select(DISPATCH_AUTOFILL_COLUMNS)
    .eq('party_id', partyId)
    .not('status', 'in', notIn(DISPATCH_SKIPPED_STATUSES))
    .order('dispatch_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) return null
  return (data as unknown as DispatchAutofillRow) ?? null
}
