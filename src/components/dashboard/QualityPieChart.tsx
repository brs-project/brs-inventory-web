interface QualityItem {
  name: string
  value: number
  color?: string
}

interface QualityPieChartProps {
  data: QualityItem[]
  isLoading?: boolean
  overDispatched?: { name: string; shortBy: number }[]
}

const fmt = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

/** Stock by grade as sorted horizontal bars with the MT value at the end. */
export function QualityPieChart({ data, isLoading, overDispatched = [] }: QualityPieChartProps) {
  const sorted = [...data].sort((a, b) => b.value - a.value)
  const top = sorted.slice(0, 6)
  const rest = sorted.slice(6).reduce((s, g) => s + g.value, 0)
  const rows = rest > 0 ? [...top, { name: 'Other', value: rest }] : top
  const max = Math.max(...rows.map((r) => r.value), 1)

  return (
    <section className="rounded-md border border-slate-200 bg-white p-4">
      <h2 className="text-[15px] font-semibold text-slate-900">Stock by grade</h2>
      <p className="mt-0.5 text-[13px] text-slate-500">MT in the yard now.</p>

      <div className="mt-4 space-y-3">
        {isLoading ? (
          <div className="h-40 animate-pulse rounded-md bg-slate-100" />
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-slate-500">No stock in the yard.</p>
        ) : (
          rows.map((r) => (
            <div key={r.name}>
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="truncate text-slate-800">{r.name}</span>
                <span className="shrink-0 tabular-nums text-slate-700">{fmt(r.value)}</span>
              </div>
              <div className="mt-1 h-2 rounded-sm bg-slate-100">
                <div
                  className={`h-2 rounded-sm ${r.name === 'Other' ? 'bg-slate-400' : 'bg-primary'}`}
                  style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }}
                />
              </div>
            </div>
          ))
        )}
      </div>

      {overDispatched.length > 0 && (
        <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
          Sent out more than received: {overDispatched.map((g) => `${g.name} (${g.shortBy} MT)`).join(', ')}. The Yard stock number already subtracts this.
        </p>
      )}
    </section>
  )
}

export default QualityPieChart
