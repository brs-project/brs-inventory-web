import { useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchAppSettings } from '../services/appSettingsService'
import { fetchPartyRateUsage, fetchPartyRates, getPartyRate } from '../services/partyRatesService'
import { useAuthStore } from '@store/authStore'
import { canSeeMoney } from '@lib/permissions'
import type { PartyRateLookup } from '../types/partyRates'

export const PARTY_RATES_KEY = ['party-rates'] as const

/** All slabs for the master grid. */
export function usePartyRates() {
  return useQuery({ queryKey: PARTY_RATES_KEY, queryFn: fetchPartyRates })
}

export function useInvalidatePartyRates() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: PARTY_RATES_KEY })
}

/** Unit label for rates, from app_settings (for example "₹/kg"). */
export function useRateUnit(): string {
  const { data } = useQuery({ queryKey: ['app-settings'], queryFn: fetchAppSettings, staleTime: 5 * 60_000 })
  return data?.rate_unit ?? '₹/kg'
}

export function usePartyRateUsage(id: string | undefined) {
  return useQuery({ queryKey: ['party-rate-usage', id], queryFn: () => fetchPartyRateUsage(id as string), enabled: Boolean(id) })
}

/**
 * Contract rate for a firm on a date, used to fill Inward and Billing.
 * Operators and viewers never call the database for it: it is skipped here and refused there.
 */
export function usePartyRateLookup(partyId: string | undefined, txnDate: string | undefined) {
  const role = useAuthStore((s) => s.user?.role)
  const allowed = canSeeMoney(role)
  const enabled = allowed && Boolean(partyId) && Boolean(txnDate)
  const q = useQuery<PartyRateLookup | null>({
    queryKey: ['party-rate-lookup', partyId, txnDate],
    queryFn: () => getPartyRate(partyId as string, txnDate as string),
    enabled,
    staleTime: 60_000,
  })
  return {
    rate: allowed ? (q.data ?? null) : null,
    /** True once a lookup finished and found no slab for the date. */
    notFound: enabled && q.isSuccess && q.data === null,
    isLoading: enabled && q.isLoading,
  }
}
