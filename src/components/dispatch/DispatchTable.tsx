import { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from '@tanstack/react-table'
import { Eye, Pencil, Trash2 } from 'lucide-react'
import { Badge } from '@components/ui/Badge'
import { LoadingState } from '@components/ui/LoadingState'
import { Pagination } from '@components/ui/Pagination'
import { SortButton } from '@components/ui/SortButton'
import { ariaSort } from '@lib/sort'
import { card, iconButton, input, table as look } from '@components/ui/styles'
import { useAuth } from '@hooks/useAuth'
import { formatISTDate } from '@lib/dateUtils'
import { DISPATCH_STATUS } from '@lib/entryStatus'
import { canEnterWeights } from '@lib/permissions'
import { rowNumber } from '@lib/rowNumber'
import { transporterText } from '@lib/transporterText'
import { cn } from '@lib/utils'
import type { DispatchEntry } from '@types'

export interface DispatchTableProps {
  data: DispatchEntry[]
  isLoading?: boolean
  onViewDetail: (dispatch: DispatchEntry) => void
  onDeleteDispatch: (dispatch: DispatchEntry) => void
}

const mt = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
const buyerOf = (d: DispatchEntry) => d.parties?.party_name || d.party_id
const gradeOf = (d: DispatchEntry) => d.qualities?.quality_name || d.quality_id

/** What can be sorted. The cells are drawn below, once for the table and once for the phone cards. */
const COLUMNS: ColumnDef<DispatchEntry>[] = [
  { accessorKey: 'dispatch_date' },
  { id: 'party_name', accessorFn: buyerOf },
  { accessorKey: 'dispatch_bill_number' },
  { accessorKey: 'lorry_number' },
  { id: 'quality', accessorFn: gradeOf },
  { accessorKey: 'bill_weight' },
]

export function DispatchTable({ data, isLoading = false, onViewDetail, onDeleteDispatch }: DispatchTableProps) {
  const { user } = useAuth()
  const { pathname, search } = useLocation()
  const here = pathname + search
  const canDelete = user?.role === 'admin' || user?.role === 'manager'
  const canEdit = canEnterWeights(user?.role)

  const [sorting, setSorting] = useState<SortingState>([{ id: 'dispatch_date', desc: true }])
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 25 })

  // The total counts loads that left. Drafts and cancelled ones stay in the list but not in the weight.
  const dispatched = useMemo(() => data.filter((d) => d.status === 'dispatched'), [data])
  const totalBillWeight = useMemo(() => dispatched.reduce((sum, d) => sum + (d.bill_weight || 0), 0), [dispatched])

  const table = useReactTable({
    data,
    columns: COLUMNS,
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  })
  const rows = table.getRowModel().rows.map((r) => ({ id: r.id, d: r.original }))

  const sorted = (id: string) => table.getColumn(id)?.getIsSorted() || false
  const sortButton = (id: string, label: string) => (
    <SortButton dir={sorted(id)} onClick={() => table.getColumn(id)?.toggleSorting()}>{label}</SortButton>
  )

  const status = (d: DispatchEntry) => <Badge tone={DISPATCH_STATUS[d.status].tone}>{DISPATCH_STATUS[d.status].word}</Badge>
  const billNo = (d: DispatchEntry) => <span className={cn('font-id', d.status === 'cancelled' && 'line-through')}>{d.dispatch_bill_number || '—'}</span>

  /** Clicks here must not also open the row. */
  const actions = (d: DispatchEntry) => (
    <div className="flex items-center justify-end print:hidden" onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => onViewDetail(d)} title="View Dispatch Details" aria-label={`View dispatch ${d.dispatch_bill_number}`} className={iconButton()}>
        <Eye className="h-4 w-4" aria-hidden="true" />
      </button>
      {canEdit && (
        <Link to={`/dispatch/edit/${d.id}`} state={{ from: here }} title="Edit Dispatch" aria-label={`Edit dispatch ${d.dispatch_bill_number}`} className={iconButton()}>
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
      {canDelete && (
        <button type="button" onClick={() => onDeleteDispatch(d)} title="Delete Dispatch" aria-label={`Delete dispatch ${d.dispatch_bill_number}`} className={iconButton('hover:bg-red-50 hover:text-red-700')}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  )

  if (isLoading) return <div className={card}><LoadingState /></div>
  if (data.length === 0) {
    return <p className={cn(card, 'px-4 py-10 text-center text-sm text-slate-600')}>No dispatches found. Change the search or dates.</p>
  }

  return (
    <div className={card}>
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 print:hidden">
        <span className="text-sm text-slate-600">
          Showing <strong className="font-semibold text-slate-900">{data.length}</strong> dispatches
        </span>
        <select
          aria-label="Entries per page"
          value={pagination.pageSize}
          onChange={(e) => setPagination({ pageIndex: 0, pageSize: Number(e.target.value) })}
          className={input(false, 'h-11 w-auto cursor-pointer md:h-9')}
        >
          {[10, 25, 50, 100].map((size) => (
            <option key={size} value={size}>{size} / page</option>
          ))}
        </select>
      </div>

      {/* From 768px, and on paper */}
      <div className={cn(look.scroll, 'hidden md:block print:block')}>
        <table className={cn(look.root, '[&_td]:px-2 [&_th]:px-2')}>
          <thead className={look.head}>
            <tr>
              <th className={look.th}>#</th>
              <th aria-sort={ariaSort(sorted('dispatch_date'))} className={look.th}>{sortButton('dispatch_date', 'Date')}</th>
              <th aria-sort={ariaSort(sorted('dispatch_bill_number') || sorted('party_name'))} className={look.th}>
                <span className="inline-flex items-center gap-3">
                  {sortButton('party_name', 'Buyer')}
                  {sortButton('dispatch_bill_number', 'Bill no.')}
                </span>
              </th>
              <th aria-sort={ariaSort(sorted('lorry_number') || sorted('quality'))} className={look.th}>
                <span className="inline-flex items-center gap-3">
                  {sortButton('lorry_number', 'Lorry no.')}
                  {sortButton('quality', 'Grade')}
                </span>
              </th>
              <th className={look.th}>Transporter, ref bill no.</th>
              <th aria-sort={ariaSort(sorted('bill_weight'))} className={cn(look.th, 'text-right')}>{sortButton('bill_weight', 'Weight (MT)')}</th>
              <th className={look.th}>Status</th>
              <th className={cn(look.th, look.pinned, 'bg-slate-50')}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, d }) => (
              <tr key={id} onClick={() => onViewDetail(d)} className={cn(look.row, 'cursor-pointer', d.status === 'cancelled' && 'text-slate-600')}>
                <td className={cn(look.td, 'tabular-nums text-slate-600')}>{rowNumber(table, id)}</td>
                <td className={cn(look.td, 'whitespace-nowrap tabular-nums')}>{formatISTDate(d.dispatch_date)}</td>
                <td className={look.td}>
                  <span className="block max-w-[220px] truncate font-medium" title={buyerOf(d)}>{buyerOf(d)}</span>
                  <span className="block text-[13px] text-slate-600">{billNo(d)}</span>
                </td>
                <td className={cn(look.td, 'whitespace-nowrap')}>
                  <span className="block font-id">{d.lorry_number || '—'}</span>
                  <span className="block text-[13px] text-slate-600">{gradeOf(d)}</span>
                </td>
                <td className={look.td}>
                  <span className="block max-w-[140px] truncate" title={transporterText(d)}>{transporterText(d)}</span>
                  <span className="block font-id text-[13px] text-slate-600">{d.bill_number || '—'}</span>
                </td>
                <td className={cn(look.td, look.number, 'font-medium')}>{mt(d.bill_weight)}</td>
                <td className={look.td}>{status(d)}</td>
                <td className={cn(look.td, look.pinned, 'bg-white pr-2 group-hover:bg-slate-50')}>{actions(d)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* On a phone each dispatch is a card */}
      <ul className="divide-y divide-slate-200 md:hidden print:hidden">
        {rows.map(({ id, d }) => (
          <li key={id} onClick={() => onViewDetail(d)} className="cursor-pointer px-4 pb-1.5 pt-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 font-semibold text-slate-900">{buyerOf(d)}</span>
              {status(d)}
            </div>
            <p className="mt-0.5 text-[13px] text-slate-600">
              <span className="tabular-nums">{formatISTDate(d.dispatch_date)}</span> · {billNo(d)}
            </p>
            <div className="mt-2 flex items-end justify-between gap-3">
              <span className="min-w-0 text-slate-800">
                <span className="block font-id">{d.lorry_number || '—'}</span>
                {gradeOf(d)}
              </span>
              <span className="shrink-0 text-base font-semibold tabular-nums text-slate-900">{mt(d.bill_weight)} MT</span>
            </div>
            <p className="mt-1 text-[13px] text-slate-600">
              {transporterText(d)}
              {d.bill_number && <> · Ref bill no. <span className="font-id">{d.bill_number}</span></>}
            </p>
            <div className="-mr-3 mt-1">{actions(d)}</div>
          </li>
        ))}
      </ul>

      <p className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold tabular-nums text-slate-900">
        <span>Total dispatched only ({dispatched.length} of {data.length})</span>{' '}
        <span>{mt(totalBillWeight)} MT</span>
      </p>

      <Pagination noun="dispatches" page={pagination.pageIndex + 1} pageSize={pagination.pageSize} total={data.length} onPage={(p) => table.setPageIndex(p - 1)} />
    </div>
  )
}

export default DispatchTable
