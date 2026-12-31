import { formatISTDate } from '@lib/dateUtils'
import { useState, useMemo } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  type ColumnDef,
  type PaginationState,
  type SortingState,
  flexRender,
} from '@tanstack/react-table'
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Eye,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react'
import { useAuth } from '@hooks/useAuth'
import { canEnterWeights } from '@lib/permissions'
import { SkeletonTable } from '@components/ui/Skeleton'
import { rowNumber } from '@lib/rowNumber'
import { transporterText } from '@lib/transporterText'
import type { DispatchEntry } from '@types'

export interface DispatchTableProps {
  data: DispatchEntry[]
  isLoading?: boolean
  onViewDetail: (dispatch: DispatchEntry) => void
  onDeleteDispatch: (dispatch: DispatchEntry) => void
}

export function DispatchTable({
  data,
  isLoading = false,
  onViewDetail,
  onDeleteDispatch,
}: DispatchTableProps) {
  const { user } = useAuth()
  const { pathname, search } = useLocation()
  const here = pathname + search
  const role = (user?.role || '').toLowerCase()
  const canDelete = role === 'admin' || role === 'manager'
  const canEdit = canEnterWeights(user?.role)

  const [sorting, setSorting] = useState<SortingState>([
    { id: 'dispatch_date', desc: true },
  ])
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 25 })
  const { pageIndex, pageSize } = pagination

  // The total counts loads that left. Drafts and cancelled ones stay in the list but not in the weight.
  const dispatched = useMemo(() => data.filter((d) => d.status === 'dispatched'), [data])
  const totalBillWeight = useMemo(() => dispatched.reduce((sum, d) => sum + (d.bill_weight || 0), 0), [dispatched])


  const columns = useMemo<ColumnDef<DispatchEntry>[]>(
    () => [
      {
        id: 'index',
        header: '#',
        cell: ({ row, table }) => (
          <span className="text-zinc-400 font-mono text-xs font-medium block text-center">
            {rowNumber(table, row.id)}
          </span>
        ),
        enableSorting: false,
        size: 44,
      },
      {
        accessorKey: 'dispatch_date',
        header: ({ column }) => (
          <button
            type="button"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            className="flex items-center justify-center gap-1 w-full text-center hover:text-zinc-900 transition-colors cursor-pointer"
          >
            <span>Date</span>
            {column.getIsSorted() === 'asc' ? (
              <ArrowUp className="h-3 w-3 text-zinc-900" />
            ) : column.getIsSorted() === 'desc' ? (
              <ArrowDown className="h-3 w-3 text-zinc-900" />
            ) : (
              <ArrowUpDown className="h-2.5 w-2.5 opacity-50" />
            )}
          </button>
        ),
        cell: ({ row }) => {
          return (
            <div className="text-center space-y-0.5 whitespace-nowrap">
              <span className="font-mono text-xs font-semibold text-zinc-700 block">
                {formatISTDate(row.original.dispatch_date)}
              </span>
            </div>
          )
        },
        size: 115,
      },
      {
        id: 'quality',
        accessorFn: (row) => row.qualities?.quality_name || row.quality_id,
        header: ({ column }) => (
          <button
            type="button"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            className="flex items-center gap-1 hover:text-zinc-900 transition-colors cursor-pointer"
          >
            <span>Grade</span>
            {column.getIsSorted() === 'asc' ? (
              <ArrowUp className="h-3 w-3 text-zinc-900" />
            ) : column.getIsSorted() === 'desc' ? (
              <ArrowDown className="h-3 w-3 text-zinc-900" />
            ) : (
              <ArrowUpDown className="h-2.5 w-2.5 opacity-50" />
            )}
          </button>
        ),
        cell: ({ row }) => {
          const name = row.original.qualities?.quality_name || row.original.quality_id
          return <span className="whitespace-nowrap text-sm text-zinc-900">{name}</span>
        },
        size: 130,
      },
      {
        accessorKey: 'lorry_number',
        header: ({ column }) => (
          <button
            type="button"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            className="flex items-center gap-1 hover:text-zinc-900 transition-colors cursor-pointer"
          >
            <span>Lorry no.</span>
            {column.getIsSorted() === 'asc' ? (
              <ArrowUp className="h-3 w-3 text-zinc-900" />
            ) : column.getIsSorted() === 'desc' ? (
              <ArrowDown className="h-3 w-3 text-zinc-900" />
            ) : (
              <ArrowUpDown className="h-2.5 w-2.5 opacity-50" />
            )}
          </button>
        ),
        cell: ({ row }) => (
          <div>
            <span className="font-id text-sm text-zinc-800 whitespace-nowrap">
              {row.original.lorry_number}
            </span>
          </div>
        ),
        size: 140,
      },
      {
        accessorKey: 'bill_weight',
        header: ({ column }) => (
          <button
            type="button"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            className="flex items-center justify-end gap-1 w-full text-right hover:text-zinc-900 transition-colors cursor-pointer"
          >
            <span>Weight (MT)</span>
            {column.getIsSorted() === 'asc' ? (
              <ArrowUp className="h-3 w-3 text-zinc-900" />
            ) : column.getIsSorted() === 'desc' ? (
              <ArrowDown className="h-3 w-3 text-zinc-900" />
            ) : (
              <ArrowUpDown className="h-2.5 w-2.5 opacity-50" />
            )}
          </button>
        ),
        cell: ({ row }) => (
          <div className="font-mono font-bold text-[13.5px] text-zinc-900 text-right tabular-nums whitespace-nowrap">
            {row.original.bill_weight.toFixed(3)}
          </div>
        ),
        size: 110,
      },
      {
        id: 'party_name',
        accessorFn: (row) => row.parties?.party_name || row.party_id,
        header: ({ column }) => (
          <button
            type="button"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            className="flex items-center gap-1 hover:text-zinc-900 transition-colors cursor-pointer"
          >
            <span>Buyer</span>
            {column.getIsSorted() === 'asc' ? (
              <ArrowUp className="h-3 w-3 text-zinc-900" />
            ) : column.getIsSorted() === 'desc' ? (
              <ArrowDown className="h-3 w-3 text-zinc-900" />
            ) : (
              <ArrowUpDown className="h-2.5 w-2.5 opacity-50" />
            )}
          </button>
        ),
        cell: ({ row }) => {
          const name = row.original.parties?.party_name || row.original.party_id
          return (
            <span className="block max-w-[200px] truncate text-sm font-medium text-zinc-900" title={name}>
              {name}
            </span>
          )
        },
        size: 170,
      },
      {
        accessorKey: 'bill_number',
        header: 'Ref bill no.',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-zinc-400 block whitespace-nowrap">
            {row.original.bill_number || '—'}
          </span>
        ),
        size: 100,
      },
      {
        accessorKey: 'transporter',
        header: 'Transporter',
        cell: ({ row }) => (
          <span
            className="italic text-xs text-zinc-600 block truncate max-w-[150px]"
            title={transporterText(row.original)}
          >
            {transporterText(row.original)}
          </span>
        ),
        size: 150,
      },
      {
        accessorKey: 'dispatch_bill_number',
        header: ({ column }) => (
          <button
            type="button"
            onClick={() => column.toggleSorting(column.getIsSorted() === 'asc')}
            className="flex items-center justify-center gap-1 w-full text-center hover:text-zinc-900 transition-colors cursor-pointer"
          >
            <span>Bill no.</span>
            {column.getIsSorted() === 'asc' ? (
              <ArrowUp className="h-3 w-3 text-zinc-900" />
            ) : column.getIsSorted() === 'desc' ? (
              <ArrowDown className="h-3 w-3 text-zinc-900" />
            ) : (
              <ArrowUpDown className="h-2.5 w-2.5 opacity-50" />
            )}
          </button>
        ),
        cell: ({ row }) => (
          <div className="text-center">
            <span className="font-id text-sm text-zinc-900 whitespace-nowrap">
              {row.original.dispatch_bill_number}
            </span>
          </div>
        ),
        size: 120,
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => {
          const s = row.original.status
          const dot = s === 'dispatched' ? 'bg-emerald-500' : s === 'draft' ? 'bg-amber-500' : 'bg-slate-400'
          const word = s === 'dispatched' ? 'Dispatched' : s === 'draft' ? 'Draft' : 'Cancelled'
          return (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-zinc-700">
              <span className={`h-2 w-2 rounded-full ${dot}`} />
              {word}
            </span>
          )
        },
        size: 110,
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original
          return (
            <div
              className="flex items-center justify-center gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => onViewDetail(item)}
                title="View Dispatch Details"
                aria-label={`View dispatch ${item.dispatch_bill_number}`}
                className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-slate-100 text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>

              {canEdit && (
                <Link
                  to={`/dispatch/edit/${item.id}`}
                state={{ from: here }}
                  title="Edit Dispatch"
                  aria-label={`Edit dispatch ${item.dispatch_bill_number}`}
                  className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-amber-50 text-slate-500 hover:text-amber-700 transition-colors cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Link>
              )}

              {canDelete && (
                <button
                  type="button"
                  onClick={() => onDeleteDispatch(item)}
                  title="Delete Dispatch"
                  aria-label={`Delete dispatch ${item.dispatch_bill_number}`}
                  className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-rose-50 text-slate-500 hover:text-rose-600 transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )
        },
        size: 100,
      },
    ],
    [canDelete, canEdit, onViewDetail, onDeleteDispatch, here]
  )

  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      pagination,
    },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  })

  // Loading state
  if (isLoading) {
    return <SkeletonTable rows={8} cols={10} />
  }

  // Empty state
  if (data.length === 0) {
    return (
      <p className="rounded-xl border border-slate-200 bg-white shadow-xs px-4 py-6 text-center text-sm text-slate-600">
        No dispatches found. Change the search or dates.
      </p>
    )
  }

  const currentPageRows = table.getRowModel().rows

  return (
    <div className="space-y-3 select-none">
      {/* 1. DESKTOP & TABLET VIEW (>= 768px) */}
      <div className="hidden md:block print:block bg-white rounded-xl border border-[#E5E7EB] shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            {/* Header */}
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr
                  key={headerGroup.id}
                  className="bg-[#F4F5F7] border-b border-[#E5E7EB] text-zinc-600 text-sm font-medium"
                >
                  {headerGroup.headers.map((header) => (
                    <th
                      key={header.id}
                      style={{ width: `${header.getSize()}px` }}
                      className="px-2 py-2 text-left border-b border-[#E5E7EB]"
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>

            {/* Body */}
            <tbody className="divide-y divide-[#F0F1F3]">
              {currentPageRows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => onViewDetail(row.original)}
                  className="h-12 hover:bg-zinc-50/90 transition-colors cursor-pointer group text-sm text-zinc-700"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-2 py-1">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-[#E5E7EB] bg-[#F4F5F7] px-4 py-2 text-sm text-zinc-700">
          <span>{data.length} dispatches</span>
          <span>
            Total dispatched only ({dispatched.length} of {data.length}) <strong className="font-mono tabular-nums">{totalBillWeight.toFixed(3)}</strong> MT
          </span>
        </div>
      </div>

      {/* 2. MOBILE CARD VIEW (< 768px) */}
      <div className="grid grid-cols-1 gap-3 md:hidden print:hidden">
        {currentPageRows.map((row) => {
          const item = row.original
                    const dateStr = formatISTDate(item.dispatch_date)

          return (
            <div
              key={item.id}
              onClick={() => onViewDetail(item)}
              className="bg-white rounded-xl p-4 shadow-xs border border-[#E5E7EB] space-y-3 cursor-pointer hover:border-zinc-300 transition-colors"
            >
              {/* Header: Date + DB No + Status */}
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-zinc-900">
                    {dateStr}
                  </span>
                  <span className="text-[11px] font-mono font-bold text-zinc-900 bg-zinc-100 px-2 py-0.5 rounded border border-zinc-200">
                    {item.dispatch_bill_number}
                  </span>
                </div>

                <div>
                  {item.status === 'dispatched' ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-blue-50 text-blue-700 border border-blue-200">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                      Dispatched
                    </span>
                  ) : item.status === 'draft' ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-amber-50 text-amber-700 border border-amber-200">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                      Draft
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-rose-50 text-rose-700 border border-rose-200">
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                      Cancelled
                    </span>
                  )}
                </div>
              </div>

              {/* Party & Lorry Plate */}
              <div>
                <h4 className="text-sm font-bold text-zinc-900">
                  {item.parties?.party_name || item.party_id}
                </h4>
                <div className="flex items-center gap-2 mt-1 text-xs text-zinc-600">
                  <span className="font-medium text-zinc-800">
                    {item.qualities?.quality_name || item.quality_id}
                  </span>
                  <span>•</span>
                  <span className="font-mono font-semibold text-zinc-700 bg-zinc-100 border border-zinc-200 px-1.5 py-0.2 rounded text-[11px]">
                    {item.lorry_number}
                  </span>
                </div>
              </div>

              {/* Weight & Transporter Grid */}
              <div className="grid grid-cols-2 gap-2 bg-[#F8F9FA] p-2.5 rounded-lg border border-[#F0F1F3] text-xs">
                <div>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase block">
                    Billed Tonnage
                  </span>
                  <span className="font-mono font-bold text-zinc-900 text-sm">
                    {item.bill_weight.toFixed(3)} MT
                  </span>
                </div>

                <div>
                  <span className="text-[10px] font-semibold text-slate-400 uppercase block">
                    Purchase Bill
                  </span>
                  <span className="font-mono font-medium text-zinc-600">
                    {item.bill_number || '—'}
                  </span>
                </div>

                <div className="col-span-2 pt-1 border-t border-slate-200/60">
                  <span className="text-[10px] font-semibold text-slate-400 uppercase block">
                    Transporter
                  </span>
                  <span className="italic text-zinc-700 truncate block">
                    {transporterText(item)}
                  </span>
                </div>
              </div>

              {/* Actions */}
              <div
                className="flex items-center justify-end gap-2 pt-1"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => onViewDetail(item)}
                  className="p-1.5 rounded-lg border border-[#E5E7EB] hover:bg-slate-50 text-slate-600"
                  title="View Details"
                >
                  <Eye className="h-4 w-4" />
                </button>

                {canEdit && (
                  <Link
                    to={`/dispatch/edit/${item.id}`}
                state={{ from: here }}
                    className="p-1.5 rounded-lg border border-[#E5E7EB] hover:bg-amber-50 text-slate-600 hover:text-amber-700"
                    title="Edit Dispatch"
                  >
                    <Pencil className="h-4 w-4" />
                  </Link>
                )}

                {canDelete && (
                  <button
                    type="button"
                    onClick={() => onDeleteDispatch(item)}
                    className="p-1.5 rounded-lg border border-[#E5E7EB] hover:bg-rose-50 text-slate-600 hover:text-rose-600"
                    title="Delete Dispatch"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* 3. PAGINATION FOOTER */}
      <div className="px-4 sm:px-6 py-3 bg-white rounded-xl border border-[#E5E7EB] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-600 select-none shadow-2xs">
        <div className="flex items-center gap-2">
          <span>Rows per page:</span>
          <select
            value={pageSize}
            onChange={(e) => setPagination({ pageIndex: 0, pageSize: Number(e.target.value) })}
            className="px-2 py-0.5 rounded-md border border-[#E5E7EB] bg-white font-medium text-zinc-700 focus:outline-none focus:ring-1 focus:ring-black/10 cursor-pointer shadow-2xs"
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
          <span className="text-zinc-300">|</span>
          <span>
            Showing <strong className="font-mono text-zinc-900">{pageIndex * pageSize + 1}&ndash;{pageIndex * pageSize + currentPageRows.length}</strong> of{' '}
            <strong className="font-mono text-zinc-900">{data.length}</strong> dispatches
          </span>
        </div>

        <div className="flex items-center gap-1 self-end sm:self-center">
          <button
            type="button"
            onClick={() => table.setPageIndex(0)}
            disabled={!table.getCanPreviousPage()}
            className="w-7 h-7 flex items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-zinc-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            title="First Page"
          >
            <ChevronsLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
            className="w-7 h-7 flex items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-zinc-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            title="Previous Page"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <span className="px-2 text-xs font-medium text-zinc-600">
            Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount() || 1}
          </span>

          <button
            type="button"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
            className="w-7 h-7 flex items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-zinc-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            title="Next Page"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => table.setPageIndex(table.getPageCount() - 1)}
            disabled={!table.getCanNextPage()}
            className="w-7 h-7 flex items-center justify-center rounded-md border border-[#E5E7EB] bg-white text-zinc-600 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            title="Last Page"
          >
            <ChevronsRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}

export default DispatchTable
