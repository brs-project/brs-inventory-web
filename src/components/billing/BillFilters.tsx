import { DateRangePicker } from '@components/ui/DateRangePicker'
import { SearchBox } from '@components/ui/SearchBox'
import { button, input } from '@components/ui/styles'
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
      <SearchBox
        value={filters.search ?? ''}
        onChange={(search) => onFiltersChange({ ...filters, search })}
        placeholder="Search supplier, lorry, grade, bill no. or UTR"
        className="sm:w-96"
      />
      <select
        aria-label="Status"
        value={state}
        onChange={(e) => onStateChange(e.target.value as BillState | '')}
        className={input(false, 'h-11 w-auto cursor-pointer md:h-9')}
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
          className={button()}
        >
          Clear
        </button>
      )}
    </div>
  )
}

export default BillFilters
