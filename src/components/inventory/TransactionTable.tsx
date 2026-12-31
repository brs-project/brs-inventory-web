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
import { Eye, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { ActionMenu } from '@components/ui/ActionMenu'
import { Badge } from '@components/ui/Badge'
import { LoadingState } from '@components/ui/LoadingState'
import { Pagination } from '@components/ui/Pagination'
import { SortButton } from '@components/ui/SortButton'
import { ariaSort } from '@lib/sort'
import { card, iconButton, input, table as look } from '@components/ui/styles'
import { useAuth } from '@hooks/useAuth'
import { formatISTDate } from '@lib/dateUtils'
import { INWARD_STATUS } from '@lib/entryStatus'
import { canEnterWeights } from '@lib/permissions'
import { cn } from '@lib/utils'
import type { InventoryTransaction } from '@types'

export interface TransactionTableProps {
  data: InventoryTransaction[]
  isLoading?: boolean
  totalFilteredCount?: number
  onViewDetail: (txn: InventoryTransaction) => void
  onDeleteTxn: (txn: InventoryTransaction) => void
  /** Admin only: opens the stock adjustment dialog for this inward row. */
  onAdjustStock?: (txn: InventoryTransaction) => void
  /** Admin only: opens Add dispatch with this row's grade and the grade's available quantity. */
  onDispatchNext?: (txn: InventoryTransaction) => void
  onResetFilters?: () => void
}

const mt = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
const round = (n: number) => Math.round(n * 1000) / 1000
const supplierOf = (t: InventoryTransaction) => t.parties?.party_name || t.party_id
const gradeOf = (t: InventoryTransaction) => t.qualities?.quality_name || t.quality_id
const lorryOf = (t: InventoryTransaction) => t.vehicles_in?.lorry_number || t.vehicle_in_id || ''

/** What can be sorted. The cells are drawn below, once for the table and once for the phone cards. */
const COLUMNS: ColumnDef<InventoryTransaction>[] = [
  { accessorKey: 'transaction_date' },
  { id: 'party_name', accessorFn: supplierOf },
  { accessorKey: 'bill_number' },
  { id: 'quality_name', accessorFn: gradeOf },
  { accessorKey: 'inward_weight' },
]

export function TransactionTable({
  data,
  isLoading = false,
  totalFilteredCount,
  onViewDetail,
  onDeleteTxn,
  onAdjustStock,
  onDispatchNext,
  onResetFilters,
}: TransactionTableProps) {
  const { user } = useAuth()
  const { pathname, search } = useLocation()
  const here = pathname + search
  const canDelete = user?.role === 'admin' || user?.role === 'manager'
  const canEdit = canEnterWeights(user?.role)
  const isAdmin = user?.role === 'admin'

  const [sorting, setSorting] = useState<SortingState>([{ id: 'transaction_date', desc: true }])
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 25 })

  // Totals count received entries only. Drafts and cancelled entries stay in the list but are not stock.
  const totals = useMemo(() => {
    const received = data.filter((r) => r.status === 'completed')
    return {
      received: received.length,
      inward: round(received.reduce((sum, r) => sum + (r.inward_weight || 0), 0)),
    }
  }, [data])

  // Same date, supplier, grade, lorry and weight: probably entered twice
  const dupIds = useMemo(() => {
    const seen = new Map<string, string[]>()
    for (const r of data) {
      if (r.status === 'cancelled') continue
      const k = [String(r.transaction_date).slice(0, 10), r.party_id, r.quality_id, lorryOf(r), r.inward_weight || 0].join('|')
      seen.set(k, [...(seen.get(k) || []), r.id])
    }
    const out = new Set<string>()
    seen.forEach((ids) => ids.length > 1 && ids.forEach((id) => out.add(id)))
    return out
  }, [data])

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
  const rows = table.getRowModel().rows.map((r) => r.original)

  const sorted = (id: string) => table.getColumn(id)?.getIsSorted() || false
  const sortButton = (id: string, label: string) => (
    <SortButton dir={sorted(id)} onClick={() => table.getColumn(id)?.toggleSorting()}>{label}</SortButton>
  )

  const status = (txn: InventoryTransaction) => (
    <span className="inline-flex flex-col items-start gap-1">
      <Badge tone={INWARD_STATUS[txn.status].tone}>{INWARD_STATUS[txn.status].word}</Badge>
      {dupIds.has(txn.id) && (
        <span className="text-xs font-medium text-amber-800" title="Same date, supplier, grade, lorry and weight as another row">
          Possible duplicate
        </span>
      )}
    </span>
  )

  const billNo = (txn: InventoryTransaction) => (
    <span className={cn('font-id', txn.status === 'cancelled' && 'line-through')} title={txn.bill_number || 'No bill number'}>
      {txn.bill_number || '—'}
    </span>
  )

  const weightIn = (txn: InventoryTransaction) => (txn.inward_weight ? mt(txn.inward_weight) : '—')

  /** Clicks here must not also open the row. */
  const actions = (txn: InventoryTransaction) => (
    <div className="flex items-center justify-end print:hidden" onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => onViewDetail(txn)} title="View details" aria-label="View details" className={iconButton()}>
        <Eye className="h-4 w-4" aria-hidden="true" />
      </button>
      {canEdit && (
        <Link to={`/inventory/edit/${txn.id}`} state={{ from: here }} title="Edit transaction" aria-label="Edit transaction" className={iconButton()}>
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </Link>
      )}
      {canDelete && (
        <button type="button" onClick={() => onDeleteTxn(txn)} title="Delete transaction" aria-label="Delete transaction" className={iconButton('hover:bg-red-50 hover:text-red-700')}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
      {isAdmin && (onDispatchNext || onAdjustStock) && (
        <ActionMenu
          label={`More actions for ${txn.bill_number || 'this entry'}`}
          className={iconButton()}
          items={[
            ...(onDispatchNext ? [{ label: 'Dispatch next', hint: 'Add dispatch with this grade and the quantity in stock', onSelect: () => onDispatchNext(txn) }] : []),
            ...(onAdjustStock ? [{ label: 'Adjust', hint: 'Add material / adjust stock', onSelect: () => onAdjustStock(txn) }] : []),
          ]}
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </ActionMenu>
      )}
    </div>
  )

  const nothing = (
    <p className="px-4 py-10 text-center text-sm text-slate-600">
      Nothing found.{' '}
      {onResetFilters && (
        <button type="button" onClick={onResetFilters} className="cursor-pointer font-medium text-primary hover:underline">
          Clear search
        </button>
      )}
    </p>
  )

  return (
    <div className={card}>
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 print:hidden">
        <span className="text-sm text-slate-600">
          {!isLoading && (
            <>
              Showing <strong className="font-semibold text-slate-900">{data.length}</strong>{' '}
              {totalFilteredCount && totalFilteredCount > data.length ? `of ${totalFilteredCount} transactions` : 'transactions'}
            </>
          )}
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

      {isLoading ? <LoadingState /> : rows.length === 0 ? nothing : (
        <>
          {/* From 768px, and on paper */}
          <div className={cn(look.scroll, 'hidden md:block print:block')}>
            <table className={look.root}>
              <thead className={look.head}>
                <tr>
                  <th aria-sort={ariaSort(sorted('transaction_date'))} className={look.th}>{sortButton('transaction_date', 'Date')}</th>
                  <th aria-sort={sorted('bill_number') ? ariaSort(sorted('bill_number')) : ariaSort(sorted('party_name'))} className={look.th}>
                    <span className="inline-flex items-center gap-3">
                      {sortButton('party_name', 'Supplier')}
                      {sortButton('bill_number', 'Bill no.')}
                    </span>
                  </th>
                  <th aria-sort={ariaSort(sorted('quality_name'))} className={look.th}>
                    <span className="inline-flex items-center gap-3">
                      Lorry no.
                      {sortButton('quality_name', 'Grade')}
                    </span>
                  </th>
                  <th aria-sort={ariaSort(sorted('inward_weight'))} className={cn(look.th, 'text-right')}>{sortButton('inward_weight', 'Weight in (MT)')}</th>
                  <th className={look.th}>Status</th>
                  <th className={cn(look.th, look.pinned, 'bg-slate-50')}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((txn) => (
                  <tr key={txn.id} onClick={() => onViewDetail(txn)} className={cn(look.row, 'cursor-pointer', txn.status === 'cancelled' && 'text-slate-600')}>
                    <td className={cn(look.td, 'whitespace-nowrap tabular-nums')}>{formatISTDate(txn.transaction_date)}</td>
                    <td className={look.td}>
                      <span className="block max-w-[220px] truncate font-medium" title={supplierOf(txn)}>{supplierOf(txn)}</span>
                      <span className="block text-[13px] text-slate-600">{billNo(txn)}</span>
                    </td>
                    <td className={cn(look.td, 'whitespace-nowrap')}>
                      <span className="block font-id">{lorryOf(txn) || '—'}</span>
                      <span className="block text-[13px] text-slate-600">{gradeOf(txn)}</span>
                    </td>
                    <td className={cn(look.td, look.number, 'font-medium')}>{weightIn(txn)}</td>
                    <td className={look.td}>{status(txn)}</td>
                    <td className={cn(look.td, look.pinned, 'bg-white pr-2 group-hover:bg-slate-50')}>{actions(txn)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className={look.foot}>
                <tr>
                  <td colSpan={3} className={cn(look.td, 'py-3')}>
                    Total, completed only ({totals.received} of {data.length} {data.length === 1 ? 'entry' : 'entries'})
                  </td>
                  <td className={cn(look.td, look.number)}>{mt(totals.inward)}</td>
                  <td />
                  <td className={cn(look.pinned, 'bg-slate-50')} />
                </tr>
              </tfoot>
            </table>
          </div>

          {/* On a phone each entry is a card */}
          <ul className="divide-y divide-slate-200 md:hidden print:hidden">
            {rows.map((txn) => (
              <li key={txn.id} onClick={() => onViewDetail(txn)} className="cursor-pointer px-4 pb-1.5 pt-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 font-semibold text-slate-900">{supplierOf(txn)}</span>
                  {status(txn)}
                </div>
                <p className="mt-0.5 text-[13px] text-slate-600">
                  <span className="tabular-nums">{formatISTDate(txn.transaction_date)}</span> · {billNo(txn)}
                </p>
                <div className="mt-2 flex items-end justify-between gap-3">
                  <span className="min-w-0 text-slate-800">
                    <span className="block font-id">{lorryOf(txn) || '—'}</span>
                    {gradeOf(txn)}
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block text-base font-semibold text-slate-900">{weightIn(txn)}{txn.inward_weight ? ' MT' : ''}</span>
                  </span>
                </div>
                <div className="-mr-3 mt-1">{actions(txn)}</div>
              </li>
            ))}
          </ul>
        </>
      )}

      {!isLoading && (
        <Pagination page={pagination.pageIndex + 1} pageSize={pagination.pageSize} total={data.length} onPage={(p) => table.setPageIndex(p - 1)} />
      )}
    </div>
  )
}

export default TransactionTable
