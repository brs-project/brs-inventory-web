import { Search, X } from 'lucide-react'
import type { TransactionFilters as FilterType } from '@hooks/useInventory'

export interface TransactionFiltersProps {
  filters: FilterType
  onFilterChange: (filters: FilterType) => void
  onReset: () => void
  totalResultsCount?: number
  className?: string
}

const toInput = (d?: Date | string) => {
  if (!d) return ''
  return typeof d === 'string' ? d.slice(0, 10) : d.toLocaleDateString('en-CA')
}

/** Search plus a date range. Nothing else. */
export function TransactionFilters({ filters, onFilterChange, onReset, className }: TransactionFiltersProps) {
  const hasAny = !!(filters.search || filters.dateFrom || filters.dateTo)
  const dateCls =
    'h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none'

  return (
    <div className={`flex flex-wrap items-center gap-2 print:hidden ${className ?? ''}`}>
      <div className="relative w-full sm:w-72">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={filters.search ?? ''}
          onChange={(e) => onFilterChange({ ...filters, search: e.target.value })}
          placeholder="Search lorry, supplier, grade"
          className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
        />
      </div>
      <label className="flex items-center gap-1.5 text-sm text-slate-600">
        From
        <input
          type="date"
          value={toInput(filters.dateFrom)}
          onChange={(e) => onFilterChange({ ...filters, dateFrom: e.target.value || undefined })}
          className={dateCls}
        />
      </label>
      <label className="flex items-center gap-1.5 text-sm text-slate-600">
        To
        <input
          type="date"
          value={toInput(filters.dateTo)}
          onChange={(e) => onFilterChange({ ...filters, dateTo: e.target.value || undefined })}
          className={dateCls}
        />
      </label>
      {hasAny && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 text-sm text-indigo-600 hover:underline"
        >
          <X className="h-3.5 w-3.5" />
          Clear
        </button>
      )}
    </div>
  )
}

export default TransactionFilters
