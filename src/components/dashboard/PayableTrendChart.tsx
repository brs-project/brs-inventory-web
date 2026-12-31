import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { rupees } from '@lib/payables'
import { monthLabel, shortRupees } from '@lib/directorOverview'
import type { TrendMonth } from '../../types/directorOverview'

/** Checked for colour-blind readers against a white background. */
const COLOR = { purchase: '#047857', paid: '#0284C7', payable: '#B45309' }

function Key({ color, line, children }: { color: string; line?: boolean; children: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className={line ? 'h-0.5 w-4 rounded-full' : 'h-2.5 w-2.5 rounded-sm'} style={{ background: color }} /> {children}
    </span>
  )
}

/** Bars: what happened in the month. Line: what was owed when it ended. One rupee scale. */
export function PayableTrendChart({ data }: { data: (Omit<TrendMonth, 'payable'> & { payable: number | null })[] }) {
  return (
    <div aria-hidden="true">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-slate-600">
        <Key color={COLOR.purchase}>Purchase value</Key>
        <Key color={COLOR.paid}>Paid</Key>
        <Key color={COLOR.payable} line>Payable at month end</Key>
      </div>
      <div className="mt-2 h-60">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2}>
            <CartesianGrid vertical={false} stroke="#E2E8F0" />
            <XAxis dataKey="month" tickFormatter={(m: string) => monthLabel(m).slice(0, 3)} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#475569' }} />
            <YAxis tickFormatter={shortRupees} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#475569' }} width={56} />
            <Tooltip
              cursor={{ fill: '#F1F6F4' }}
              labelFormatter={(m) => monthLabel(String(m))}
              formatter={(v, name) => [rupees(Number(v)), String(name)]}
              contentStyle={{ borderRadius: 8, border: '1px solid #DCE6E2', boxShadow: 'none', fontSize: 12, fontVariantNumeric: 'tabular-nums' }}
              itemStyle={{ color: '#0F172A' }}
            />
            <Bar dataKey="invoice_value" name="Purchase value" fill={COLOR.purchase} radius={[4, 4, 0, 0]} maxBarSize={24} />
            <Bar dataKey="paid" name="Paid" fill={COLOR.paid} radius={[4, 4, 0, 0]} maxBarSize={24} />
            <Line dataKey="payable" name="Payable at month end" stroke={COLOR.payable} strokeWidth={2} dot={{ r: 4, fill: COLOR.payable, stroke: '#fff', strokeWidth: 2 }} activeDot={{ r: 5 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
