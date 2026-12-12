import { useMemo, useState } from 'react'
import { Printer, Download } from 'lucide-react'
import { PageHeader } from '@components/ui/PageHeader'
import { DateRangePicker, todayIST, type DateRange } from '@components/ui/DateRangePicker'
import { ErrorState } from '@components/ui/ErrorState'
import { EmptyState } from '@components/ui/EmptyState'
import { Skeleton } from '@components/ui/Skeleton'
import { SearchableSelect } from '@components/inventory/SearchableSelect'
import { exportToCSV } from '@lib/exportCSV'
import { formatISTDate } from '@lib/dateUtils'
import { cn } from '@lib/utils'
import { useRateDiffReport } from '@/hooks/useRateDiffReport'
import {
  applyFilters,
  DIRECTION_LABEL,
  groupByParty,
  summarize,
  type ContractStatus,
  type Direction,
  type ReportFilters,
  type ReportRow,
} from '@lib/rateDiffReport'
import type { PartyLite } from '@/services/rateDiffReportService'

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const num3 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 3 })

/** Signed rupees, e.g. "−₹20,000.00". The minus is a real minus sign so it lines up in tables. */
const money = (n: number): string => `${n < 0 ? '−' : n > 0 ? '+' : ''}₹${inr.format(Math.abs(n))}`
const rate = (n: number): string => (n < 0 ? '−' : '') + inr.format(Math.abs(n))

const partyLabel = (p: PartyLite | undefined): string => (p ? `${p.code} · ${p.name}${p.city ? ` · ${p.city}` : ''}` : 'Unknown firm')

const DIRECTION_STYLE: Record<Direction, string> = {
  actual_lower: 'bg-red-50 text-red-700 border-red-200',
  actual_higher: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  equal: 'bg-slate-50 text-slate-600 border-slate-200',
}

const CONTRACT_STYLE: Record<ContractStatus, { label: string; cls: string }> = {
  ok: { label: 'Matches slab', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  mismatch: { label: 'Differs from slab', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  missing: { label: 'No slab', cls: 'bg-red-50 text-red-700 border-red-200' },
}

const chip = 'inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium'
const selectCls =
  'h-9 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40'

function monthStartIST(): string {
  return `${todayIST().slice(0, 7)}-01`
}

type View = 'detail' | 'party'

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'neg' | 'pos' | 'warn' }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p
        className={cn(
          'mt-1 text-lg font-semibold tabular-nums text-slate-900',
          tone === 'neg' && 'text-red-700',
          tone === 'pos' && 'text-emerald-700',
          tone === 'warn' && 'text-amber-700'
        )}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 text-xs tabular-nums text-slate-500">{sub}</p>}
    </div>
  )
}

export function RateDiffQtyReport() {
  const [range, setRange] = useState<DateRange>({ from: monthStartIST(), to: todayIST() })
  const [filters, setFilters] = useState<ReportFilters>({ partyId: 'all', gradeId: 'all', billType: 'all', settlement: 'all', problemOnly: false })
  const [view, setView] = useState<View>('detail')

  const { rows, parties, grades, unit, isLoading, error, refetch } = useRateDiffReport(range.from, range.to)

  const partyById = useMemo(() => new Map(parties.map((p) => [p.id, p])), [parties])
  const gradeById = useMemo(() => new Map(grades.map((g) => [g.id, g.name])), [grades])
  const filtered = useMemo(() => applyFilters(rows, filters), [rows, filters])
  const totals = useMemo(() => summarize(filtered), [filtered])
  const groups = useMemo(() => groupByParty(filtered), [filtered])

  const partyOptions = useMemo(
    () => [{ value: 'all', label: 'All firms' }, ...parties.map((p) => ({ value: p.id, label: p.name, sublabel: `${p.code} · ${p.city}` }))],
    [parties]
  )

  const set = <K extends keyof ReportFilters>(k: K, v: ReportFilters[K]) => setFilters((f) => ({ ...f, [k]: v }))
  const qtyUnit = unit === '₹/MT' ? 'MT' : 'kg'

  const exportCsv = () => {
    if (view === 'party') {
      exportToCSV(
        groups.map((g) => ({
          firm: partyLabel(partyById.get(g.party_id)),
          bills: g.rows,
          quantity_mt: g.quantityMt,
          quantity_kg: g.quantityKg,
          negative: g.negative,
          positive: g.positive,
          net: g.net,
          missing_slab: g.missingSlab,
          differs_from_slab: g.mismatch,
        })),
        'rate_diff_x_qty_by_firm',
        [
          { key: 'firm', label: 'Firm' },
          { key: 'bills', label: 'Bills' },
          { key: 'quantity_mt', label: 'Qty (MT)' },
          { key: 'quantity_kg', label: 'Qty (kg)' },
          { key: 'negative', label: 'Actual < Bill (₹)' },
          { key: 'positive', label: 'Actual > Bill (₹)' },
          { key: 'net', label: 'Net Rate Diff x Qty (₹)' },
          { key: 'missing_slab', label: 'Rows with no slab' },
          { key: 'differs_from_slab', label: 'Rows differing from slab' },
        ]
      )
      return
    }
    exportToCSV(
      filtered.map((r) => ({
        date: formatISTDate(r.bill_date),
        lorry: r.lorry_no ?? '',
        firm: partyLabel(partyById.get(r.party_id)),
        grade: r.quality_grade_id ? gradeById.get(r.quality_grade_id) ?? '' : '',
        bill_type: r.bill_type ?? '',
        quantity_mt: r.quantity_mt,
        quantity_kg: r.quantity_kg ?? r.quantity_mt * 1000,
        actual_rate: r.actual_rate,
        bill_rate: r.bill_rate,
        rate_diff: r.rate_diff,
        direction: DIRECTION_LABEL[r.direction],
        amount: r.rate_diff_amount,
        status: r.settlement === 'settled' ? 'Settled' : 'Pending',
        contract: CONTRACT_STYLE[r.contract].label,
      })),
      'rate_diff_x_qty',
      [
        { key: 'date', label: 'Date' },
        { key: 'lorry', label: 'Bill / Lorry No.' },
        { key: 'firm', label: 'Firm' },
        { key: 'grade', label: 'Grade' },
        { key: 'bill_type', label: 'Bill type' },
        { key: 'quantity_mt', label: 'Qty (MT)' },
        { key: 'quantity_kg', label: 'Qty (kg)' },
        { key: 'actual_rate', label: `Actual rate (${unit})` },
        { key: 'bill_rate', label: `Bill rate (${unit})` },
        { key: 'rate_diff', label: 'Rate diff (Actual − Bill)' },
        { key: 'direction', label: 'Direction' },
        { key: 'amount', label: 'Rate Diff x Qty (₹)' },
        { key: 'status', label: 'Settlement' },
        { key: 'contract', label: 'Contract' },
      ]
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Rate Diff × Qty"
        subtitle={`Rate difference (Actual − Bill, ${unit}) × quantity, in ₹. ${formatISTDate(range.from)} to ${formatISTDate(range.to)}`}
        actions={
          <div className="no-print flex items-center gap-2">
            <button type="button" onClick={exportCsv} disabled={isLoading || filtered.length === 0} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
              <Download className="h-4 w-4" /> Export CSV
            </button>
            <button type="button" onClick={() => window.print()} disabled={isLoading || filtered.length === 0} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
              <Printer className="h-4 w-4" /> Print
            </button>
          </div>
        }
      />

      <div className="no-print flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <div className="w-60">
          <p className="mb-1 text-xs text-slate-500">Firm</p>
          <SearchableSelect options={partyOptions} value={filters.partyId} onChange={(v) => set('partyId', v || 'all')} placeholder="All firms" searchPlaceholder="Search firm" />
        </div>
        <DateRangePicker label="Date range" value={range} onChange={setRange} />
        <label className="text-xs text-slate-500">
          Grade
          <select className={cn(selectCls, 'mt-1 block')} value={filters.gradeId} onChange={(e) => set('gradeId', e.target.value)}>
            <option value="all">All grades</option>
            {grades.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-500">
          Bill type
          <select className={cn(selectCls, 'mt-1 block')} value={filters.billType} onChange={(e) => set('billType', e.target.value as ReportFilters['billType'])}>
            <option value="all">All</option>
            <option value="NC">NC</option>
            <option value="C">C</option>
          </select>
        </label>
        <label className="text-xs text-slate-500">
          Settlement
          <select className={cn(selectCls, 'mt-1 block')} value={filters.settlement} onChange={(e) => set('settlement', e.target.value as ReportFilters['settlement'])}>
            <option value="all">All</option>
            <option value="pending">Pending (incl. part-paid)</option>
            <option value="settled">Settled</option>
          </select>
        </label>
        <label className="flex h-9 cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={filters.problemOnly} onChange={(e) => set('problemOnly', e.target.checked)} />
          Contract mismatch / missing slab only
        </label>
      </div>

      {error ? (
        <ErrorState error={error} onRetry={refetch} title="Could not load the report" />
      ) : isLoading ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}
          </div>
          <Skeleton className="h-64" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Total quantity" value={`${num3.format(totals.quantityMt)} MT`} sub={`${num3.format(totals.quantityKg)} kg · ${totals.rows} bills`} />
            <Kpi label="Net Rate Diff × Qty" value={money(totals.net)} tone={totals.net < 0 ? 'neg' : totals.net > 0 ? 'pos' : undefined} sub={totals.net < 0 ? 'Actual < Bill overall' : totals.net > 0 ? 'Actual > Bill overall' : 'Balanced'} />
            <Kpi label="Negative vs positive" value={money(totals.negative)} tone="neg" sub={`Positive ${money(totals.positive)}`} />
            <Kpi label="Rows without a matching slab" value={String(totals.missingSlab)} tone={totals.missingSlab > 0 ? 'warn' : undefined} sub={`${totals.mismatch} differ from the slab`} />
          </div>

          <div className="no-print inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-sm">
            {(['detail', 'party'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={cn('rounded px-3 py-1 font-medium', view === v ? 'bg-emerald-700 text-white' : 'text-slate-700 hover:bg-slate-50')}
              >
                {v === 'detail' ? 'Bill detail' : 'By firm'}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <EmptyState title="No bills match" description="Try a wider date range or clear a filter." />
          ) : view === 'detail' ? (
            <DetailTable rows={filtered} partyById={partyById} gradeById={gradeById} unit={unit} qtyUnit={qtyUnit} totals={totals} />
          ) : (
            <PartyTable groups={groups} partyById={partyById} totals={totals} />
          )}
        </>
      )}
    </div>
  )
}

function DetailTable({
  rows, partyById, gradeById, unit, qtyUnit, totals,
}: {
  rows: ReportRow[]
  partyById: Map<string, PartyLite>
  gradeById: Map<string, string>
  unit: string
  qtyUnit: string
  totals: ReturnType<typeof summarize>
}) {
  const th = 'px-3 py-2.5 text-left font-medium'
  const thr = 'px-3 py-2.5 text-right font-medium'
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600">
          <tr>
            <th className={th}>Date</th>
            <th className={th}>Bill / Lorry No.</th>
            <th className={th}>Firm</th>
            <th className={th}>Grade</th>
            <th className={th}>Type</th>
            <th className={thr}>Qty (MT / kg)</th>
            <th className={thr}>Actual ({unit})</th>
            <th className={thr}>Bill ({unit})</th>
            <th className={thr}>Diff (Actual − Bill)</th>
            <th className={thr}>Rate Diff × Qty (₹)</th>
            <th className={th}>Contract</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-slate-50/60">
              <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatISTDate(r.bill_date)}</td>
              <td className="whitespace-nowrap px-3 py-2">{r.lorry_no || '—'}</td>
              <td className="px-3 py-2">{partyLabel(partyById.get(r.party_id))}</td>
              <td className="px-3 py-2">{r.quality_grade_id ? gradeById.get(r.quality_grade_id) ?? '—' : '—'}</td>
              <td className="px-3 py-2">{r.bill_type ?? '—'}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                {num3.format(r.quantity_mt)} MT
                <span className="block text-xs text-slate-500">{num3.format(r.quantity_kg ?? r.quantity_mt * 1000)} kg</span>
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{rate(r.actual_rate)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{rate(r.bill_rate)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{rate(r.rate_diff)}</td>
              <td className="px-3 py-2 text-right">
                <span className={cn('block font-semibold tabular-nums', r.rate_diff_amount < 0 ? 'text-red-700' : r.rate_diff_amount > 0 ? 'text-emerald-700' : 'text-slate-700')}>
                  {money(r.rate_diff_amount)}
                </span>
                <span className={cn(chip, DIRECTION_STYLE[r.direction])}>{DIRECTION_LABEL[r.direction]}</span>
                <span className="ml-1 text-[11px] text-slate-400">
                  {r.settlement === 'settled' ? 'Settled' : 'Pending'} · × {num3.format(r.qty)} {qtyUnit}
                </span>
              </td>
              <td className="px-3 py-2"><span className={cn(chip, CONTRACT_STYLE[r.contract].cls)}>{CONTRACT_STYLE[r.contract].label}</span></td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-slate-50 text-sm font-semibold">
          <tr>
            <td className="px-3 py-2.5" colSpan={5}>Total ({totals.rows} bills)</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{num3.format(totals.quantityMt)} MT</td>
            <td colSpan={3} />
            <td className={cn('px-3 py-2.5 text-right tabular-nums', totals.net < 0 ? 'text-red-700' : 'text-emerald-700')}>{money(totals.net)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

function PartyTable({
  groups, partyById, totals,
}: {
  groups: ReturnType<typeof groupByParty>
  partyById: Map<string, PartyLite>
  totals: ReturnType<typeof summarize>
}) {
  const th = 'px-3 py-2.5 text-right font-medium'
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600">
          <tr>
            <th className="px-3 py-2.5 text-left font-medium">Firm</th>
            <th className={th}>Bills</th>
            <th className={th}>Qty (MT)</th>
            <th className={th}>Actual &lt; Bill (₹)</th>
            <th className={th}>Actual &gt; Bill (₹)</th>
            <th className={th}>Net Rate Diff × Qty (₹)</th>
            <th className={th}>No slab</th>
            <th className={th}>Differs</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {groups.map((g) => (
            <tr key={g.party_id} className="hover:bg-slate-50/60">
              <td className="px-3 py-2">{partyLabel(partyById.get(g.party_id))}</td>
              <td className="px-3 py-2 text-right tabular-nums">{g.rows}</td>
              <td className="px-3 py-2 text-right tabular-nums">{num3.format(g.quantityMt)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-red-700">{money(g.negative)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{money(g.positive)}</td>
              <td className={cn('px-3 py-2 text-right font-semibold tabular-nums', g.net < 0 ? 'text-red-700' : g.net > 0 ? 'text-emerald-700' : 'text-slate-700')}>{money(g.net)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{g.missingSlab}</td>
              <td className="px-3 py-2 text-right tabular-nums">{g.mismatch}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-slate-50 font-semibold">
          <tr>
            <td className="px-3 py-2.5">Total</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{totals.rows}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{num3.format(totals.quantityMt)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-red-700">{money(totals.negative)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">{money(totals.positive)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{money(totals.net)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{totals.missingSlab}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{totals.mismatch}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export default RateDiffQtyReport
