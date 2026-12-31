import { NOT_AVAILABLE } from '@lib/payables'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import supabase from '@/services/supabaseClient'
import { useAuthStore } from '@store/authStore'
import { canSeeMoney } from '@lib/permissions'
import { stockTotal } from '@lib/stockSummary'
import { fetchBillSettlements } from '@/services/billingService'
import { isOpenBill } from '@lib/billStatus'
import { fetchStockSummary, STOCK_SUMMARY_KEY } from '@/services/stockService'

const PAGE_SIZE = 1000

/** Reads every row (Supabase returns at most 1,000 per request), newest first. */
async function fetchAllRows(table: 'inventory_transactions' | 'dispatch_records', select: string) {
  const rows: any[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await (supabase.from(table) as any)
      .select(select)
      .order('created_at', { ascending: false })
      .range(from, from + PAGE_SIZE - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < PAGE_SIZE) break
  }
  return rows
}

export function useDashboard() {
  const [manualLoading, setManualLoading] = useState(false)
  const role = useAuthStore((s) => s.user?.role)

  const query = useQuery({
    // By role: the Open count on the Bills page is worked out from what this role can read.
    queryKey: ['dashboard-metrics-live', role],
    // A bill may have been paid since the last look, and this count must match the Bills page.
    refetchOnMount: 'always',
    queryFn: async () => {
      // 1. Fetch live transactions
      // Drafts and cancelled entries never moved material, so they stay out of every figure.
      const counted = (r: { status?: string | null }) => !['draft', 'cancelled'].includes((r.status || '').toLowerCase())
      const invTxns = (
        await fetchAllRows('inventory_transactions', '*, parties(name, code), quality_grades(name, hsn_code)')
      ).filter(counted)

      // 2. Fetch live dispatches
      const dispatches = (
        await fetchAllRows('dispatch_records', '*, parties!party_id(name, code), quality_grades(name, hsn_code)')
      ).filter(counted)

      // 3. Fetch live parties
      const { data: parties } = await supabase.from('parties').select('*')

      const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      const totalInwardToday = (invTxns || [])
        .filter((t) => t.transaction_date === todayStr)
        .reduce((sum, t) => sum + (Number(t.weight_mt) || 0), 0)

      const totalOutwardToday = (dispatches || [])
        .filter((d) => d.dispatch_date === todayStr)
        .reduce((sum, d) => sum + (Number(d.bill_wt_mt) || 0), 0)

      // Yesterday (IST), for the day-on-day comparison
      const yesterdayDate = new Date(`${todayStr}T00:00:00Z`)
      yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1)
      const yesterdayStr = yesterdayDate.toISOString().slice(0, 10)
      const totalInwardYesterday = (invTxns || [])
        .filter((t) => t.transaction_date === yesterdayStr)
        .reduce((sum, t) => sum + (Number(t.weight_mt) || 0), 0)
      const totalOutwardYesterday = (dispatches || [])
        .filter((d) => d.dispatch_date === yesterdayStr)
        .reduce((sum, d) => sum + (Number(d.bill_wt_mt) || 0), 0)

      // Last 7 days including today (IST)
      const weekStart = new Date()
      weekStart.setDate(weekStart.getDate() - 6)
      const weekStartStr = weekStart.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      const totalInwardWeek = (invTxns || [])
        .filter((t) => t.transaction_date >= weekStartStr)
        .reduce((sum, t) => sum + (Number(t.weight_mt) || 0), 0)
      const totalOutwardWeek = (dispatches || [])
        .filter((d) => d.dispatch_date >= weekStartStr)
        .reduce((sum, d) => sum + (Number(d.bill_wt_mt) || 0), 0)

      const totalInwardAll = (invTxns || []).reduce((sum, t) => sum + (Number(t.weight_mt) || 0), 0)
      const totalOutwardAll = (dispatches || []).reduce((sum, d) => sum + (Number(d.bill_wt_mt) || 0), 0)

      const lorriesSet = new Set<string>()
      ;(invTxns || []).forEach((t) => {
        if (t.transaction_date === todayStr && t.lorry_number) lorriesSet.add(t.lorry_number)
      })
      ;(dispatches || []).forEach((d) => {
        if (d.dispatch_date === todayStr && d.lorry_no) lorriesSet.add(d.lorry_no)
      })

      // The same bills as the Open tab of the Bills page (money roles only)
      /** Null when the bills could not be read: show that, never 0. */
      let pendingBills: number | null = null
      if (canSeeMoney(role)) {
        pendingBills = await fetchBillSettlements().then(
          (bills) => bills.filter((b) => isOpenBill(b, role === 'admin')).length,
          () => null
        )
      }

      const inwardTripsToday = (invTxns || []).filter((t) => t.transaction_date === todayStr).length
      const outwardTripsToday = (dispatches || []).filter((d) => d.dispatch_date === todayStr).length

      const kpis = {
        inwardTripsToday,
        outwardTripsToday,
        pendingBills,
        totalInwardToday: Number(totalInwardToday.toFixed(3)),
        totalOutwardToday: Number(totalOutwardToday.toFixed(3)),
        totalInwardWeek: Number(totalInwardWeek.toFixed(3)),
        totalOutwardWeek: Number(totalOutwardWeek.toFixed(3)),
        totalInwardYesterday: Number(totalInwardYesterday.toFixed(3)),
        totalOutwardYesterday: Number(totalOutwardYesterday.toFixed(3)),
        stockChangeWeek: Number((totalInwardWeek - totalOutwardWeek).toFixed(3)),
        activeLorriesToday: lorriesSet.size,
      }

      // Recent unified transactions for table
      const recentTransactions = [
        ...(invTxns || []).map((t) => ({
          id: t.id,
          date: t.transaction_date,
          party: t.parties?.name || NOT_AVAILABLE,
          quality: t.quality_grades?.name || NOT_AVAILABLE,
          lorryNumber: t.lorry_number || '—',
          weight: Number(t.weight_mt) || 0,
          type: 'Inward' as const,
          status: 'Completed' as const,
        })),
        ...(dispatches || []).map((d) => ({
          id: d.id,
          date: d.dispatch_date,
          party: d.parties?.name || NOT_AVAILABLE,
          quality: d.quality_grades?.name || NOT_AVAILABLE,
          lorryNumber: d.lorry_no || '—',
          weight: Number(d.bill_wt_mt) || 0,
          type: 'Outward' as const,
          status: 'Completed' as const,
        })),
      ]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 10)

      const topSuppliers = (parties || [])
        .slice(0, 5)
        .map((p) => {
          const pInv = (invTxns || [])
            .filter((t) => t.party_id === p.id)
            .reduce((sum, t) => sum + (Number(t.weight_mt) || 0), 0)
          return {
            name: p.name,
            volume: Number(pInv.toFixed(2)),
          }
        })

      // Group last 7 days for trend
      const dailyTrendMap = new Map<string, { total_inward: number; total_outward: number }>()
      for (let i = 6; i >= 0; i--) {
        const d = new Date()
        d.setDate(d.getDate() - i)
        const dStr = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
        dailyTrendMap.set(dStr, { total_inward: 0, total_outward: 0 })
      }
      ;(invTxns || []).forEach((t) => {
        if (dailyTrendMap.has(t.transaction_date)) {
          dailyTrendMap.get(t.transaction_date)!.total_inward += Number(t.weight_mt) || 0
        }
      })
      ;(dispatches || []).forEach((d) => {
        if (dailyTrendMap.has(d.dispatch_date)) {
          dailyTrendMap.get(d.dispatch_date)!.total_outward += Number(d.bill_wt_mt) || 0
        }
      })
      const dailyTrend = Array.from(dailyTrendMap.entries()).map(([date, vals]) => ({
        date,
        total_inward: Number(vals.total_inward.toFixed(2)),
        total_outward: Number(vals.total_outward.toFixed(2)),
      }))

      // Month grouped
      const monthlyData = [
        {
          month: new Date().toLocaleString('default', { month: 'short' }),
          inward: Number(totalInwardAll.toFixed(2)),
          outward: Number(totalOutwardAll.toFixed(2)),
        },
      ]

      return {
        kpis,
        dailyTrend,
        monthlyData,
        topSuppliers,
        recentTransactions,
      }
    },
    staleTime: 30 * 1000,
  })

  // On its own, so a stock problem shows as "Not available" and leaves the other cards working.
  const stock = useQuery({ queryKey: STOCK_SUMMARY_KEY, queryFn: fetchStockSummary, staleTime: 30 * 1000 })

  const refresh = async () => {
    setManualLoading(true)
    await Promise.all([query.refetch(), stock.refetch()])
    setManualLoading(false)
  }

  const defaultData = {
    kpis: {
      inwardTripsToday: 0,
      outwardTripsToday: 0,
      totalInwardToday: 0,
      totalOutwardToday: 0,
      pendingBills: null,
      totalInwardWeek: 0,
      totalOutwardWeek: 0,
      totalInwardYesterday: 0,
      totalOutwardYesterday: 0,
      stockChangeWeek: 0,
      activeLorriesToday: 0,
    },
    dailyTrend: [],
    monthlyData: [],
    topSuppliers: [],
    recentTransactions: [],
  }

  return {
    data: query.data || defaultData,
    stock: {
      grades: stock.data ?? [],
      /** Null when stock could not be read: show that, never 0. */
      totalMt: stock.data ? stockTotal(stock.data) : null,
      isLoading: stock.isLoading,
      error: stock.data ? null : stock.error,
      retry: () => void stock.refetch(),
    },
    isLoading: query.isLoading || manualLoading,
    isRefetching: query.isRefetching || manualLoading,
    refetch: refresh,
  }
}

export default useDashboard
