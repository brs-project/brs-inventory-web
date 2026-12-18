import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchLastDispatchForParty, fetchLastInwardForParty } from '@/services/partyAutofillService'
import {
  toDispatchSuggestion,
  toInwardSuggestion,
  type DispatchSuggestion,
  type InwardSuggestion,
} from '@lib/partyAutofill'

export const PARTY_AUTOFILL_KEY = ['party-autofill'] as const

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

/** Last-entry suggestion for a party. Cached per party for the session; call the invalidator after a save. */
export function usePartyAutofill(kind: 'inward', partyId: string | undefined, enabled?: boolean): InwardSuggestion | null
export function usePartyAutofill(kind: 'dispatch', partyId: string | undefined, enabled?: boolean): DispatchSuggestion | null
export function usePartyAutofill(
  kind: 'inward' | 'dispatch',
  partyId: string | undefined,
  enabled = true
): InwardSuggestion | DispatchSuggestion | null {
  const debounced = useDebounced(partyId || '', 300)
  const q = useQuery({
    queryKey: [...PARTY_AUTOFILL_KEY, kind, debounced],
    queryFn: async () =>
      kind === 'inward'
        ? toInwardSuggestion(await fetchLastInwardForParty(debounced))
        : toDispatchSuggestion(await fetchLastDispatchForParty(debounced)),
    enabled: enabled && Boolean(debounced),
    staleTime: Infinity,
  })
  return debounced && debounced === partyId ? (q.data ?? null) : null
}

export function useInvalidatePartyAutofill() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: PARTY_AUTOFILL_KEY })
}
