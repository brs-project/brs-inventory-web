import { formatISTDate } from '@lib/dateUtils'
import { NO_AMOUNT, partySplit, varianceFigures, type AgreedRateDeal, type VarianceFigures } from '@lib/agreedRateReport'
import { NOT_RATED } from '@lib/agreedRate'

const inr = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const rate = (n: number | null, none = NOT_RATED) => (n === null ? none : inr(n))
const signed = (n: number) => `${n < 0 ? '−' : n > 0 ? '+' : ''}₹${inr(Math.abs(n))}`
const tone = (n: number) => (n < 0 ? 'text-red-700' : n > 0 ? 'text-blue-700' : 'text-slate-700')

/** The net, always with both sides under it. Whole differences, paid or not, so never worded as money still owed. */
export function VarianceCell({ v }: { v: VarianceFigures }) {
  if (v.netVariance === null) return <>{NO_AMOUNT}</>
  return (
    <>
      <span className={`whitespace-nowrap ${tone(v.netVariance)}`}>{signed(v.netVariance)}</span>
      <div className="whitespace-nowrap text-xs font-normal text-slate-500">Under-billed ₹{inr(v.underBilled)} · Over-billed ₹{inr(v.overBilled)}</div>
    </>
  )
}

/** One grade opened up: the split by party, then every deal behind it. */
export function AgreedRateDrillDown({ grade, deals }: { grade: string; deals: AgreedRateDeal[] }) {
  const th = 'px-3 py-1.5 text-xs font-medium text-slate-600'
  const num = 'px-3 py-1.5 text-right'
  const sorted = [...deals].sort((a, b) => b.billDate.localeCompare(a.billDate))
  return (
    <div className="space-y-4 border-l-2 border-emerald-700 bg-slate-50 p-3 text-sm tabular-nums">
      <table aria-label={`${grade} by party`} className="w-full bg-white">
        <thead><tr className="border-b border-slate-200 text-left">
          <th className={th}>Party</th><th className={`${th} text-right`}>Deals</th><th className={`${th} text-right`}>Weight (MT)</th>
          <th className={`${th} text-right`}>Wtd Avg (₹/kg)</th><th className={`${th} text-right`}>Avg Billed (₹/kg)</th><th className={`${th} text-right`}>Net Variance (₹)</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {partySplit(deals).map((p) => (
            <tr key={p.partyId}>
              <td className="px-3 py-1.5">{p.partyName}</td><td className={num}>{p.deals}</td><td className={num}>{p.volumeMt.toFixed(3)}</td>
              <td className={num}>{rate(p.avgAgreedRate)}</td><td className={num}>{rate(p.avgBillRate, NO_AMOUNT)}</td><td className={num}><VarianceCell v={p} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="max-h-96 overflow-y-auto print:max-h-none">
        <table aria-label={`${grade} deals`} className="w-full bg-white">
          <thead><tr className="border-b border-slate-200 text-left">
            <th className={th}>Date</th><th className={th}>Party</th><th className={th}>Lorry</th><th className={`${th} text-right`}>Weight (MT)</th>
            <th className={`${th} text-right`}>Agreed (₹/kg)</th><th className={`${th} text-right`}>Billed (₹/kg)</th><th className={`${th} text-right`}>Variance (₹)</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {sorted.map((d) => (
              <tr key={d.billId}>
                <td className="whitespace-nowrap px-3 py-1.5">{formatISTDate(d.billDate)}</td><td className="px-3 py-1.5">{d.partyName}</td><td className="px-3 py-1.5 font-id">{d.lorryNo ?? '—'}</td>
                <td className={num}>{d.qty.toFixed(3)}</td><td className={num}>{rate(d.saudaRate)}</td><td className={num}>{rate(d.billRate, 'Not entered')}</td>
                <td className={num}>{d.variance === null ? NO_AMOUNT : <span className={`whitespace-nowrap ${tone(d.variance)}`}>{signed(d.variance)}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Average billed rate, saying how many bills could not be counted. */
export function AvgBilledCell({ deals }: { deals: AgreedRateDeal[] }) {
  const v = varianceFigures(deals)
  return (
    <>
      {rate(v.avgBillRate, NO_AMOUNT)}
      {v.noInvoiceRate > 0 && v.avgBillRate !== null && <div className="text-xs font-normal text-slate-500">{v.noInvoiceRate} without an invoice rate, left out</div>}
    </>
  )
}
