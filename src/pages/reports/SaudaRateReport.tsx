import { useState, useEffect, useMemo, useCallback } from 'react'
import { Loader2 } from 'lucide-react'
import { format, startOfMonth } from 'date-fns'
import { toast } from 'sonner'
import { supabase } from '@/services/supabaseClient'
import { exportToCSV } from '@lib/exportCSV'
import { PageHeader } from '@components/ui/PageHeader'
import { DateRangePicker } from '@components/ui/DateRangePicker'

export interface SaudaReportItem {
  qualityGradeId: string | null
  scrapGradeName: string
  hsnCode: string
  totalDeals: number
  totalVolumeMt: number
  minSaudaRate: number
  maxSaudaRate: number
  weightedAvgSaudaRate: number
  totalTurnoverValue: number
}

interface DetailDeal {
  billDate: string
  qualityGradeId: string | null
  itemName: string
  hsnCode: string
  qty: number
  saudaRate: number
  turnoverValue: number
}

export function SaudaRateReport() {
  const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const startOfMonthIST = format(startOfMonth(new Date()), 'yyyy-MM-dd')

  const [loading, setLoading] = useState<boolean>(true)
  const [deals, setDeals] = useState<DetailDeal[]>([])
  const [gradesList, setGradesList] = useState<{ id: string; name: string }[]>([])

  // Filters
  const [selectedGrade, setSelectedGrade] = useState<string>('all')
  const [dateFrom, setDateFrom] = useState<string>(startOfMonthIST)
  const [dateTo, setDateTo] = useState<string>(todayIST)
  const [searchQuery, setSearchQuery] = useState<string>('')

  // Load data from Supabase
  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [detailsRes, gradesRes] = await Promise.all([
        supabase
          .from('view_rate_difference_details')
          .select('bill_date, quality_grade_id, item_name, hsn_code, qty, sauda_rate')
          .order('bill_date', { ascending: false }),
        supabase.from('quality_grades').select('id, name').order('name'),
      ])

      if (detailsRes.error) throw detailsRes.error

      const mappedDeals: DetailDeal[] = (detailsRes.data || []).map((row) => {
        const qty = Number(row.qty || 0)
        const saudaRate = Number(row.sauda_rate || 0)
        return {
          billDate: row.bill_date || '',
          qualityGradeId: row.quality_grade_id || null,
          itemName: row.item_name || 'Scrap Material',
          hsnCode: row.hsn_code || '7204',
          qty,
          saudaRate,
          turnoverValue: qty * 1000 * saudaRate,
        }
      })

      setDeals(mappedDeals)
      if (gradesRes.data) setGradesList(gradesRes.data)
    } catch (err: any) {
      console.error('Error fetching Sauda report data:', err)
      toast.error('Could not load the report', {
        description: err.message || 'Check your connection and try again.',
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Filtered individual deals
  const filteredDeals = useMemo(() => {
    return deals.filter((deal) => {
      // Date filter
      if (dateFrom && deal.billDate < dateFrom) return false
      if (dateTo && deal.billDate > dateTo) return false

      // Grade filter
      if (selectedGrade !== 'all') {
        if (
          deal.qualityGradeId !== selectedGrade &&
          deal.itemName.toLowerCase() !== selectedGrade.toLowerCase()
        ) {
          return false
        }
      }

      // Free text search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim()
        const match =
          deal.itemName.toLowerCase().includes(q) ||
          deal.hsnCode.toLowerCase().includes(q) ||
          deal.billDate.includes(q)
        if (!match) return false
      }

      return true
    })
  }, [deals, dateFrom, dateTo, selectedGrade, searchQuery])

  // Aggregated table rows grouped by item/scrap grade
  const aggregatedRows = useMemo(() => {
    const map = new Map<
      string,
      {
        qualityGradeId: string | null
        scrapGradeName: string
        hsnCode: string
        totalDeals: number
        totalVolumeMt: number
        rates: number[]
        totalTurnoverValue: number
      }
    >()

    filteredDeals.forEach((deal) => {
      const key = deal.itemName
      if (!map.has(key)) {
        map.set(key, {
          qualityGradeId: deal.qualityGradeId,
          scrapGradeName: deal.itemName,
          hsnCode: deal.hsnCode,
          totalDeals: 0,
          totalVolumeMt: 0,
          rates: [],
          totalTurnoverValue: 0,
        })
      }
      const item = map.get(key)!
      item.totalDeals += 1
      item.totalVolumeMt += deal.qty
      item.rates.push(deal.saudaRate)
      item.totalTurnoverValue += deal.turnoverValue
    })

    return Array.from(map.values())
      .map((item): SaudaReportItem => {
        const minSaudaRate = item.rates.length > 0 ? Math.min(...item.rates) : 0
        const maxSaudaRate = item.rates.length > 0 ? Math.max(...item.rates) : 0
        const weightedAvgSaudaRate =
          item.totalVolumeMt > 0 ? item.totalTurnoverValue / (item.totalVolumeMt * 1000) : 0

        return {
          qualityGradeId: item.qualityGradeId,
          scrapGradeName: item.scrapGradeName,
          hsnCode: item.hsnCode,
          totalDeals: item.totalDeals,
          totalVolumeMt: item.totalVolumeMt,
          minSaudaRate,
          maxSaudaRate,
          weightedAvgSaudaRate,
          totalTurnoverValue: item.totalTurnoverValue,
        }
      })
      .sort((a, b) => b.totalTurnoverValue - a.totalTurnoverValue)
  }, [filteredDeals])

  // Top KPI Summary Cards
  const kpis = useMemo(() => {
    let totalDeals = 0
    let totalVolume = 0
    let totalTurnover = 0

    aggregatedRows.forEach((r) => {
      totalDeals += r.totalDeals
      totalVolume += r.totalVolumeMt
      totalTurnover += r.totalTurnoverValue
    })

    const weightedAvgSaudaRate = totalVolume > 0 ? totalTurnover / (totalVolume * 1000) : 0

    return {
      totalDeals,
      totalVolume,
      weightedAvgSaudaRate,
      totalTurnover,
    }
  }, [aggregatedRows])

  // Export to CSV
  const handleExportCSV = () => {
    if (aggregatedRows.length === 0) {
      toast.warning('Nothing to export for this range')
      return
    }

    const exportData = aggregatedRows.map((r) => ({
      'Item / Scrap Grade': r.scrapGradeName,
      'HSN Code': r.hsnCode,
      'Total Deals': r.totalDeals,
      'Total Volume (MT)': r.totalVolumeMt.toFixed(3),
      'Lowest agreed rate (INR/kg)': r.minSaudaRate.toFixed(2),
      'Highest agreed rate (INR/kg)': r.maxSaudaRate.toFixed(2),
      'Average agreed rate (INR/kg)': r.weightedAvgSaudaRate.toFixed(2),
      'Total Turnover Value (INR)': r.totalTurnoverValue.toFixed(2),
    }))

    exportToCSV(exportData, `Sauda_Rate_Report_${dateFrom}_to_${dateTo}`)
  }

  const lab = 'mb-1 block text-sm font-medium text-slate-700'
  const inp =
    'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30'
  const money = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const th = 'px-3 py-2 text-sm font-medium text-slate-700'

  return (
    <div className="space-y-4">
      <div className="hidden print:block">
        <p className="text-[13pt] font-semibold">BRS Metals Enterprise</p>
        <p className="text-[16pt] font-semibold">Agreed rate report</p>
        <p className="text-[10pt] tabular-nums">
          {dateFrom && dateTo ? `${dateFrom} to ${dateTo}` : 'All dates'} · printed {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}
        </p>
      </div>
      <PageHeader
        className="print:hidden"
        title="Agreed rate report"
        subtitle="What each grade was bought for, by grade."
        actions={
          <>
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="h-[38px] cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="h-[38px] cursor-pointer rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Export CSV
            </button>
          </>
        }
      />

      <div className="flex flex-wrap items-end gap-4 print:hidden">
        <DateRangePicker value={{ from: dateFrom, to: dateTo }} onChange={(r) => { setDateFrom(r.from); setDateTo(r.to) }} />
        <div className="w-56">
          <label htmlFor="r-grade" className={lab}>Grade</label>
          <select id="r-grade" value={selectedGrade} onChange={(e) => setSelectedGrade(e.target.value)} className={inp}>
            <option value="all">All grades</option>
            {gradesList.map((g) => (
              <option key={g.id} value={g.name}>{g.name}</option>
            ))}
          </select>
        </div>
        <div className="w-56">
          <label htmlFor="r-search" className={lab}>Search</label>
          <input id="r-search" type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Grade or HSN" className={inp} />
        </div>
      </div>

      <p className="text-sm tabular-nums text-slate-700">
        {kpis.totalDeals} deals · {kpis.totalVolume.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} MT · average {money(kpis.weightedAvgSaudaRate)}/kg · total {money(kpis.totalTurnover)}
      </p>

      {loading ? (
        <p role="status" className="flex items-center gap-2 py-10 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      ) : aggregatedRows.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs py-12 text-center">
          <p className="text-base font-semibold text-slate-900">No deals in this range</p>
          <p className="mt-1 text-sm text-slate-600">Change the dates or clear the grade and search.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full border-collapse text-sm tabular-nums">
            <thead>
              <tr className="border-b border-slate-200 text-left">
                <th className={th}>Grade</th>
                <th className={th}>HSN</th>
                <th className={`${th} text-right`}>Deals</th>
                <th className={`${th} text-right`}>Weight (MT)</th>
                <th className={`${th} text-right`}>Lowest (₹/kg)</th>
                <th className={`${th} text-right`}>Highest (₹/kg)</th>
                <th className={`${th} text-right`}>Average (₹/kg)</th>
                <th className={`${th} text-right`}>Value (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {aggregatedRows.map((row) => (
                <tr key={row.scrapGradeName} className="hover:bg-slate-50">
                  <td className="px-3 py-2 text-slate-900">{row.scrapGradeName}</td>
                  <td className="px-3 py-2 font-id text-slate-700">{row.hsnCode}</td>
                  <td className="px-3 py-2 text-right">{row.totalDeals}</td>
                  <td className="px-3 py-2 text-right">{row.totalVolumeMt.toFixed(3)}</td>
                  <td className="px-3 py-2 text-right">{row.minSaudaRate.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                  <td className="px-3 py-2 text-right">{row.maxSaudaRate.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                  <td className="px-3 py-2 text-right">{row.weightedAvgSaudaRate.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                  <td className="px-3 py-2 text-right">{row.totalTurnoverValue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 font-semibold text-slate-900">
                <td colSpan={2} className="px-3 py-2">Total ({aggregatedRows.length} grades)</td>
                <td className="px-3 py-2 text-right">{kpis.totalDeals}</td>
                <td className="px-3 py-2 text-right">{kpis.totalVolume.toFixed(3)}</td>
                <td colSpan={2}></td>
                <td className="px-3 py-2 text-right">{kpis.weightedAvgSaudaRate.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                <td className="px-3 py-2 text-right">{kpis.totalTurnover.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}

export default SaudaRateReport
