import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, MoreHorizontal } from 'lucide-react'
import { formatISTDate } from '@lib/dateUtils'
import { invoiceAmount } from '@lib/billCalculations'
import { NOT_RATED, billBalance, excludedNote, isLockedByPayment, isUnrated, sumLeft } from '@lib/agreedRate'
import { BILL_STATE, billAction, billState } from '@lib/billStatus'
import { canEditBilling } from '@lib/permissions'
import { cn } from '@lib/utils'
import { useAuth } from '@hooks/useAuth'
import { ActionMenu } from '@components/ui/ActionMenu'
import { StatusText } from '@components/ui/StatusDot'
import { BillAmount } from './BillAmount'
import type { BillEntry } from '@types'

export interface BillTableProps {
  data: BillEntry[]
  onView: (entry: BillEntry) => void
  onEdit: (entry: BillEntry) => void
  onDelete: (entry: BillEntry) => void
  /** Opens the payment window. */
  onMarkAsPaid?: (entry: BillEntry) => void
  /** Opens the window for a missing rate. */
  onAddRate?: (entry: BillEntry) => void
}

const plain = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const notRated = <span className="font-sans text-[11px] font-medium text-slate-500">{NOT_RATED}</span>
const num = 'text-right font-mono tabular-nums'
const small = 'block truncate text-[11px] text-slate-500'

/** The bills of one tab. On a phone each row becomes a small card (bill-table in index.css), so nothing has to be scrolled sideways. */
export function BillTable({ data, onView, onEdit, onDelete, onMarkAsPaid, onAddRate }: BillTableProps) {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const canModify = canEditBilling(user?.role)
  const [newestFirst, setNewestFirst] = useState(true)

  const rows = useMemo(() => {
    const byDate = [...data].sort((a, b) => b.bill_date.localeCompare(a.bill_date) || b.id.localeCompare(a.id))
    return newestFirst ? byDate : byDate.reverse()
  }, [data, newestFirst])

  const left = useMemo(() => sumLeft(data), [data])
  const leftText = (n: number) => (data.length > 0 && left.known === 0 ? '—' : `₹${plain(n)}`)
  const noInvoice = data.filter((e) => e.bill_rate === null).length
  const noAmount = data.filter((e) => e.bill_rate === null || e.balance?.owed === null).length
  const leftOut = isAdmin
    ? [excludedNote(data.filter((e) => e.bill_rate !== null && isUnrated(e)).length), noInvoice > 0 ? `${noInvoice} without an invoice rate, left out` : ''].filter(Boolean).join(' · ')
    : noAmount > 0 ? `${noAmount} without an ${noAmount === noInvoice ? 'invoice rate' : 'amount'}, left out` : ''
  const invoiceTotal = data.reduce((sum, e) => sum + (invoiceAmount(e) ?? 0), 0)

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="overflow-x-auto rounded-t-xl">
        <table className="bill-table w-full text-left text-[13px]">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
            <tr>
              <th className="pl-3">
                <button type="button" onClick={() => setNewestFirst((v) => !v)} className="inline-flex cursor-pointer items-center gap-1 hover:text-slate-900">
                  Date {newestFirst ? <ArrowDown className="h-3 w-3" aria-label="newest first" /> : <ArrowUp className="h-3 w-3" aria-label="oldest first" />}
                </button>
              </th>
              <th>Supplier</th>
              <th>Lorry, grade</th>
              <th className="text-right">Weight (MT)</th>
              <th className="text-right">Invoice (₹/kg)</th>
              {isAdmin && <th className="text-right">Agreed (₹/kg)</th>}
              {isAdmin && <th className="text-right">Difference (₹/kg)</th>}
              {!isAdmin && <th className="text-right">Invoice amount (₹)</th>}
              <th className="bill-pin bill-pin-left text-right">Amount left (₹)</th>
              <th className="bill-pin bill-pin-status">Status</th>
              <th className="bill-pin bill-pin-action print:hidden"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((entry) => {
              const awaiting = entry.bill_rate === null
              const state = BILL_STATE[billState(entry, isAdmin)]
              const action = billAction(entry, user?.role)
              const onAction = action === 'pay' ? onMarkAsPaid : action === 'rate' ? onAddRate : undefined
              const free = canModify && !isLockedByPayment(entry)
              const amount = invoiceAmount(entry)
              return (
                <tr
                  key={entry.id}
                  tabIndex={0}
                  title="Open bill details"
                  onClick={() => onView(entry)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onView(entry) }}
                  className="group h-12 cursor-pointer whitespace-nowrap hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
                >
                  <td className="bill-date pl-3 tabular-nums text-slate-700">{formatISTDate(entry.bill_date)}</td>
                  <td className="bill-supplier">
                    <span className="block truncate text-slate-900" title={entry.parties?.party_name}>{entry.parties?.party_name || '—'}</span>
                    <span className={small} title={entry.party_code}>{[entry.bill_number, entry.party_code].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className="bill-lorry">
                    <span className="block font-id text-xs text-slate-800">{entry.lorry_number || '—'}</span>
                    <span className={small}>{entry.qualities?.quality_name || '—'}</span>
                  </td>
                  <td className={cn('bill-extra text-slate-900', num)}>{entry.quantity_mt.toFixed(3)}</td>
                  <td className={cn('bill-extra text-slate-700', num)}>{awaiting ? '—' : entry.bill_rate!.toFixed(2)}</td>
                  {isAdmin && <td className={cn('bill-extra text-slate-700', num)}>{entry.actual_rate === null ? notRated : entry.actual_rate.toFixed(2)}</td>}
                  {isAdmin && (
                    <td className={cn('bill-extra text-slate-700', num)}>
                      {awaiting ? '—' : entry.rate_difference === null ? notRated : `${entry.rate_difference > 0 ? '+' : ''}${entry.rate_difference.toFixed(2)}`}
                    </td>
                  )}
                  {!isAdmin && <td className={cn('bill-extra text-slate-700', num)}>{amount === null ? '—' : plain(amount)}</td>}
                  <td className={cn('bill-pin bill-pin-left font-medium text-slate-900', num)}>
                    {isAdmin && isUnrated(entry) && !awaiting ? notRated : <BillAmount balance={billBalance(entry)} />}
                  </td>
                  <td className="bill-pin bill-pin-status"><StatusText label={state.label} tone={state.tone} /></td>
                  <td className="bill-pin bill-pin-action print:hidden" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1">
                      {onAction && (
                        <button
                          type="button"
                          onClick={() => onAction(entry)}
                          className="h-7 cursor-pointer rounded-md border border-primary-200 bg-primary-50 px-2 text-xs font-medium text-primary-700 hover:bg-primary-100"
                        >
                          {action === 'pay' ? 'Record payment' : 'Add rate'}
                        </button>
                      )}
                      <ActionMenu
                        label="More actions"
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-slate-600 hover:bg-slate-200"
                        items={[
                          { label: 'View details', onSelect: () => onView(entry) },
                          ...(free ? [{ label: 'Edit bill', onSelect: () => onEdit(entry) }, { label: 'Delete bill', danger: true, onSelect: () => onDelete(entry) }] : []),
                        ]}
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </ActionMenu>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {data.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-600">No bills found. Change the search, status or dates.</p>}
      </div>
      <div data-testid="billing-totals" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-b-xl border-t border-slate-200 bg-slate-50 px-3 py-2.5 text-sm tabular-nums text-slate-700">
        <span>
          {data.length} {data.length === 1 ? 'bill' : 'bills'}, <span className="font-mono">{data.reduce((sum, e) => sum + e.quantity_mt, 0).toFixed(3)}</span> MT
        </span>
        <span>
          {!isAdmin && <>Invoice amount <strong className="font-mono">{data.length > 0 && noInvoice === data.length ? '—' : `₹${plain(invoiceTotal)}`}</strong> · </>}
          To pay <strong className="font-mono">{leftText(left.toPay)}</strong> · To receive <strong className="font-mono">{leftText(left.toReceive)}</strong>
          {leftOut && <span className="text-slate-500"> · {leftOut}</span>}
        </span>
      </div>
    </div>
  )
}

export default BillTable
