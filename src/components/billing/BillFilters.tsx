import { Search, X } from 'lucide-react'
import type { BillFilters as BillFiltersType } from '@types'

export interface BillFiltersProps {
  filters: BillFiltersType
  onFiltersChange: (filters: BillFiltersType) => void
  [key: string]: unknown
}

/** Search plus a date range. Nothing else. */
export function BillFilters({ filters, onFiltersChange }: BillFiltersProps) {
  const hasAny = !!(filters.search || filters.date_from || filters.date_to)
  const dateCls =
    'h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none'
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
      <label className="flex items-center gap-1.5 text-sm text-slate-600">
        From
        <input
          type="date"
          value={filters.date_from ?? ''}
          onChange={(e) => onFiltersChange({ ...filters, date_from: e.target.value || undefined })}
          className={dateCls}
        />
      </label>
      <label className="flex items-center gap-1.5 text-sm text-slate-600">
        To
        <input
          type="date"
          value={filters.date_to ?? ''}
          onChange={(e) => onFiltersChange({ ...filters, date_to: e.target.value || undefined })}
          className={dateCls}
        />
      </label>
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
