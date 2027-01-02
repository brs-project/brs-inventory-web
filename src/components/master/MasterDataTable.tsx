import React, { useState, useEffect, useRef } from 'react'
import {
  useReactTable,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table'
import { Download, Plus } from 'lucide-react'
import { LoadingState } from '@components/ui/LoadingState'
import { Pagination } from '@components/ui/Pagination'
import { SearchBox } from '@components/ui/SearchBox'
import { SortButton } from '@components/ui/SortButton'
import { ariaSort } from '@lib/sort'
import { button, card, input, table as look } from '@components/ui/styles'
import { cn } from '@lib/utils'

/** What a column can say about itself in columnDef.meta. */
interface ColumnMeta {
  /** 'right' for figures. */
  align?: 'left' | 'right'
  /** The name of the row: the heading of its card on a phone. */
  title?: boolean
}

export interface MasterDataTableProps<TData> {
  columns: ColumnDef<TData, any>[]
  data: TData[]
  isLoading?: boolean
  searchPlaceholder?: string
  onAdd?: () => void
  addButtonLabel?: string
  onExport?: () => void
  exportButtonLabel?: string
  searchQuery?: string
  onSearchChange?: (value: string) => void
  statusFilter?: 'all' | 'active' | 'inactive'
  onStatusFilterChange?: (status: 'all' | 'active' | 'inactive') => void
  statusCounts?: {
    all: number
    active: number
    inactive: number
  }
  /** Set when the list could not be loaded. Shown in place of the rows, so a failure never looks like an empty list. */
  loadError?: string
  onRetry?: () => void
  emptyTitle?: string
  emptyDescription?: string
  rightActions?: React.ReactNode
  pageSizeOptions?: number[]
  initialPageSize?: number
  renderMobileCard?: (item: TData) => React.ReactNode
}

export function MasterDataTable<TData>({
  columns,
  data,
  isLoading,
  searchPlaceholder = 'Search records...',
  onAdd,
  addButtonLabel = 'Add Record',
  onExport,
  exportButtonLabel = 'Export',
  searchQuery = '',
  onSearchChange,
  statusFilter = 'all',
  onStatusFilterChange,
  statusCounts,
  loadError,
  onRetry,
  emptyTitle = 'No records found',
  emptyDescription = 'There are no items matching your search criteria. Add a new record or reset filters to get started.',
  rightActions,
  pageSizeOptions = [10, 25, 50],
  initialPageSize = 10,
  renderMobileCard,
}: MasterDataTableProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>([])
  const [pagination, setPagination] = useState({
    pageIndex: 0,
    pageSize: initialPageSize,
  })

  const searchInputRef = useRef<HTMLInputElement>(null)

  // Keyboard shortcut: Pressing '/' or 'Cmd+K' / 'Ctrl+K' focuses search input
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is currently typing in an input, textarea, or contentEditable
      if (
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(
          (document.activeElement?.tagName || '')
        )
      ) {
        return
      }

      if (e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key === 'k')) {
        e.preventDefault()
        searchInputRef.current?.focus()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // TanStack Table Instance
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
    getFilteredRowModel: getFilteredRowModel(),
  })

  const failedNotice = loadError && (
    <div role="alert" className="text-sm text-red-700">
      {loadError}
      {onRetry && (
        <button type="button" onClick={onRetry} className="ml-2 cursor-pointer font-medium underline">
          Try again
        </button>
      )}
    </div>
  )

  const isFiltered = searchQuery !== '' || statusFilter !== 'all'
  const rows = table.getRowModel().rows
  const metaOf = (column: ColumnDef<TData, any>) => (column.meta ?? {}) as ColumnMeta

  let instead: React.ReactNode = null
  if (isLoading) instead = <LoadingState />
  else if (failedNotice) instead = <div className="px-4 py-10 text-center">{failedNotice}</div>
  else if (rows.length === 0)
    instead = (
      <div className="px-4 py-10 text-center">
        <p className="text-sm text-slate-700">{emptyTitle}</p>
        {emptyDescription && <p className="mt-1 text-sm text-slate-600">{emptyDescription}</p>}
        {isFiltered && (
          <button
            type="button"
            onClick={() => {
              onSearchChange?.('')
              onStatusFilterChange?.('all')
            }}
            className={button('outline', 'mt-3')}
          >
            Reset Search Filters
          </button>
        )}
      </div>
    )

  return (
    <div className={cn(card, 'overflow-hidden')}>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
        <SearchBox inputRef={searchInputRef} placeholder={searchPlaceholder} value={searchQuery} onChange={(v) => onSearchChange?.(v)} className="sm:w-96" />
        {onStatusFilterChange && (
          <label className="flex w-full items-center gap-2 text-sm text-slate-700 sm:w-auto">
            Show
            <select
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value as 'all' | 'active' | 'inactive')}
              aria-label="Filter by status"
              className={input(false, 'cursor-pointer sm:w-36 md:h-9')}
            >
              <option value="all">All{typeof statusCounts?.all === 'number' ? ` (${statusCounts.all})` : ''}</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 text-sm text-slate-700">
            Rows per page
            <select value={pagination.pageSize} onChange={(e) => table.setPageSize(Number(e.target.value))} className={input(false, 'w-20 cursor-pointer md:h-9')}>
              {pageSizeOptions.map((sz) => <option key={sz} value={sz}>{sz}</option>)}
            </select>
          </label>
        {(rightActions || onExport || onAdd) && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {rightActions}
            {onExport && (
              <button type="button" onClick={onExport} className={button()}>
                <Download className="h-4 w-4" aria-hidden="true" />
                {exportButtonLabel}
              </button>
            )}
            {onAdd && (
              <button type="button" onClick={onAdd} className={button('main')}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {addButtonLabel}
              </button>
            )}
          </div>
        )}
      </div>

      {instead ?? (
        <>
          {renderMobileCard && <div className="space-y-3 p-3 md:hidden">{rows.map((row) => renderMobileCard(row.original))}</div>}
          <div className={cn(look.scroll, renderMobileCard && 'hidden md:block')}>
            <table className={cn(look.root, look.cards, 'md:[&_td]:px-2 md:[&_th]:whitespace-normal md:[&_th]:px-2')}>
              <thead className={look.head}>
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id}>
                    {headerGroup.headers.map((header) => {
                      const { column } = header
                      const label = flexRender(column.columnDef.header, header.getContext())
                      const dir = column.getIsSorted()
                      return (
                        <th
                          key={header.id}
                          scope="col"
                          aria-sort={column.getCanSort() ? ariaSort(dir) : undefined}
                          className={cn(look.th, metaOf(column.columnDef).align === 'right' && 'text-right', column.id === 'actions' && [look.pinned, 'bg-slate-50'])}
                        >
                          {column.getCanSort() ? <SortButton dir={dir} onClick={() => column.toggleSorting()}>{label}</SortButton> : label}
                        </th>
                      )
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className={look.row}>
                    {row.getVisibleCells().map(({ id, column, getContext }) => {
                      const { header, cell } = column.columnDef
                      const { align, title } = metaOf(column.columnDef)
                      const actions = column.id === 'actions'
                      return (
                        <td
                          key={id}
                          data-label={!title && !actions && typeof header === 'string' ? header : undefined}
                          className={cn(look.td, align === 'right' && look.number, title && 'card-title', actions && [look.pinned, 'card-corner bg-white group-hover:bg-slate-50'])}
                        >
                          {flexRender(cell, getContext())}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {!loadError && !isLoading && data.length > 0 && (
        <Pagination page={pagination.pageIndex + 1} pageSize={pagination.pageSize} total={data.length} noun="records" onPage={(p) => table.setPageIndex(p - 1)} />
      )}
    </div>
  )
}

export default MasterDataTable
