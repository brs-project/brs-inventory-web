import { Search, X } from 'lucide-react'
import { DateRangePicker } from '@components/ui/DateRangePicker'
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
      <DateRangePicker
        compact
        label="Entry date"
        value={filters.dateFrom && filters.dateTo ? { from: toInput(filters.dateFrom), to: toInput(filters.dateTo) } : null}
        onChange={(r) => onFilterChange({ ...filters, dateFrom: r.from, dateTo: r.to })}
        onClear={() => onFilterChange({ ...filters, dateFrom: undefined, dateTo: undefined })}
      />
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
