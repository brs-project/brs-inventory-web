import { Layers } from 'lucide-react'

interface QualityItem {
  name: string
  value: number
  color?: string
}

interface QualityPieChartProps {
  data: QualityItem[]
  isLoading?: boolean
}

const BARS = ['from-[#0F766E] to-[#10B981]', 'from-[#65A30D] to-[#A3E635]', 'from-[#0F5132] to-[#0F766E]', 'from-[#D97706] to-[#FBBF24]', 'from-[#7C3AED] to-[#A78BFA]', 'from-[#0369A1] to-[#38BDF8]']
const fmt = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

/** Stock by grade as sorted horizontal bars with the MT value at the end. */
export function QualityPieChart({ data, isLoading }: QualityPieChartProps) {
  const sorted = [...data].sort((a, b) => b.value - a.value)
  const top = sorted.slice(0, 6)
  const rest = sorted.slice(6).reduce((s, g) => s + g.value, 0)
  const rows = rest > 0 ? [...top, { name: 'Other', value: rest }] : top
  const max = Math.max(...rows.map((r) => r.value), 1)

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <h2 className="text-[15px] font-semibold text-slate-900">Stock by Grade</h2>
      <p className="mt-0.5 text-[13px] text-slate-500">MT in the yard now.</p>

      <div className="mt-4 space-y-3">
        {isLoading ? (
          <div className="h-40 animate-pulse rounded-md bg-slate-100" />
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-slate-500">No stock in the yard.</p>
        ) : (
          rows.map((r, i) => (
            <div key={r.name}>
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="truncate text-slate-800">{r.name}</span>
                <span className="shrink-0 tabular-nums text-slate-700">{fmt(r.value)}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-[#F1F6F4]">
                <div
                  className={`h-2 rounded-full bg-gradient-to-r ${r.name === 'Other' ? 'from-slate-400 to-slate-300' : BARS[i % BARS.length]}`}
                  style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }}
                />
              </div>
            </div>
          ))
        )}
      </div>

      {!isLoading && rows.length > 0 && (
        <div className="mt-4 flex items-center justify-between rounded-lg bg-[#E6F6F0] px-3 py-2.5 text-[13px] font-semibold text-slate-900">
          <span className="inline-flex items-center gap-2">
            <Layers aria-hidden="true" className="h-4 w-4 text-[#0F5132]" />
            Total Stock
          </span>
          <span className="tabular-nums">{fmt(rows.reduce((t, r) => t + r.value, 0))} MT</span>
        </div>
      )}
    </section>
  )
}

export default QualityPieChart
