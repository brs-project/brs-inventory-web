import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Download, Printer, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@components/ui/PageHeader'
import { DateRangePicker } from '@components/ui/DateRangePicker'
import { ErrorState } from '@components/ui/ErrorState'
import { EmptyState } from '@components/ui/EmptyState'
import { Skeleton } from '@components/ui/Skeleton'
import { SearchableSelect } from '@components/inventory/SearchableSelect'
import { formatISTDate, formatISTDateTime } from '@lib/dateUtils'
import { cn } from '@lib/utils'
import { useRateUnit } from '@/hooks/usePartyRates'
import { useRateVariance } from '@/hooks/useRateVariance'
import { fetchAllVarianceRows } from '@/services/rateVarianceService'
import {
  buildVarianceCsv,
  CONTRACT_HINT,
  CONTRACT_LABEL,
  describeFilters,
  VARIANCE_LABEL,
} from '@lib/rateVariance'
import type {
  ContractFlag,
  RateVariancePartyRow,
  RateVarianceRow,
  RateVarianceSummary,
  SortColumn,
  VarianceType,
} from '../../types/rateVariance'

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qtyFmt = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 3 })

/** "−₹8,000.00": negatives carry a real minus sign, positives a plus. */
const money = (n: number | null): string => n == null ? '—' : `${n < 0 ? '−' : n > 0 ? '+' : ''}₹${inr.format(Math.abs(n))}`
const rate = (n: number | null): string => n == null ? '—' : `${n < 0 ? '−' : ''}${inr.format(Math.abs(n))}`
const amountTone = (n: number | null): string => (n == null ? 'text-slate-400' : n < 0 ? 'text-red-700' : n > 0 ? 'text-blue-700' : 'text-slate-700')

const chip = 'inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium'
const VARIANCE_STYLE: Record<VarianceType, string> = {
  OVER: 'border-red-200 bg-red-50 text-red-700',
  UNDER: 'border-blue-200 bg-blue-50 text-blue-700',
  MATCHED: 'border-slate-200 bg-slate-50 text-slate-600',
  UNBILLED: 'border-amber-200 bg-amber-50 text-amber-800',
  UNRATED: 'border-slate-300 bg-white text-slate-500',
}
const CONTRACT_STYLE: Record<ContractFlag, string> = {
  MATCH: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  MISMATCH: 'border-amber-200 bg-amber-50 text-amber-800',
  NO_CONTRACT: 'border-slate-300 bg-slate-100 text-slate-700',
}
const selectCls =
  'h-9 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40'

const firmLabel = (code: string | null, name: string | null, city: string | null): string =>
  [code, name, city].filter(Boolean).join(' · ') || 'Unknown firm'

function Kpi({ label, value, sub, accent, onClick }: { label: string; value: string; sub?: string; accent?: string; onClick?: () => void }) {
  const body = (
    <>
      <p className="text-xs text-slate-500">{label}</p>
      <p className={cn('mt-1 text-lg font-semibold tabular-nums text-slate-900', accent)}>{value}</p>
      {sub && <p className="mt-0.5 text-xs tabular-nums text-slate-500">{sub}</p>}
    </>
  )
  const cls = 'rounded-xl border border-slate-200 bg-white px-4 py-3 text-left'
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, 'hover:border-amber-300 hover:bg-amber-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40')}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  )
}

function SortHeader({ col, label, active, dir, onSort, className }: { col: SortColumn; label: string; active: boolean; dir: 'asc' | 'desc'; onSort: (c: SortColumn) => void; className?: string }) {
  return (
    <th scope="col" aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={cn('px-3 py-2.5 font-medium', className)}>
      <button type="button" onClick={() => onSort(col)} className="inline-flex items-center gap-1 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40">
        {label}
        {active && (dir === 'asc' ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />)}
      </button>
    </th>
  )
}

export function RateVarianceReport() {
  const v = useRateVariance()
  const unit = useRateUnit()
  const [exporting, setExporting] = useState(false)
  const { filters } = v.state

  const parties = v.lookups.data?.parties
  const grades = v.lookups.data?.grades
  const partyOptions = useMemo(
    () => [{ value: 'all', label: 'All firms' }, ...(parties ?? []).map((p) => ({ value: p.id, label: p.name, sublabel: `${p.code} · ${p.city}` }))],
    [parties]
  )

  const summary = v.summary.data
  const total = summary?.row_count ?? 0
  const pages = Math.max(1, Math.ceil(total / v.pageSize))
  const flagged = (summary?.no_contract_count ?? 0) + (summary?.mismatch_count ?? 0)
  const anyFilter =
    filters.partyId !== 'all' || filters.gradeId !== 'all' || filters.billType !== 'all' || filters.settlement !== 'all' || filters.flaggedOnly

  const exportCsv = async () => {
    setExporting(true)
    try {
      const rows = await fetchAllVarianceRows(filters, v.state.sort, v.state.dir)
      if (rows.length === 0) {
        toast.warning('No records to export')
        return
      }
      const partyName = parties?.find((p) => p.id === filters.partyId)?.name ?? ''
      const gradeName = grades?.find((g) => g.id === filters.gradeId)?.name ?? ''
      const csv = buildVarianceCsv({
        rows,
        filterLines: describeFilters(filters, { party: partyName, grade: gradeName }, formatISTDate),
        generatedOn: formatISTDateTime(new Date()),
        rateUnit: unit,
        fmtDate: formatISTDate,
      })
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `rate_variance_${filters.dateFrom}_to_${filters.dateTo}.csv`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      toast.success(`Exported ${rows.length} rows`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  const openFirm = (partyId: string) => {
    v.setFilters({ partyId })
    v.setTab('ledger')
  }

  const failure = v.summary.error ?? (v.state.tab === 'ledger' ? v.ledger.error : v.byParty.error)
  const retry = () => {
    void v.summary.refetch()
    void (v.state.tab === 'ledger' ? v.ledger.refetch() : v.byParty.refetch())
  }

  const btn = 'inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40'

  return (
    <div className="space-y-4">
      <PageHeader
        title="Rate Variance"
        subtitle={`Rate Diff × Qty. Rate diff = Actual − Bill (${unit}); negative means over-billed. ${formatISTDate(filters.dateFrom)} to ${formatISTDate(filters.dateTo)}`}
        actions={
          <div className="no-print flex items-center gap-2">
            <button type="button" onClick={exportCsv} disabled={exporting || total === 0} className={btn}>
              <Download className="h-4 w-4" aria-hidden="true" /> {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
            <button type="button" onClick={() => window.print()} disabled={total === 0} className={btn}>
              <Printer className="h-4 w-4" aria-hidden="true" /> Print
            </button>
          </div>
        }
      />

      <div role="search" aria-label="Report filters" className="no-print sticky top-0 z-20 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="w-60">
          <p className="mb-1 text-xs text-slate-500">Firm</p>
          <SearchableSelect options={partyOptions} value={filters.partyId} onChange={(x) => v.setFilters({ partyId: x || 'all' })} placeholder="All firms" searchPlaceholder="Search firm" />
        </div>
        <DateRangePicker label="Date range" value={{ from: filters.dateFrom, to: filters.dateTo }} onChange={(r) => v.setFilters({ dateFrom: r.from, dateTo: r.to })} />
        <label className="text-xs text-slate-500">
          Grade
          <select className={cn(selectCls, 'mt-1 block')} value={filters.gradeId} onChange={(e) => v.setFilters({ gradeId: e.target.value })}>
            <option value="all">All grades</option>
            {(grades ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-500">
          Bill type
          <select className={cn(selectCls, 'mt-1 block')} value={filters.billType} onChange={(e) => v.setFilters({ billType: e.target.value as typeof filters.billType })}>
            <option value="all">All</option>
            <option value="NC">NC — Without bill</option>
            <option value="C">C — With bill</option>
          </select>
        </label>
        <label className="text-xs text-slate-500">
          Settlement
          <select className={cn(selectCls, 'mt-1 block')} value={filters.settlement} onChange={(e) => v.setFilters({ settlement: e.target.value as typeof filters.settlement })}>
            <option value="all">All</option>
            <option value="Pending">Pending</option>
            <option value="Settled">Settled</option>
          </select>
        </label>
        <button
          type="button"
          aria-pressed={filters.flaggedOnly}
          onClick={() => v.setFilters({ flaggedOnly: !filters.flaggedOnly })}
          className={cn('h-9 rounded-full border px-3 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40', filters.flaggedOnly ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50')}
        >
          Show only flagged
        </button>
        <button type="button" onClick={v.reset} disabled={!anyFilter && v.state.tab === 'ledger'} className={btn}>
          <RotateCcw className="h-4 w-4" aria-hidden="true" /> Reset
        </button>
      </div>

      {filters.billType !== 'all' && (
        <p role="note" className="no-print rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          Bills with no type recorded (N/A) are excluded from this filter.
        </p>
      )}

      {failure ? (
        <ErrorState error={failure} onRetry={retry} title="Could not load the report" />
      ) : (
        <>
          <KpiStrip summary={summary} loading={v.summary.isLoading} flagged={flagged} onFlagged={() => v.setFilters({ flaggedOnly: true })} />
          {v.unbilled.data && v.unbilled.data.row_count > 0 && (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Valued, not billed: {v.unbilled.data.row_count} without-bill {v.unbilled.data.row_count === 1 ? 'entry' : 'entries'},{' '}
              {qtyFmt.format(v.unbilled.data.total_qty_mt)} MT, worth ₹{inr.format(v.unbilled.data.unbilled_value)} at the agreed rate.
              These are left out of the Over-billed and Under-billed totals above.
            </p>
          )}

          <div role="tablist" aria-label="Report view" className="no-print inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-sm">
            {(['ledger', 'party'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                id={`rv-tab-${t}`}
                aria-selected={v.state.tab === t}
                aria-controls="rv-panel"
                type="button"
                onClick={() => v.setTab(t)}
                className={cn('rounded px-3 py-1 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40', v.state.tab === t ? 'bg-emerald-700 text-white' : 'text-slate-700 hover:bg-slate-50')}
              >
                {t === 'ledger' ? 'Bill-wise Ledger' : 'Party-wise Summary'}
              </button>
            ))}
          </div>

          <div role="tabpanel" id="rv-panel" aria-labelledby={`rv-tab-${v.state.tab}`}>
            {v.state.tab === 'ledger' ? (
              v.ledger.isLoading || v.summary.isLoading ? (
                <Skeleton className="h-64" />
              ) : (v.ledger.data ?? []).length === 0 ? (
                <EmptyState title="No records for the selected filters" description="Try a wider date range or clear a filter." />
              ) : (
                <>
                  <Ledger
                    rows={v.ledger.data ?? []}
                    summary={summary}
                    unit={unit}
                    sort={v.state.sort}
                    dir={v.state.dir}
                    onSort={v.setSort}
                    dim={v.ledger.isFetching}
                  />
                  <nav aria-label="Pages" className="no-print mt-3 flex items-center justify-between text-sm text-slate-600">
                    <span className="tabular-nums">Page {v.state.page} of {pages} · {total} bills</span>
                    <span className="flex gap-2">
                      <button type="button" className={btn} disabled={v.state.page <= 1} onClick={() => v.setPage(v.state.page - 1)}>Previous</button>
                      <button type="button" className={btn} disabled={v.state.page >= pages} onClick={() => v.setPage(v.state.page + 1)}>Next</button>
                    </span>
                  </nav>
                </>
              )
            ) : v.byParty.isLoading ? (
              <Skeleton className="h-64" />
            ) : (v.byParty.data ?? []).length === 0 ? (
              <EmptyState title="No records for the selected filters" description="Try a wider date range or clear a filter." />
            ) : (
              <PartyTable rows={v.byParty.data ?? []} summary={summary} onOpen={openFirm} />
            )}
          </div>
        </>
      )}
    </div>
  )
}

function KpiStrip({ summary, loading, flagged, onFlagged }: { summary: RateVarianceSummary | undefined; loading: boolean; flagged: number; onFlagged: () => void }) {
  if (loading || !summary) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-20" />)}
      </div>
    )
  }
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Kpi label="Total quantity" value={`${qtyFmt.format(summary.total_qty_mt)} MT`} sub={`${qtyFmt.format(summary.total_qty_kg)} kg`} />
      <Kpi label="Net variance" value={money(summary.net_variance)} accent={amountTone(summary.net_variance)} sub={`${summary.row_count} bills`} />
      <Kpi label="Over-billed" value={`₹${inr.format(Math.abs(summary.over_billed_total))}`} accent="text-red-700" sub="Billed above actual" />
      <Kpi label="Under-billed" value={money(summary.under_billed_total)} accent="text-blue-700" sub="Billed below actual" />
      <Kpi
        label="Flagged entries"
        value={String(flagged)}
        accent={flagged > 0 ? 'text-amber-700' : undefined}
        sub={`${summary.no_contract_count} no contract · ${summary.mismatch_count} mismatch`}
        onClick={flagged > 0 ? onFlagged : undefined}
      />
    </div>
  )
}

function Ledger({ rows, summary, unit, sort, dir, onSort, dim }: { rows: RateVarianceRow[]; summary: RateVarianceSummary | undefined; unit: string; sort: SortColumn; dir: 'asc' | 'desc'; onSort: (c: SortColumn) => void; dim: boolean }) {
  const th = 'px-3 py-2.5 text-left font-medium'
  const thr = 'px-3 py-2.5 text-right font-medium'
  return (
    <div className={cn('overflow-x-auto rounded-xl border border-slate-200 bg-white', dim && 'opacity-60')}>
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600">
          <tr>
            <SortHeader col="txn_date" label="Date" active={sort === 'txn_date'} dir={dir} onSort={onSort} className="text-left" />
            <th scope="col" className={th}>Lorry / Bill No.</th>
            <SortHeader col="party_name" label="Firm" active={sort === 'party_name'} dir={dir} onSort={onSort} className="text-left" />
            <th scope="col" className={th}>Grade</th>
            <th scope="col" className={th} title="NC = Without bill; C = With bill">Type</th>
            <th scope="col" className={thr}>Qty (MT / kg)</th>
            <th scope="col" className={thr}>Actual ({unit})</th>
            <th scope="col" className={thr}>Bill ({unit})</th>
            <th scope="col" className={thr}>Rate diff</th>
            <SortHeader col="variance_amount" label="Variance ₹" active={sort === 'variance_amount'} dir={dir} onSort={onSort} className="text-right" />
            <th scope="col" className={th}>Contract</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-slate-50/60">
              <td className="whitespace-nowrap px-3 py-2 tabular-nums">{formatISTDate(r.txn_date)}</td>
              <td className="whitespace-nowrap px-3 py-2">{r.lorry_no || '—'}</td>
              <td className="px-3 py-2">{firmLabel(r.party_code, r.party_name, r.party_city)}</td>
              <td className="px-3 py-2">{r.grade_name ?? '—'}</td>
              <td className="px-3 py-2">{r.bill_type ?? '—'}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                {qtyFmt.format(r.qty_mt)} MT
                <span className="block text-xs text-slate-500">{qtyFmt.format(r.qty_kg)} kg</span>
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{rate(r.actual_rate)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{rate(r.bill_rate)}</td>
              <td className={cn('px-3 py-2 text-right tabular-nums', amountTone(r.rate_diff))}>{rate(r.rate_diff)}</td>
              <td className="px-3 py-2 text-right">
                <span className={cn('block font-semibold tabular-nums', amountTone(r.variance_amount))}>{money(r.variance_amount)}</span>
                <span className={cn(chip, VARIANCE_STYLE[r.variance_type])}>{VARIANCE_LABEL[r.variance_type]}</span>
              </td>
              <td className="px-3 py-2">
                <span title={CONTRACT_HINT[r.contract_status]} aria-label={`${CONTRACT_LABEL[r.contract_status]}: ${CONTRACT_HINT[r.contract_status]}`} className={cn(chip, CONTRACT_STYLE[r.contract_status])}>
                  {CONTRACT_LABEL[r.contract_status]}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
        {summary && (
          <tfoot className="bg-slate-50 text-sm font-semibold">
            <tr>
              <td className="px-3 py-2.5" colSpan={5}>Total, all {summary.row_count} filtered bills</td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                {qtyFmt.format(summary.total_qty_mt)} MT
                <span className="block text-xs font-normal text-slate-500">{qtyFmt.format(summary.total_qty_kg)} kg</span>
              </td>
              <td colSpan={3} />
              <td className={cn('px-3 py-2.5 text-right tabular-nums', amountTone(summary.net_variance))}>{money(summary.net_variance)}</td>
              <td />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

function PartyTable({ rows, summary, onOpen }: { rows: RateVariancePartyRow[]; summary: RateVarianceSummary | undefined; onOpen: (partyId: string) => void }) {
  const thr = 'px-3 py-2.5 text-right font-medium'
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600">
          <tr>
            <th scope="col" className="px-3 py-2.5 text-left font-medium">Firm</th>
            <th scope="col" className={thr}>Bills</th>
            <th scope="col" className={thr}>Total qty (MT)</th>
            <th scope="col" className={thr}>Over-billed ₹</th>
            <th scope="col" className={thr}>Under-billed ₹</th>
            <th scope="col" className={thr}>Net ₹</th>
            <th scope="col" className={thr}>Flagged</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((g) => (
            <tr key={g.party_id} className="hover:bg-slate-50/60">
              <td className="px-3 py-2">
                <button type="button" onClick={() => onOpen(g.party_id)} title="Show this firm's bills" className="text-left font-medium text-emerald-800 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40">
                  {firmLabel(g.party_code, g.party_name, g.party_city)}
                </button>
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{g.bill_count}</td>
              <td className="px-3 py-2 text-right tabular-nums">{qtyFmt.format(g.total_qty_mt)}<span className="block text-xs text-slate-500">{qtyFmt.format(g.total_qty_kg)} kg</span></td>
              <td className="px-3 py-2 text-right tabular-nums text-red-700">{money(g.over_billed_total)}</td>
              <td className="px-3 py-2 text-right tabular-nums text-blue-700">{money(g.under_billed_total)}</td>
              <td className={cn('px-3 py-2 text-right font-semibold tabular-nums', amountTone(g.net_variance))}>{money(g.net_variance)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{g.flagged_count}</td>
            </tr>
          ))}
        </tbody>
        {summary && (
          <tfoot className="bg-slate-50 font-semibold">
            <tr>
              <td className="px-3 py-2.5">Total</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{summary.row_count}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{qtyFmt.format(summary.total_qty_mt)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-red-700">{money(summary.over_billed_total)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-blue-700">{money(summary.under_billed_total)}</td>
              <td className={cn('px-3 py-2.5 text-right tabular-nums', amountTone(summary.net_variance))}>{money(summary.net_variance)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{summary.no_contract_count + summary.mismatch_count}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}

export default RateVarianceReport
