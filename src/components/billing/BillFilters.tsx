import { Search, X } from 'lucide-react'
import { DateRangePicker } from '@components/ui/DateRangePicker'
import { BILL_STATE, type BillState } from '@lib/billStatus'
import type { BillFilters as BillFiltersType } from '@types'

export interface BillFiltersProps {
  filters: BillFiltersType
  onFiltersChange: (filters: BillFiltersType) => void
  states: BillState[]
  state: BillState | ''
  onStateChange: (state: BillState | '') => void
}

/** Search, status and bill date. */
export function BillFilters({ filters, onFiltersChange, states, state, onStateChange }: BillFiltersProps) {
  const hasAny = !!(filters.search || filters.date_from || filters.date_to || state)
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <div className="relative min-w-[220px] flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={filters.search ?? ''}
          onChange={(e) => onFiltersChange({ ...filters, search: e.target.value })}
          placeholder="Search supplier, lorry, grade, bill no. or UTR"
          className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
        />
      </div>
      <select
        aria-label="Status"
        value={state}
        onChange={(e) => onStateChange(e.target.value as BillState | '')}
        className="h-9 cursor-pointer rounded-md border border-slate-300 bg-white px-2 text-sm focus:border-indigo-500 focus:outline-none"
      >
        <option value="">Any status</option>
        {states.map((s) => <option key={s} value={s}>{BILL_STATE[s].label}</option>)}
      </select>
      <DateRangePicker
        compact
        alignRight
        className="w-full md:w-auto"
        label="Bill date"
        value={filters.date_from && filters.date_to ? { from: filters.date_from, to: filters.date_to } : null}
        onChange={(r) => onFiltersChange({ ...filters, date_from: r.from, date_to: r.to })}
        onClear={() => onFiltersChange({ ...filters, date_from: undefined, date_to: undefined })}
      />
      {hasAny && (
        <button
          type="button"
          onClick={() => { onFiltersChange({}); onStateChange('') }}
          className="inline-flex cursor-pointer items-center gap-1 text-sm text-indigo-600 hover:underline"
        >
          <X className="h-3.5 w-3.5" />
          Clear
        </button>
      )}
    </div>
  )
}

export default BillFilters
