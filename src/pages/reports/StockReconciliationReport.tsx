import { useQuery } from '@tanstack/react-query'
import { Download, Printer } from 'lucide-react'
import { PageHeader } from '@components/ui/PageHeader'
import { ErrorState } from '@components/ui/ErrorState'
import { EmptyState } from '@components/ui/EmptyState'
import { Skeleton } from '@components/ui/Skeleton'
import { btn, Chip, filterBar, headRow, Kpi, Notice, sub, tableBox, td, tdr, th, thr, Unknown, useAddress } from '@components/reports/payables/parts'
import { exportToCSV } from '@lib/exportCSV'
import { formatISTDate, getISTTodayDateString } from '@lib/dateUtils'
import { count, rupees } from '@lib/payables'
import { STOCK_REPORT_ROLES } from '@lib/permissions'
import { allGrades, MATCH_LABEL, matchSummary, needsCheck, NO_COST, noValueReason, signedMt, stockReconciliationCsv } from '@lib/stockReconciliation'
import { formatStockMt } from '@lib/stockSummary'
import { CardTable } from '@components/ui/CardTable'
import { cn } from '@lib/utils'
import { useAuthStore } from '@store/authStore'
import { fetchStockReconciliation } from '@/services/stockReconciliationService'
import type { StockMatch, StockReconciliation, StockReconciliationRow } from '../../types/stockReconciliation'

const HOW = 'Computed = opening + inward − out ± adjustments. Out is dispatches, outward entries and godown transfers. Difference = system − computed. Weights are in MT.'
const HOW_COST = 'Average cost is the weighted average agreed rate of every purchase of the grade that has one. Opening stock is valued at the same average.'
const TONE: Record<StockMatch, 'ok' | 'recover' | 'warn'> = { MATCH: 'ok', DIFFERENT: 'recover', NO_RECORD: 'warn' }

export function StockReconciliationReport() {
  const role = (useAuthStore((s) => s.user?.role) ?? '').toLowerCase()
  const isAdmin = role === 'admin'
  const a = useAddress()
  const onlyCheck = a.get('only') === 'check'
  // The role is part of the key, so one person's figures are never shown to the next.
  const report = useQuery({ queryKey: ['stock-reconciliation', role], queryFn: fetchStockReconciliation, enabled: STOCK_REPORT_ROLES.includes(role), staleTime: 0 })
  const r = report.data
  const rows = r ? (onlyCheck ? r.rows.filter(needsCheck) : r.rows) : []

  const exportCsv = () => {
    if (!r) return
    const csv = stockReconciliationCsv(r, isAdmin)
    exportToCSV(csv.rows, `stock_reconciliation_${getISTTodayDateString()}`, csv.columns)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stock Reconciliation"
        subtitle={`Each grade's stock, next to the figure the app keeps. ${formatISTDate(r?.as_at ?? getISTTodayDateString())}`}
        actions={
          <div className="no-print flex flex-wrap items-center gap-2">
            <button type="button" onClick={exportCsv} disabled={!r} className={btn}><Download className="h-4 w-4" aria-hidden="true" /> Export CSV</button>
            <button type="button" onClick={() => window.print()} disabled={!r} className={btn}><Printer className="h-4 w-4" aria-hidden="true" /> Print</button>
          </div>
        }
      />
      {report.error ? <ErrorState error={report.error} onRetry={() => void report.refetch()} title="Could not load the report" />
        : !r ? <Skeleton className="h-64" />
        : r.rows.length === 0 ? <EmptyState title="No grades yet" description="Add a quality grade in Masters to see its stock here." />
        : (
          <>
            <Cards r={r} isAdmin={isAdmin} />
            <Attention r={r} />
            <div className={filterBar}>
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-800 md:min-h-0">
                <input type="checkbox" checked={onlyCheck} onChange={(e) => a.set({ only: e.target.checked ? 'check' : null })} className="h-4 w-4 accent-primary" />
                Only grades that need checking ({r.rows.filter(needsCheck).length})
              </label>
            </div>
            {rows.length === 0 ? <EmptyState title="No grade needs checking" description="Every grade matches, and none is below zero." /> : <GradeTable r={r} rows={rows} isAdmin={isAdmin} />}
            <p className="text-[13px] text-slate-600">{HOW}{isAdmin && ` ${HOW_COST}`}</p>
          </>
        )}
    </div>
  )
}

function Cards({ r, isAdmin }: { r: StockReconciliation; isAdmin: boolean }) {
  const t = r.totals
  return (
    <div className={cn('grid grid-cols-2 gap-3 sm:grid-cols-4', !isAdmin && 'xl:grid-cols-7')}>
      <Kpi label="Opening" value={formatStockMt(t.opening_mt)} />
      <Kpi label="Inward" value={formatStockMt(t.inward_mt)} />
      <Kpi label="Out" value={formatStockMt(t.out_mt)} />
      <Kpi label="Adjustments" value={signedMt(t.adjustments_mt)} />
      <Kpi label="Computed stock" value={formatStockMt(t.computed_mt)} />
      <Kpi label="System stock" value={formatStockMt(t.system_mt)} />
      <Kpi label="Grades that do not match" value={t.not_matching} accent={t.not_matching > 0 ? 'text-red-700' : undefined} note={t.not_matching === 0 ? 'Every grade matches' : undefined} />
      {isAdmin && <Kpi label="Stock value" accent="text-sm leading-7 sm:text-lg" value={t.stock_value === null ? <Unknown why={NO_COST} /> : rupees(t.stock_value)} note={t.not_valued ? `${count(t.not_valued, 'grade')} not valued` : undefined} />}
    </div>
  )
}

function Attention({ r }: { r: StockReconciliation }) {
  const early = r.rows.filter((g) => g.early_entries > 0)
  const below = r.rows.filter((g) => g.computed_mt < 0)
  if (r.totals.not_matching === 0 && early.length === 0 && below.length === 0) return null
  return (
    <Notice>
      {r.totals.not_matching > 0 && <span>{count(r.totals.not_matching, 'grade does', 'grades do')} not match the system figure.</span>}
      {below.length > 0 && <span>Stock below zero: {below.map((g) => g.grade_name).join(', ')}.</span>}
      {early.map((g) => (
        <span key={g.grade_id}>
          {g.grade_name} has {count(g.early_entries, 'entry', 'entries')} ({signedMt(g.early_net_mt)} MT) dated before its opening stock{g.opening_as_of && ` of ${formatISTDate(g.opening_as_of)}`}. If the opening already includes them, they are counted twice.
        </span>
      ))}
    </Notice>
  )
}

function GradeTable({ r, rows, isAdmin }: { r: StockReconciliation; rows: StockReconciliationRow[]; isAdmin: boolean }) {
  const t = r.totals
  const noRecord = r.rows.filter((g) => g.system_mt === null).length
  return (
    <div className={tableBox}>
      <CardTable>
        <thead className={headRow}>
          <tr>
            <th scope="col" className={th}>Grade</th>
            {['Opening', 'Inward', 'Out', 'Adjustments', 'Computed', 'System', 'Difference'].map((x) => <th key={x} scope="col" className={thr}>{x}</th>)}
            <th scope="col" className={th}>Status</th>
            {isAdmin && <><th scope="col" className={thr}>Average cost (₹/kg)</th><th scope="col" className={thr}>Stock value</th></>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((g) => (
            <tr key={g.grade_id} className="hover:bg-slate-50">
              <td className={cn(td, 'min-w-32 font-medium text-slate-900')}>{g.grade_name}</td>
              <td className={tdr}>{formatStockMt(g.opening_mt)}{g.opening_as_of && <span className={sub}>{formatISTDate(g.opening_as_of)}</span>}</td>
              <td className={tdr}>{formatStockMt(g.inward_mt)}</td>
              <td className={tdr}>{formatStockMt(g.out_mt)}</td>
              <td className={tdr}>{signedMt(g.adjustments_mt)}</td>
              <td className={cn(tdr, 'font-semibold', g.computed_mt < 0 && 'text-red-700')}>{formatStockMt(g.computed_mt)}</td>
              <td className={cn(tdr, g.system_mt !== null && g.system_mt < 0 && 'text-red-700')}>{g.system_mt === null ? <Unknown why="The app keeps no figure for this grade" /> : formatStockMt(g.system_mt)}</td>
              <td className={cn(tdr, g.status === 'DIFFERENT' && 'font-semibold text-red-700')}>{g.difference_mt === null ? <Unknown why="There is no system figure to compare" /> : signedMt(g.difference_mt)}</td>
              <td className={td}><Chip tone={TONE[g.status]}>{MATCH_LABEL[g.status]}</Chip></td>
              {isAdmin && (
                <>
                  <td className={tdr}>{g.avg_cost === null ? <Unknown why={NO_COST} /> : rupees(g.avg_cost)}</td>
                  <td className={tdr}>{g.stock_value === null ? <Unknown why={noValueReason(g)} /> : rupees(g.stock_value)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
          <tr>
            <td className={td}>{allGrades(r)}</td>
            <td className={tdr}>{formatStockMt(t.opening_mt)}</td>
            <td className={tdr}>{formatStockMt(t.inward_mt)}</td>
            <td className={tdr}>{formatStockMt(t.out_mt)}</td>
            <td className={tdr}>{signedMt(t.adjustments_mt)}</td>
            <td className={tdr}>{formatStockMt(t.computed_mt)}</td>
            <td className={tdr}>{formatStockMt(t.system_mt)}{noRecord > 0 && <span className={sub}>{count(noRecord, 'grade')} without a figure</span>}</td>
            {/* Not added up: a plus in one grade would hide a minus in another. */}
            <td className={tdr}>—</td>
            <td className={cn(td, 'whitespace-nowrap')}>{matchSummary(r)}</td>
            {isAdmin && <><td className={tdr}>—</td><td className={tdr}>{t.stock_value === null ? <Unknown why={NO_COST} /> : rupees(t.stock_value)}</td></>}
          </tr>
        </tfoot>
      </CardTable>
    </div>
  )
}
