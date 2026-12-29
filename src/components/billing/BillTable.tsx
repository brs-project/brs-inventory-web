import { formatISTDate, formatISTDateTime } from '@lib/dateUtils'
import { StatusText } from '@components/ui/StatusDot'
import { useState, useMemo } from 'react'
import {
  Eye,
  Edit2,
  Trash2,
  ArrowUp,
  ArrowDown,
  CreditCard,
  ChevronDown,
} from 'lucide-react'
import { formatCurrency, formatMT } from '@lib/billCalculations'
import { NOT_RATED, billBalance, excludedNote, isUnrated, payBlock, signedLeft, toInvoiceRateOrNull, sumLeft, isLockedByPayment } from '@lib/agreedRate'
import { cn } from '@lib/utils'
import { BillAmount } from './BillAmount'
import { useAuth } from '@hooks/useAuth'
import { canEditBilling } from '@lib/permissions'
import type { BillEntry } from '@types'

export interface BillTableProps {
  data: BillEntry[]
  onView: (entry: BillEntry) => void
  onEdit: (entry: BillEntry) => void
  onDelete: (entry: BillEntry) => void
  onMarkAsPaid?: (entry: BillEntry) => void
  selectable?: boolean
  selectedIds?: string[]
  onSelectionChange?: (ids: string[]) => void
}

type ViewMode = 'grouped' | 'flat'

/** A bill row created from an Inward has no invoice rate until the accountant enters it. */
const isAwaitingRate = (e: { bill_rate: number | null }) => toInvoiceRateOrNull(e.bill_rate) === null

const plain = (n: number) => Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const notRated = <span className="font-sans text-[11px] font-medium text-slate-500">{NOT_RATED}</span>

const renderAmount = (e: BillEntry) => {
  if (isAwaitingRate(e)) {
    return <span className="text-[11px] font-medium text-amber-600">Needs invoice rate</span>
  }
  if (isUnrated(e)) return notRated
  return <BillAmount balance={billBalance(e)} />
}

/** + to pay, − to receive, 0 when it is not known. */
const leftOn = (e: BillEntry) => { const b = billBalance(e); return b ? signedLeft(b) : 0 }

export function BillTable({
  data,
  onView,
  onEdit,
  onDelete,
  onMarkAsPaid,
  selectable = false,
  selectedIds = [],
  onSelectionChange,
}: BillTableProps) {
  const { user } = useAuth()
  const canModify = canEditBilling(user?.role)
  const isAdmin = user?.role === 'admin'
  const [viewMode] = useState<ViewMode>('flat')
  const [sortField, setSortField] = useState<keyof BillEntry>('bill_date')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')

  // Collapsed states for groups
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({
    exact: false,
  })

  const toggleGroup = (groupKey: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupKey]: !prev[groupKey],
    }))
  }

  // Sorting handler
  const handleSort = (field: keyof BillEntry) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortOrder('desc')
    }
  }

  // Sorted list
  const sortedData = useMemo(() => {
    return [...data].sort((a, b) => {
      let aVal = a[sortField]
      let bVal = b[sortField]

      if (sortField === 'bill_date' || sortField === 'created_at') {
        aVal = new Date(aVal as string).getTime()
        bVal = new Date(bVal as string).getTime()
      }

      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortOrder === 'asc'
          ? aVal.localeCompare(bVal)
          : bVal.localeCompare(aVal)
      }

      if (typeof aVal === 'number' && typeof bVal === 'number') {
        return sortOrder === 'asc' ? aVal - bVal : bVal - aVal
      }

      return 0
    })
  }, [data, sortField, sortOrder])

  // Grouped dataset by billing type
  const groupedData = useMemo(() => {
    const under = sortedData.filter((e) => e.billing_type === 'under')
    const over = sortedData.filter((e) => e.billing_type === 'over')
    const exact = sortedData.filter((e) => e.billing_type === 'exact')
    const unrated = sortedData.filter(isUnrated)

    return [
      {
        key: 'under',
        title: 'Under Billing (RTGS Payable)',
        dotColor: 'bg-orange-500',
        textColor: 'text-orange-700',
        borderColor: 'border-l-orange-400',
        bgSubtle: 'bg-orange-50/50',
        entries: under,
        totalQtyMT: under.reduce((sum, e) => sum + e.quantity_mt, 0),
        totalAmount: under.reduce((sum, e) => sum + leftOn(e), 0),
      },
      {
        key: 'over',
        title: 'Over Billing (Refund / Debit Memo)',
        dotColor: 'bg-red-500',
        textColor: 'text-red-700',
        borderColor: 'border-l-red-400',
        bgSubtle: 'bg-red-50/50',
        entries: over,
        totalQtyMT: over.reduce((sum, e) => sum + e.quantity_mt, 0),
        totalAmount: over.reduce((sum, e) => sum + leftOn(e), 0),
      },
      {
        key: 'exact',
        title: 'Exact Rate Match',
        dotColor: 'bg-emerald-500',
        textColor: 'text-emerald-700',
        borderColor: 'border-l-emerald-400',
        bgSubtle: 'bg-emerald-50/50',
        entries: exact,
        totalQtyMT: exact.reduce((sum, e) => sum + e.quantity_mt, 0),
        totalAmount: 0,
      },
      {
        key: 'unrated',
        title: NOT_RATED,
        dotColor: 'bg-slate-400',
        textColor: 'text-slate-600',
        borderColor: 'border-l-slate-300',
        bgSubtle: 'bg-slate-50/50',
        entries: unrated,
        totalQtyMT: unrated.reduce((sum, e) => sum + e.quantity_mt, 0),
        totalAmount: null,
      },
    ].filter((g) => g.entries.length > 0)
  }, [sortedData])

  // Overall totals
  const overallTotalMT = useMemo(
    () => data.reduce((sum, e) => sum + (e.quantity_mt || 0), 0),
    [data]
  )
  const left = useMemo(() => sumLeft(data), [data])
  const leftText = (n: number) => (data.length > 0 && left.known === 0 ? '—' : `₹${plain(n)}`)
  // Admin's total leaves out bills with either rate missing; the other roles' total leaves out bills with no invoice rate.
  const leftOutCount = useMemo(() => data.filter(isAdmin ? isUnrated : isAwaitingRate).length, [data, isAdmin])
  const leftOut = isAdmin ? excludedNote(leftOutCount) : leftOutCount > 0 ? `${leftOutCount} without an invoice rate, left out` : ''
  const overallInvoiceAmt = useMemo(
    () => data.reduce((sum, e) => sum + Math.round((e.bill_rate || 0) * (e.quantity_kg || 0)), 0),
    [data]
  )

  // Quality chip color helper
  const getQualityBadgeColor = (category?: string) => {
    switch (category?.toLowerCase()) {
      case 'scrap':
        return 'bg-blue-50 text-blue-600 border-blue-100'
      case 'heavy':
        return 'bg-amber-50 text-amber-600 border-amber-100'
      case 'processed':
        return 'bg-purple-50 text-purple-600 border-purple-100'
      case 'primary':
        return 'bg-emerald-50 text-emerald-600 border-emerald-100'
      default:
        return 'bg-gray-100 text-gray-600 border-gray-200'
    }
  }

  // Quick payment status pill helper
  const renderStatusBadge = (status: string, billingType: string) => {
    // Only Admin knows that nothing is owed. For everyone else 'exact' just means the agreed rate is hidden.
    if (isAdmin && billingType === 'exact') return <span className="text-sm text-gray-400">—</span>
    const settled = status === 'paid'
    const partial = status === 'partial'
    return (
      <StatusText
        label={settled ? 'Settled' : partial ? 'Part paid' : 'Pending'}
        tone={settled ? 'success' : 'warning'}
      />
    )
  }

  const canTakePayment = (e: BillEntry) =>
    canModify && (e.payment_status === 'pending' || e.payment_status === 'partial') && !(isAdmin && e.billing_type === 'exact') && payBlock(e) === null &&
    // The database sent this bill's amount, and there is nothing to pay or no amount yet.
    !(e.balance && !e.balance.left)

  // Selection helpers
  const handleSelectOne = (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!onSelectionChange) return
    if (selectedIds.includes(id)) {
      onSelectionChange(selectedIds.filter((x) => x !== id))
    } else {
      onSelectionChange([...selectedIds, id])
    }
  }

  if (data.length === 0) {
    return (
      <p className="rounded-xl border border-slate-200 bg-white shadow-xs px-4 py-6 text-center text-sm text-slate-600">
        No bills found. Change the search or dates.
      </p>
    )
  }

  return (
    <div className="space-y-2 select-none">
      {/* TABLE TOOLBAR */}
      <div className="bg-white rounded-t-2xl border border-b-0 border-[#ECECEE] px-4 py-2.5 flex items-center justify-between shadow-2xs">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-gray-900">
            {data.length} bills
          </span>
          <span className="text-gray-300">|</span>
          <span className="text-gray-500 flex items-center gap-1">
            <span>Sorted by</span>
            <button
              type="button"
              onClick={() => handleSort('bill_date')}
              className="font-medium text-gray-800 hover:underline inline-flex items-center gap-0.5"
            >
              <span>Date</span>
              {sortField === 'bill_date' && (
                sortOrder === 'desc' ? <ArrowDown className="w-3 h-3" /> : <ArrowUp className="w-3 h-3" />
              )}
            </button>
          </span>
        </div>

      </div>

      {/* MAIN CONTAINER */}
      <div className="bg-white rounded-b-none border border-[#ECECEE] shadow-2xs overflow-hidden">
        {/* GROUPED LEDGER VIEW */}
        {viewMode === 'grouped' ? (
          <div className="divide-y divide-gray-100">
            {groupedData.map((group) => {
              const isCollapsed = collapsedGroups[group.key]
              return (
                <div key={group.key} className="bg-white">
                  {/* GROUP HEADER */}
                  <div
                    onClick={() => toggleGroup(group.key)}
                    className="px-4 py-2.5 bg-[#FCFCFD] hover:bg-gray-100/70 border-b border-[#ECECEE] flex items-center justify-between cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="text-gray-400 hover:text-gray-600 transition-transform"
                      >
                        <ChevronDown
                          className={cn(
                            'w-4 h-4 transition-transform duration-150',
                            isCollapsed && '-rotate-90'
                          )}
                        />
                      </button>

                      <span className={cn('w-2 h-2 rounded-full', group.dotColor)} />

                      <span className="text-xs font-bold uppercase tracking-wider text-gray-800">
                        {group.title}
                      </span>

                      <span className="text-[11px] font-mono text-gray-400 ml-1">
                        ({group.entries.length} entries · {formatMT(group.totalQtyMT)})
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className={cn('text-xs font-bold font-mono', group.textColor)}>
                        {group.totalAmount === null ? NOT_RATED : `Left: ${formatCurrency(Math.abs(group.totalAmount))}`}
                      </span>
                    </div>
                  </div>

                  {/* GROUP ROWS */}
                  {!isCollapsed && (
                    <div className="divide-y divide-gray-100/70">
                      {group.entries.map((entry) => (
                        <div
                          key={entry.id}
                          onClick={() => onView(entry)}
                          className={cn(
                            'h-12 px-4 flex items-center justify-between text-xs hover:bg-[#F7F7F8]/80 cursor-pointer transition-colors group relative border-l-2',
                            group.borderColor
                          )}
                        >
                          {/* Left Details */}
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            {/* Checkbox if selectable */}
                            {selectable && (
                              <input
                                type="checkbox"
                                checked={selectedIds.includes(entry.id)}
                                onChange={(e) => handleSelectOne(entry.id, e as any)}
                                onClick={(e) => e.stopPropagation()}
                                className="w-3.5 h-3.5 rounded border-gray-300 text-gray-900 focus:ring-black"
                              />
                            )}

                            {/* Date */}
                            <div className="flex flex-col w-20 shrink-0">
                              <span className="font-mono text-[11px] text-gray-700 font-semibold">
                                {formatISTDate(entry.bill_date)}
                              </span>
                              {entry.created_at ? (
                                <span className="font-mono text-[9.5px] text-gray-400 truncate" title="Recorded At (IST)">
                                  {formatISTDateTime(entry.created_at)}
                                </span>
                              ) : null}
                            </div>

                            {/* Party */}
                            <div className="truncate min-w-0 max-w-[200px] flex items-center gap-1.5">
                              <span className="font-mono font-bold text-gray-900 shrink-0">
                                {entry.party_code}
                              </span>
                              <span className="text-gray-300 shrink-0">·</span>
                              <span className="text-gray-600 truncate group-hover:underline">
                                {entry.parties?.party_name || '—'}
                              </span>
                            </div>

                            {/* Quality Grade */}
                            <div className="hidden md:flex items-center gap-1 shrink-0">
                              <span className="text-gray-700 font-medium">
                                {entry.qualities?.quality_name || '—'}
                              </span>
                              {entry.qualities?.category && (
                                <span
                                  className={cn(
                                    'text-[9px] px-1.5 py-0.2 rounded-full border font-normal',
                                    getQualityBadgeColor(entry.qualities.category)
                                  )}
                                >
                                  {entry.qualities.category}
                                </span>
                              )}
                            </div>

                            {/* Lorry Plate */}
                            <span className="hidden lg:inline-block font-mono text-[11px] bg-gray-50 border border-gray-200 text-gray-700 px-1.5 py-0.5 rounded shrink-0">
                              {entry.lorry_number}
                            </span>
                          </div>

                          {/* Center / Right Financial Figures */}
                          <div className="flex items-center gap-4 sm:gap-6 shrink-0">
                            {/* Quantity */}
                            <div className="text-right">
                              <span className="font-mono font-medium text-gray-800 tabular-nums">
                                {entry.quantity_mt.toFixed(3)}
                              </span>
                              <span className="text-[10px] text-gray-400 ml-0.5">MT</span>
                            </div>

                            {/* Rate Difference (admin only) */}
                            {isAdmin && (
                              <div className="hidden sm:block text-right w-20">
                                <span
                                  className={cn(
                                    'font-mono text-xs font-semibold',
                                    entry.billing_type === 'under' && 'text-orange-600',
                                    entry.billing_type === 'over' && 'text-red-500',
                                    entry.billing_type === 'exact' && 'text-emerald-600'
                                  )}
                                >
                                  {isAwaitingRate(entry) ? (
                                    '—'
                                  ) : entry.rate_difference === null ? (
                                    notRated
                                  ) : (
                                    <>
                                      {entry.rate_difference > 0 ? '+' : ''}
                                      ₹{entry.rate_difference.toFixed(2)}
                                      {entry.billing_type === 'under' && ' ↑'}
                                      {entry.billing_type === 'over' && ' ↓'}
                                      {entry.billing_type === 'exact' && ' ✓'}
                                    </>
                                  )}
                                </span>
                              </div>
                            )}

                            {/* Amount column */}
                            <div className="text-right w-24 sm:w-28">
                              <span className="font-mono font-bold text-[13px] tabular-nums text-slate-700">
                                {isAdmin ? renderAmount(entry) : (
                                  isAwaitingRate(entry)
                                    ? <span className="text-[11px] font-medium text-amber-600">Needs invoice rate</span>
                                    : plain(Math.round((entry.bill_rate ?? 0) * entry.quantity_kg))
                                )}
                              </span>
                            </div>

                            {/* Status */}
                            <div className="w-16 text-center">
                              {renderStatusBadge(entry.payment_status, entry.billing_type)}
                            </div>

                            {/* Hover-Revealed Row Actions */}
                            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-100 w-20 justify-end">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onView(entry)
                                }}
                                title="View details"
                                className="p-1 rounded text-gray-400 hover:text-gray-800 hover:bg-gray-200 transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>

                              {canModify && !isLockedByPayment(entry) && (
                              <button
                                type="button"
                                aria-label="Edit entry"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onEdit(entry)
                                }}
                                title="Edit entry"
                                className="p-1 rounded text-gray-400 hover:text-gray-800 hover:bg-gray-200 transition-colors"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              )}

                              {canTakePayment(entry) && onMarkAsPaid && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    onMarkAsPaid(entry)
                                  }}
                                  title="Record payment"
                                  aria-label="Record payment"
                                  className="p-1 rounded text-orange-500 hover:text-orange-700 hover:bg-orange-50 transition-colors"
                                >
                                  <CreditCard className="w-3.5 h-3.5" />
                                </button>
                              )}

                              {canModify && !isLockedByPayment(entry) && (
                              <button
                                type="button"
                                aria-label="Delete entry"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onDelete(entry)
                                }}
                                title="Delete entry"
                                className="p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          /* FLAT TABLE VIEW */
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="border-b border-[#ECECEE] bg-[#FCFCFD] text-sm font-medium text-gray-600">
                <tr>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2">Supplier</th>
                  <th className="px-2 py-2">Grade</th>
                  <th className="px-2 py-2">Lorry no.</th>
                  <th className="px-2 py-2 text-right whitespace-nowrap">Weight (MT)</th>
                  <th className="px-2 py-2 text-right whitespace-nowrap">Invoice (₹/kg)</th>
                  {isAdmin && <th className="px-2 py-2 text-right whitespace-nowrap">Agreed (₹/kg)</th>}
                  {isAdmin && <th className="px-2 py-2 text-right whitespace-nowrap">Diff (₹/kg)</th>}
                  <th className="px-2 py-2 text-right whitespace-nowrap">{isAdmin ? 'To pay (₹)' : 'Invoice amt (₹)'}</th>
                  {!isAdmin && <th className="px-2 py-2 text-right whitespace-nowrap">Left to pay (₹)</th>}
                  <th className="px-2 py-2 text-left">Status</th>
                  <th className="px-2 py-2 w-16"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {sortedData.map((entry) => (
                  <tr
                    key={entry.id}
                    onClick={() => onView(entry)}
                    className="h-12 text-sm whitespace-nowrap hover:bg-[#F7F7F8] cursor-pointer transition-colors group"
                  >
                    <td className="px-2 py-2 tabular-nums text-gray-700">
                      {formatISTDate(entry.bill_date)}
                    </td>
                    <td className="px-2 py-2">
                      <span className="block max-w-[200px] truncate text-gray-800">
                        {entry.parties?.party_name || '—'}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-gray-700">
                      {entry.qualities?.quality_name || '—'}
                    </td>
                    <td className="px-2 py-2 font-mono text-[11px] text-gray-600">
                      {entry.lorry_number}
                    </td>
                    <td className="px-2 py-2 text-right font-mono font-medium text-gray-900">
                      {entry.quantity_mt.toFixed(3)}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-gray-500">
                      {entry.bill_rate === null ? '—' : entry.bill_rate.toFixed(2)}
                    </td>
                    {isAdmin && (
                      <td className="px-2 py-2 text-right font-mono text-gray-500">
                        {entry.actual_rate === null ? notRated : entry.actual_rate.toFixed(2)}
                      </td>
                    )}
                    {isAdmin && (
                      <td
                        className={cn(
                          'px-2 py-2 text-right font-mono font-semibold',
                          entry.billing_type === 'under' && 'text-orange-600',
                          entry.billing_type === 'over' && 'text-red-500',
                          entry.billing_type === 'exact' && 'text-emerald-600'
                        )}
                      >
                        {isAwaitingRate(entry) ? (
                          '—'
                        ) : entry.rate_difference === null ? (
                          notRated
                        ) : (
                          <>
                            {entry.rate_difference > 0 ? '+' : ''}
                            {entry.rate_difference.toFixed(2)}
                          </>
                        )}
                      </td>
                    )}
                    <td
                      className={cn(
                        'px-2 py-2 text-right font-mono font-bold',
                        isAdmin && entry.billing_type === 'under' && 'text-orange-600',
                        isAdmin && entry.billing_type === 'over' && 'text-red-600',
                        isAdmin && entry.billing_type === 'exact' && 'text-emerald-600'
                      )}
                    >
                      {isAdmin ? renderAmount(entry) : (
                        isAwaitingRate(entry)
                          ? <span className="text-[11px] font-medium text-amber-600">Needs invoice rate</span>
                          : plain(Math.round((entry.bill_rate ?? 0) * entry.quantity_kg))
                      )}
                    </td>
                    {!isAdmin && (
                      <td className="px-2 py-2 text-right font-mono font-bold"><BillAmount balance={billBalance(entry)} /></td>
                    )}
                    <td className="px-2 py-2 text-left">
                      {renderStatusBadge(entry.payment_status, entry.billing_type)}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onView(entry)
                          }}
                          className="p-1 hover:bg-gray-200 rounded text-gray-500"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canModify && !isLockedByPayment(entry) && (
                        <button
                          type="button"
                          aria-label="Edit entry"
                          onClick={(e) => {
                            e.stopPropagation()
                            onEdit(entry)
                          }}
                          className="p-1 hover:bg-gray-200 rounded text-gray-500"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        )}
                        {canTakePayment(entry) && onMarkAsPaid && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onMarkAsPaid(entry)
                          }}
                          title="Record payment"
                          aria-label="Record payment"
                          className="p-1 hover:bg-gray-200 rounded text-gray-500"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                        </button>
                        )}
                        {canModify && !isLockedByPayment(entry) && (
                        <button
                          type="button"
                          aria-label="Delete entry"
                          onClick={(e) => {
                            e.stopPropagation()
                            onDelete(entry)
                          }}
                          className="p-1 hover:bg-red-100 text-gray-400 hover:text-red-600 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between rounded-b-md border border-[#ECECEE] bg-[#FCFCFD] px-4 py-2 text-sm text-gray-700">
        <span>
          {data.length} bills, <span className="font-mono">{overallTotalMT.toFixed(3)}</span> MT
        </span>
        <span>
          {!isAdmin && <>Invoice amount (₹) <strong className="font-mono">{leftOutCount > 0 && leftOutCount === data.length ? '—' : plain(overallInvoiceAmt)}</strong> · </>}
          To pay <strong className="font-mono">{leftText(left.toPay)}</strong> · To receive <strong className="font-mono">{leftText(left.toReceive)}</strong>
          {leftOut && <span className="text-slate-500"> · {leftOut}</span>}
        </span>
      </div>
    </div>
  )
}

export default BillTable
