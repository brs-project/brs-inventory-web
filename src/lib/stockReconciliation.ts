/** Wording and export rows for Stock Reconciliation. The sums are done in the database. */
import { count, NOT_AVAILABLE, type CsvRow } from './payables'
import { formatStockMt } from './stockSummary'
import type { StockMatch, StockReconciliation, StockReconciliationRow } from '../types/stockReconciliation'

export const MATCH_LABEL: Record<StockMatch, string> = { MATCH: 'Matches', DIFFERENT: 'Different', NO_RECORD: 'No system figure' }

/** "+1.250", "−1.250" or "0.000". */
export const signedMt = (n: number): string => `${n > 0 ? '+' : ''}${formatStockMt(n)}`

export const needsCheck = (r: StockReconciliationRow): boolean => r.status !== 'MATCH' || r.computed_mt < 0 || r.early_entries > 0

export const NO_COST = 'No rated purchases yet'
export const noValueReason = (r: StockReconciliationRow): string => (r.computed_mt < 0 ? 'Stock is below zero' : NO_COST)

export const allGrades = (r: StockReconciliation): string => `All ${count(r.rows.length, 'grade')}`
export const matchSummary = (r: StockReconciliation): string => (r.totals.not_matching === 0 ? 'All match' : `${count(r.totals.not_matching, 'does', 'do')} not match`)

const WEIGHT_COLUMNS = [
  ['grade', 'Grade'], ['opening', 'Opening (MT)'], ['opening_date', 'Opening date'], ['inward', 'Inward (MT)'], ['out', 'Out (MT)'], ['adjustments', 'Adjustments (MT)'],
  ['computed', 'Computed stock (MT)'], ['system', 'System stock (MT)'], ['difference', 'System minus computed (MT)'], ['status', 'Status'], ['early_entries', 'Entries dated before the opening'],
].map(([key, label]) => ({ key, label }))
const COST_COLUMNS = [{ key: 'avg_cost', label: 'Average cost (₹/kg)' }, { key: 'stock_value', label: 'Stock value (₹)' }]

/** Cost columns and figures are added for Admin only, never blanked out for the others. */
export function stockReconciliationCsv(r: StockReconciliation, isAdmin: boolean): { columns: { key: string; label: string }[]; rows: CsvRow[] } {
  const t = r.totals
  return {
    columns: isAdmin ? [...WEIGHT_COLUMNS, ...COST_COLUMNS] : WEIGHT_COLUMNS,
    rows: [
      ...r.rows.map((g): CsvRow => ({
        grade: g.grade_name, opening: g.opening_mt, opening_date: g.opening_as_of ?? '', inward: g.inward_mt, out: g.out_mt, adjustments: g.adjustments_mt, computed: g.computed_mt,
        system: g.system_mt ?? NOT_AVAILABLE, difference: g.difference_mt ?? NOT_AVAILABLE, status: MATCH_LABEL[g.status], early_entries: g.early_entries,
        ...(isAdmin ? { avg_cost: g.avg_cost ?? NOT_AVAILABLE, stock_value: g.stock_value ?? NOT_AVAILABLE } : {}),
      })),
      {
        grade: allGrades(r), opening: t.opening_mt, opening_date: '', inward: t.inward_mt, out: t.out_mt, adjustments: t.adjustments_mt, computed: t.computed_mt,
        system: t.system_mt, difference: '', status: matchSummary(r), early_entries: '',
        ...(isAdmin ? { avg_cost: '', stock_value: t.stock_value ?? NOT_AVAILABLE } : {}),
      },
    ],
  }
}
