// @vitest-environment jsdom
/** When the database refuses a change, the person sees its reason. The client returns errors as plain objects, not Error. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const REASON = 'This entry has a bill. Delete the unpaid bill first.'
const toasts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }))
vi.mock('sonner', () => ({ toast: toasts }))
vi.mock('@/services/supabaseClient', () => {
  const from = () => {
    let write = false
    const c: Record<string, unknown> = {}
    for (const m of ['eq', 'order', 'limit', 'or', 'select', 'in', 'single', 'maybeSingle', 'range']) c[m] = () => c
    for (const m of ['update', 'delete']) c[m] = () => { write = true; return c }
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve(write ? { data: null, error: { message: REASON, code: '23514' } } : { data: [], error: null }).then(ok)
    return c
  }
  const client = { from, rpc: from }
  return { default: client, supabase: client }
})
import { useBill } from '../hooks/useBill'
import { useInventory } from '../hooks/useInventory'

beforeEach(() => { toasts.error.mockClear(); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('the database refuses', () => {
  it.each(['updateBillEntry', 'deleteBillEntry'] as const)('%s shows the reason', async (fn) => {
    const { result } = renderHook(() => useBill())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(async () => { await (result.current[fn] as (id: string, d: object) => Promise<unknown>)('b1', { quantity_mt: 5 }).catch(() => {}) })
    expect(toasts.error).toHaveBeenCalledWith(REASON)
  })
  it.each(['updateTransaction', 'deleteTransaction'] as const)('%s shows the reason', async (fn) => {
    const { result } = renderHook(() => useInventory())
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(async () => { await (result.current[fn] as (id: string, d: object) => Promise<unknown>)('t1', { inward_weight: 5 }).catch(() => {}) })
    expect(toasts.error).toHaveBeenCalledWith(REASON)
  })
})
