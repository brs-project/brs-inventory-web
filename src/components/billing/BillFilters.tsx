import { Search, X } from 'lucide-react'
import { DateRangePicker } from '@components/ui/DateRangePicker'
import type { BillFilters as BillFiltersType } from '@types'

export interface BillFiltersProps {
  filters: BillFiltersType
  onFiltersChange: (filters: BillFiltersType) => void
  [key: string]: unknown
}

/** Search plus a date range. Nothing else. */
export function BillFilters({ filters, onFiltersChange }: BillFiltersProps) {
  const hasAny = !!(filters.search || filters.date_from || filters.date_to)
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <div className="relative w-full sm:w-72">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={filters.search ?? ''}
          onChange={(e) => onFiltersChange({ ...filters, search: e.target.value })}
          placeholder="Search lorry, supplier, bill no."
          className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
        />
      </div>
      <DateRangePicker
        compact
        label="Bill date"
        value={filters.date_from && filters.date_to ? { from: filters.date_from, to: filters.date_to } : null}
        onChange={(r) => onFiltersChange({ ...filters, date_from: r.from, date_to: r.to })}
        onClear={() => onFiltersChange({ ...filters, date_from: undefined, date_to: undefined })}
      />
      {hasAny && (
        <button
          type="button"
          onClick={() => onFiltersChange({})}
          className="inline-flex items-center gap-1 text-sm text-indigo-600 hover:underline"
        >
          <X className="h-3.5 w-3.5" />
          Clear
        </button>
      )}
    </div>
  )
}

export default BillFilters
