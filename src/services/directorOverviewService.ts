/** Figures for the Director Overview. The database refuses anyone but Admin. */
import { databaseError } from '@lib/databaseError'
import type { DirectorOverview } from '../types/directorOverview'
import { supabase } from './supabaseClient'

interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>
}

/** Under the dashboard key, so whatever refreshes the dashboard refreshes these too. */
export const DIRECTOR_OVERVIEW_KEY = ['dashboard-metrics-live', 'director'] as const

export async function fetchDirectorOverview(from: string, to: string): Promise<DirectorOverview> {
  // This function is newer than the generated types.
  const { data, error } = await (supabase as unknown as RpcClient).rpc('get_director_financial_overview', { p_from: from, p_to: to })
  if (error) {
    if (error.code === 'PGRST202') throw new Error('This part needs a database update that has not been run yet.')
    if (error.code === '42501') throw new Error('You do not have access to this.')
    throw databaseError(error)
  }
  if (!data || Array.isArray(data)) throw new Error('The database sent no figures.')
  return data as DirectorOverview
}
