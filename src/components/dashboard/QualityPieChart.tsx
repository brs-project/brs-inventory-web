import { Layers } from 'lucide-react'
import { ErrorState } from '@components/ui/ErrorState'
import { formatStockMt, stockTotal, type GradeStock } from '@lib/stockSummary'

interface QualityPieChartProps {
  data: GradeStock[]
  /** The same total as the Yard Stock card. Null when stock could not be read. */
  totalMt: number | null
  isLoading?: boolean
  error?: Error | null
  onRetry?: () => void
}

const BARS = ['from-[#0F766E] to-[#10B981]', 'from-[#65A30D] to-[#A3E635]', 'from-[#0F5132] to-[#0F766E]', 'from-[#D97706] to-[#FBBF24]', 'from-[#7C3AED] to-[#A78BFA]', 'from-[#0369A1] to-[#38BDF8]']

/** Stock by grade as sorted horizontal bars with the MT value at the end. A grade below zero always has its own row. */
export function QualityPieChart({ data, totalMt, isLoading, error, onRetry }: QualityPieChartProps) {
  const sorted = data.map((g) => ({ name: g.gradeName, value: g.closingMt })).sort((a, b) => b.value - a.value)
  const inStock = sorted.filter((g) => g.value > 0)
  const rest = stockTotal(inStock.slice(6).map((g) => ({ closingMt: g.value })))
  const rows = [...inStock.slice(0, 6), ...(rest > 0 ? [{ name: 'Other', value: rest }] : []), ...sorted.filter((g) => g.value < 0)]
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1)

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-md shadow-slate-900/5">
      <h2 className="text-base font-bold text-slate-900">Stock by Grade</h2>

      <div className="mt-3 space-y-3.5">
        {isLoading ? (
          <div className="h-40 animate-pulse rounded-md bg-slate-100" />
        ) : error ? (
          <ErrorState error={error} onRetry={onRetry} title="Stock not available" />
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-slate-500">No stock in the yard.</p>
        ) : (
          rows.map((r, i) => (
            <div key={r.name}>
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="truncate text-slate-800">{r.name}</span>
                <span className={`shrink-0 font-mono tabular-nums ${r.value < 0 ? 'font-semibold text-red-700' : 'text-slate-700'}`}>{formatStockMt(r.value)} MT</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-[#F1F6F4]">
                <div
                  className={`h-2 rounded-full bg-gradient-to-r ${r.value < 0 ? 'from-red-600 to-red-400' : r.name === 'Other' ? 'from-slate-400 to-slate-300' : BARS[i % BARS.length]}`}
                  style={{ width: `${Math.max(2, (Math.abs(r.value) / max) * 100)}%` }}
                />
              </div>
            </div>
          ))
        )}
      </div>

      {!isLoading && totalMt !== null && rows.length > 0 && (
        <div className="mt-4 flex items-center justify-between rounded-lg bg-gradient-to-r from-[#E6F6F0] to-[#D5F0E6] px-3 py-2.5 text-sm font-bold text-slate-900">
          <span className="inline-flex items-center gap-2">
            <Layers aria-hidden="true" className="h-4 w-4 text-[#0F5132]" />
            Total Stock
          </span>
          <span className="tabular-nums">{formatStockMt(totalMt)} MT</span>
        </div>
      )}
    </section>
  )
}

export default QualityPieChart
