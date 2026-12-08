import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts'
import { format, parseISO, isValid } from 'date-fns'

interface DailyTrendItem {
  date: string
  total_inward: number
  total_outward: number
}

interface InwardOutwardChartProps {
  data: DailyTrendItem[]
  isLoading?: boolean
}

const label = (d: string) => {
  const p = parseISO(d)
  return isValid(p) ? format(p, 'dd MMM') : d
}

export function InwardOutwardChart({ data, isLoading }: InwardOutwardChartProps) {
  const hasData = data.some((d) => d.total_inward > 0 || d.total_outward > 0)

  return (
    <section className="rounded-md border border-slate-200 bg-white p-4">
      <h2 className="text-[15px] font-semibold text-slate-900">Inward and dispatch, last 7 days</h2>
      <p className="mt-0.5 text-[13px] text-slate-500">MT per day.</p>

      <div className="mt-3 flex items-center gap-4 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-primary" /> Inward
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-slate-400" /> Dispatch
        </span>
      </div>

      <div className="mt-2 h-60">
        {isLoading ? (
          <div className="h-full animate-pulse rounded-md bg-slate-100" />
        ) : !hasData ? (
          <p className="flex h-full items-center justify-center text-[13px] text-slate-500">
            No movement in the last 7 days.
          </p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barGap={2}>
              <CartesianGrid vertical={false} stroke="#E7E5E0" />
              <XAxis dataKey="date" tickFormatter={label} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#6B6A66' }} />
              <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#6B6A66' }} width={44} />
              <Tooltip
                cursor={{ fill: '#F3F2EE' }}
                labelFormatter={(d) => label(String(d))}
                formatter={(v, name) => [`${Number(v).toFixed(3)} MT`, name === 'total_inward' ? 'Inward' : 'Dispatch']}
                contentStyle={{ borderRadius: 6, border: '1px solid #E7E5E0', boxShadow: 'none', fontSize: 12 }}
              />
              <Bar dataKey="total_inward" fill="#27476E" radius={[2, 2, 0, 0]} maxBarSize={22} />
              <Bar dataKey="total_outward" fill="#A8A69F" radius={[2, 2, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  )
}

export default InwardOutwardChart
