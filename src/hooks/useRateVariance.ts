import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '@store/authStore'
import { canSeeMoney } from '@lib/permissions'
import { getISTTodayDateString } from '@lib/dateUtils'
import { DEFAULT_PAGE_SIZE, parseUrlState, rateGaps, toUrlParams, type UrlState } from '@lib/rateVariance'
import {
  fetchAllVarianceRows,
  fetchFirmsAndGrades,
  fetchVarianceByParty,
  fetchVarianceRows,
  fetchVarianceSummary,
  fetchUnbilledSummary,
} from '../services/rateVarianceService'
import type { RateVarianceFilters, ReportTab, SortColumn } from '../types/rateVariance'

/** Default range: the 1st of this month to today, in India. */
function defaultRange(): { dateFrom: string; dateTo: string } {
  const today = getISTTodayDateString()
  return { dateFrom: `${today.slice(0, 7)}-01`, dateTo: today }
}

/** Waits until a value has stopped changing, so typing or clicking quickly sends one request. */
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

/**
 * Everything the Rate Variance page needs. The choices live in the page address, so a link shares the view.
 * Operators and Viewers never reach the database from here: the queries stay switched off for them.
 */
export function useRateVariance() {
  const role = useAuthStore((s) => s.user?.role)
  const allowed = canSeeMoney(role)
  const [params, setParams] = useSearchParams()
  const defaults = useMemo(() => defaultRange(), [])
  const state = useMemo(() => parseUrlState(params, defaults), [params, defaults])

  const update = useCallback(
    (patch: Partial<UrlState>, opts: { resetPage?: boolean } = {}) => {
      const next: UrlState = { ...state, ...patch, page: opts.resetPage ? 1 : patch.page ?? state.page }
      setParams(toUrlParams(next, defaults), { replace: true })
    },
    [state, defaults, setParams]
  )

  const setFilters = useCallback(
    (patch: Partial<RateVarianceFilters>) => update({ filters: { ...state.filters, ...patch } }, { resetPage: true }),
    [state.filters, update]
  )
  const setTab = useCallback((tab: ReportTab) => update({ tab }), [update])
  const setPage = useCallback((page: number) => update({ page }), [update])
  const setSort = useCallback(
    (sort: SortColumn) => update({ sort, dir: state.sort === sort && state.dir === 'desc' ? 'asc' : 'desc' }, { resetPage: true }),
    [state.sort, state.dir, update]
  )
  const reset = useCallback(() => setParams(new URLSearchParams(), { replace: true }), [setParams])

  // Queries use a settled copy, so quick changes make one request instead of many.
  const settled = useDebounced(state, 300)
  const enabled = allowed && settled.filters.dateFrom <= settled.filters.dateTo

  // Bills change on other screens, so each filter is read again every time it is shown. The app's 5-minute default
  // left one filter with old figures beside another with new ones.
  const staleTime = 0
  const summary = useQuery({ queryKey: ['rv-summary', settled.filters], queryFn: () => fetchVarianceSummary(settled.filters), enabled, staleTime })
  const unbilled = useQuery({ queryKey: ['rv-unbilled', settled.filters], queryFn: () => fetchUnbilledSummary(settled.filters), enabled, staleTime })
  const byParty = useQuery({
    queryKey: ['rv-party', settled.filters],
    queryFn: () => fetchVarianceByParty(settled.filters),
    enabled: enabled && settled.tab === 'party',
    staleTime,
  })
  const ledger = useQuery({
    queryKey: ['rv-ledger', settled.filters, settled.page, settled.sort, settled.dir],
    queryFn: () => fetchVarianceRows(settled.filters, settled.page, DEFAULT_PAGE_SIZE, settled.sort, settled.dir),
    enabled: enabled && settled.tab === 'ledger',
    staleTime,
    placeholderData: (prev) => prev,
  })
  // A sum of 0 can mean "no difference" or "no bill has an agreed rate". Only the bills themselves tell, so they are read when it matters.
  const nothing = (t: { over_billed_total: number; under_billed_total: number }) => t.over_billed_total === 0 && t.under_billed_total === 0
  const unclear = (summary.data !== undefined && summary.data.row_count > 0 && nothing(summary.data)) || (unbilled.data?.row_count ?? 0) > 0 || (byParty.data ?? []).some(nothing)
  const gaps = useQuery({
    queryKey: ['rv-gaps', settled.filters],
    queryFn: async () => rateGaps(await fetchAllVarianceRows(settled.filters, 'txn_date', 'desc')),
    enabled: enabled && unclear,
    staleTime,
  })
  const lookups = useQuery({ queryKey: ['rv-lookups'], queryFn: fetchFirmsAndGrades, enabled: allowed, staleTime: 5 * 60_000 })

  return {
    allowed,
    state,
    settled,
    defaults,
    setFilters,
    setTab,
    setPage,
    setSort,
    reset,
    summary,
    unbilled,
    gaps,
    byParty,
    ledger,
    lookups,
    pageSize: DEFAULT_PAGE_SIZE,
  }
}
