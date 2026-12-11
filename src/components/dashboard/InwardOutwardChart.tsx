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
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-md shadow-slate-900/5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="text-base font-bold text-slate-900">Inward & Dispatch Movement (Last 7 Days)</h2>
        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#0F5132]" /> Inward
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#84CC16]" /> Dispatch
          </span>
        </div>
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
              <defs>
                <linearGradient id="gIn" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0F766E" />
                  <stop offset="100%" stopColor="#0F5132" />
                </linearGradient>
                <linearGradient id="gOut" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#A3E635" />
                  <stop offset="100%" stopColor="#65A30D" />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#DCE6E2" strokeDasharray="4 4" />
              <XAxis dataKey="date" tickFormatter={label} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#64748B' }} />
              <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#64748B' }} width={44} />
              <Tooltip
                cursor={{ fill: '#F1F6F4' }}
                labelFormatter={(d) => label(String(d))}
                formatter={(v, name) => [`${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} MT`, String(name)]}
                contentStyle={{ borderRadius: 8, border: '1px solid #DCE6E2', boxShadow: 'none', fontSize: 12, fontVariantNumeric: 'tabular-nums' }}
              />
              <Bar dataKey="total_inward" name="Inward" fill="url(#gIn)" radius={[4, 4, 0, 0]} maxBarSize={30} />
              <Bar dataKey="total_outward" name="Dispatch" fill="url(#gOut)" radius={[4, 4, 0, 0]} maxBarSize={30} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  )
}

export default InwardOutwardChart
