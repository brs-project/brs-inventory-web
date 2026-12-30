/** Stock working per grade. The database allows Admin, Manager and Auditor, and sends cost to Admin only. */
import { databaseError } from '@lib/databaseError'
import type { StockReconciliation } from '../types/stockReconciliation'
import { supabase } from './supabaseClient'

interface RpcClient {
  rpc(fn: string): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>
}

export async function fetchStockReconciliation(): Promise<StockReconciliation> {
  // This function is newer than the generated types.
  const { data, error } = await (supabase as unknown as RpcClient).rpc('get_stock_reconciliation')
  if (error) {
    if (error.code === 'PGRST202') throw new Error('This page needs a database update that has not been run yet.')
    if (error.code === '42501') throw new Error('You do not have access to this.')
    throw databaseError(error)
  }
  return data as StockReconciliation
}
