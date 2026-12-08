import { supabase } from './supabaseClient'
import {
  type PartyRow,
  type PartyInsert,
  type PartyUpdate,
  type PartyModel,
  type FrontendPartyInput,
  mapPartyRowToModel,
  mapFrontendToPartyInsert,
  mapFrontendToPartyUpdate,
  checkDuplicateGstin,
  fetchParties,
  createParty,
  updateParty,
  togglePartyStatus,
} from './partiesService'

export type { PartyRow, PartyInsert, PartyUpdate, PartyModel, FrontendPartyInput }
export {
  mapPartyRowToModel,
  mapFrontendToPartyInsert,
  mapFrontendToPartyUpdate,
  checkDuplicateGstin,
  fetchParties,
  createParty,
  updateParty,
  togglePartyStatus,
}

/**
 * Deletes a party by ID from Supabase parties table.
 * If an error occurs, does not swallow it; throws error.message.
 */
export async function deleteParty(id: string): Promise<boolean> {
  const { error } = await supabase.from('parties').delete().eq('id', id)

  if (error) {
    console.error('[partyService.deleteParty] error:', error)
    throw new Error(error.message)
  }

  return true
}

export default {
  deleteParty,
  fetchParties,
  createParty,
  updateParty,
  togglePartyStatus,
}
