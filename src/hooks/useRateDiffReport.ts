import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '@store/authStore'
import { canSeeMoney } from '@lib/permissions'
import { buildRow, type ReportRow } from '@lib/rateDiffReport'
import { fetchRateDiffReport, type GradeLite, type PartyLite } from '../services/rateDiffReportService'
import { useRateUnit } from './usePartyRates'
import { parseRateUnit, type RateUnit } from '@lib/rateDiffReport'

export interface RateDiffReportResult {
  rows: ReportRow[]
  parties: PartyLite[]
  grades: GradeLite[]
  unit: RateUnit
  isLoading: boolean
  error: Error | null
  refetch: () => void
}

/** Loads the report for a date range. Operators and Viewers never reach the database from here. */
export function useRateDiffReport(from: string, to: string): RateDiffReportResult {
  const role = useAuthStore((s) => s.user?.role)
  const allowed = canSeeMoney(role) && from <= to
  const unit = parseRateUnit(useRateUnit())

  const q = useQuery({
    queryKey: ['rate-diff-report', from, to],
    queryFn: () => fetchRateDiffReport(from, to),
    enabled: allowed,
  })

  const rows = useMemo(() => (q.data ? q.data.rows.map((r) => buildRow(r, q.data.slabs, unit)) : []), [q.data, unit])

  return {
    rows,
    parties: q.data?.parties ?? [],
    grades: q.data?.grades ?? [],
    unit,
    isLoading: allowed && q.isLoading,
    error: q.error,
    refetch: () => void q.refetch(),
  }
}
