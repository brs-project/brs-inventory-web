import { Search } from 'lucide-react'
import { DateRangePicker } from '@components/ui/DateRangePicker'
import { button, input } from '@components/ui/styles'
import type { TransactionFilters as FilterType } from '@hooks/useInventory'

export interface TransactionFiltersProps {
  filters: FilterType
  onFilterChange: (filters: FilterType) => void
  onReset: () => void
}

const toInput = (d?: Date | string) => {
  if (!d) return ''
  return typeof d === 'string' ? d.slice(0, 10) : d.toLocaleDateString('en-CA')
}

/** Search plus a date range. Nothing else. */
export function TransactionFilters({ filters, onFilterChange, onReset }: TransactionFiltersProps) {
  const hasAny = !!(filters.search || filters.dateFrom || filters.dateTo)

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <div className="relative w-full md:min-w-0 md:flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
        <input
          type="text"
          aria-label="Search the inward entries"
          value={filters.search ?? ''}
          onChange={(e) => onFilterChange({ ...filters, search: e.target.value })}
          placeholder="Search lorry, supplier, grade"
          className={input(false, 'h-11 pl-9 md:h-9')}
        />
      </div>
      <DateRangePicker
        compact
        alignRight
        label="Entry date"
        className="flex-1 md:flex-none [&>button]:h-11 [&>button]:rounded-lg md:[&>button]:h-9"
        value={filters.dateFrom && filters.dateTo ? { from: toInput(filters.dateFrom), to: toInput(filters.dateTo) } : null}
        onChange={(r) => onFilterChange({ ...filters, dateFrom: r.from, dateTo: r.to })}
        onClear={() => onFilterChange({ ...filters, dateFrom: undefined, dateTo: undefined })}
      />
      {hasAny && (
        <button type="button" onClick={onReset} className={button()}>
          Clear
        </button>
      )}
    </div>
  )
}

export default TransactionFilters
