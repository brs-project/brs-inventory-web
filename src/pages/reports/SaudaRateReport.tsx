import { Fragment, useState, useEffect, useMemo, useCallback } from 'react'
import { ChevronRight, Loader2 } from 'lucide-react'
import { format, startOfMonth } from 'date-fns'
import { toast } from 'sonner'
import { supabase } from '@/services/supabaseClient'
import { fetchRateDifferenceDetails } from '@/services/reportService'
import { exportToCSV } from '@lib/exportCSV'
import { formatISTDate } from '@lib/dateUtils'
import { errorText } from '@lib/errorText'
import { ErrorState } from '@components/ui/ErrorState'
import { NOT_RATED, excludedNote } from '@lib/agreedRate'
import { aggregateAgreedRates, agreedRateExportRows, agreedRateTotals, toAgreedRateDeal, varianceFigures, type AgreedRateDeal } from '@lib/agreedRateReport'
import { AgreedRateDrillDown, AvgBilledCell, VarianceCell } from '@components/reports/AgreedRateDrillDown'
import { PageHeader } from '@components/ui/PageHeader'
import { DateRangePicker } from '@components/ui/DateRangePicker'

export function SaudaRateReport() {
  const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const startOfMonthIST = format(startOfMonth(new Date()), 'yyyy-MM-dd')

  const [loading, setLoading] = useState<boolean>(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [deals, setDeals] = useState<AgreedRateDeal[]>([])
  const [gradesList, setGradesList] = useState<{ id: string; name: string }[]>([])

  // Filters
  const [selectedGrade, setSelectedGrade] = useState<string>('all')
  const [dateFrom, setDateFrom] = useState<string>(startOfMonthIST)
  const [dateTo, setDateTo] = useState<string>(todayIST)
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [openGrade, setOpenGrade] = useState<string | null>(null)

  // Load data from Supabase
  const loadData = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      // Through the Admin-only function: the view behind it is closed to every signed-in user, Admin included.
      const [details, gradesRes] = await Promise.all([
        fetchRateDifferenceDetails(),
        supabase.from('quality_grades').select('id, name').order('name'),
      ])

      if (gradesRes.error) throw gradesRes.error

      setDeals(details.map(toAgreedRateDeal))
      setGradesList(gradesRes.data ?? [])
    } catch (err) {
      console.error('Error fetching Sauda report data:', err)
      setLoadError(errorText(err, 'Check your connection and try again.'))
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
  const aggregatedRows = useMemo(() => aggregateAgreedRates(filteredDeals), [filteredDeals])

  // Top KPI Summary Cards
  const kpis = useMemo(() => agreedRateTotals(aggregatedRows), [aggregatedRows])

  // Export to CSV
  const handleExportCSV = () => {
    if (aggregatedRows.length === 0) {
      toast.warning('Nothing to export for this range')
      return
    }

    const exportData = agreedRateExportRows(aggregatedRows, filteredDeals)

    exportToCSV(exportData, `Sauda_Rate_Report_${dateFrom}_to_${dateTo}`)
  }

  const lab = 'mb-1 block text-sm font-medium text-slate-700'
  const inp =
    'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30'
  const money = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const plain = (n: number | null) => (n === null ? NOT_RATED : n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  const th = 'px-3 py-2 text-sm font-medium text-slate-700'

  return (
    <div className="space-y-4">
      <div className="hidden print:block">
        <p className="text-[13pt] font-semibold">BRS Metals Enterprise</p>
        <p className="text-[16pt] font-semibold">Agreed rate report</p>
        <p className="text-[10pt] tabular-nums">
          {dateFrom && dateTo ? `${formatISTDate(dateFrom)} to ${formatISTDate(dateTo)}` : 'All dates'} · printed {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}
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
              disabled={!!loadError}
              className="disabled:cursor-not-allowed disabled:opacity-50 h-[38px] cursor-pointer rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700"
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

      {!loadError && <p className="text-sm tabular-nums text-slate-700">
        {kpis.totalDeals} deals · {kpis.totalVolume.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} MT · wtd avg {kpis.weightedAvgSaudaRate === null ? NOT_RATED : `${money(kpis.weightedAvgSaudaRate)}/kg`} · total {money(kpis.totalTurnover)}
        {kpis.unratedDeals > 0 && <strong> · {excludedNote(kpis.unratedDeals)} of the rates and value</strong>}
      </p>}

      {loading ? (
        <p role="status" className="flex items-center gap-2 py-10 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      ) : loadError ? (
        <ErrorState title="Could not load the report" error={loadError} onRetry={loadData} />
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
                <th className={`${th} text-right`}>Wtd Avg (₹/kg)</th>
                <th className={`${th} text-right`}>Avg Billed (₹/kg)</th>
                <th className={`${th} text-right`}>Net Variance (₹)</th>
                <th className={`${th} text-right`}>Value (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {aggregatedRows.map((row) => {
                const rowDeals = filteredDeals.filter((d) => d.itemName === row.scrapGradeName)
                const open = openGrade === row.scrapGradeName
                const toggle = () => setOpenGrade(open ? null : row.scrapGradeName)
                return (
                <Fragment key={row.scrapGradeName}>
                <tr onClick={toggle} className="cursor-pointer hover:bg-slate-50">
                  <td className="px-3 py-2 text-slate-900">
                    <button type="button" aria-expanded={open} onClick={(e) => { e.stopPropagation(); toggle() }} className="print-keep inline-flex items-center gap-1 text-left font-medium text-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40">
                      <ChevronRight aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform print:hidden ${open ? 'rotate-90' : ''}`} />
                      {row.scrapGradeName}
                    </button>
                  </td>
                  <td className="px-3 py-2 font-id text-slate-700">{row.hsnCode}</td>
                  <td className="px-3 py-2 text-right">{row.totalDeals}</td>
                  <td className="px-3 py-2 text-right">{row.totalVolumeMt.toFixed(3)}</td>
                  <td className="px-3 py-2 text-right">{plain(row.minSaudaRate)}</td>
                  <td className="px-3 py-2 text-right">{plain(row.maxSaudaRate)}</td>
                  <td className="px-3 py-2 text-right">{plain(row.weightedAvgSaudaRate)}
                    {row.unratedDeals > 0 && row.weightedAvgSaudaRate !== null && <div className="text-xs text-slate-500">{excludedNote(row.unratedDeals)}</div>}
                  </td>
                  <td className="px-3 py-2 text-right"><AvgBilledCell deals={rowDeals} /></td>
                  <td className="px-3 py-2 text-right"><VarianceCell v={varianceFigures(rowDeals)} /></td>
                  <td className="px-3 py-2 text-right">{row.weightedAvgSaudaRate === null ? NOT_RATED : row.totalTurnoverValue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                </tr>
                {open && (
                  <tr>
                    <td colSpan={10} className="p-0"><AgreedRateDrillDown grade={row.scrapGradeName} deals={rowDeals} /></td>
                  </tr>
                )}
                </Fragment>
                )
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 font-semibold text-slate-900">
                <td colSpan={2} className="px-3 py-2">Total ({aggregatedRows.length} grades)</td>
                <td className="px-3 py-2 text-right">{kpis.totalDeals}</td>
                <td className="px-3 py-2 text-right">{kpis.totalVolume.toFixed(3)}</td>
                <td colSpan={2}></td>
                <td className="px-3 py-2 text-right">{plain(kpis.weightedAvgSaudaRate)}</td>
                <td className="px-3 py-2 text-right"><AvgBilledCell deals={filteredDeals} /></td>
                <td className="px-3 py-2 text-right"><VarianceCell v={varianceFigures(filteredDeals)} /></td>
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
