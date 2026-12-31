import { formatISTDate } from '@lib/dateUtils'
import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  X,
  Printer,
  Pencil,
  Trash2,
  Scale,
  ArrowDown,
} from 'lucide-react'
import { useAuth } from '@hooks/useAuth'
import { canEnterWeights } from '@lib/permissions'
import { button, iconButton } from '@components/ui/styles'
import { savedPlace } from '@lib/inwardSlip'
import type { InventoryTransaction } from '@types'

export interface TransactionDetailModalProps {
  open: boolean
  onClose: () => void
  transaction: InventoryTransaction | null
  onDelete?: (txn: InventoryTransaction) => void
}

export function TransactionDetailModal({
  open,
  onClose,
  transaction,
  onDelete,
}: TransactionDetailModalProps) {
  const { user } = useAuth()
  const { pathname, search } = useLocation()
  const canDelete = user?.role === 'admin' || user?.role === 'manager'

  // The keyboard starts in the panel, and goes back to where it was.
  const panel = useRef<HTMLDivElement>(null)
  const shown = open && !!transaction
  useEffect(() => {
    if (!shown) return
    const before = document.activeElement
    panel.current?.focus()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [shown])

  // Close on Escape, unless a question on top of the panel has just used it
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open && !e.defaultPrevented) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open || !transaction) return null

  const handlePrint = () => {
    window.print()
  }

    const party = transaction.parties
  const quality = transaction.qualities

  const inWeight = transaction.inward_weight || 0

  return (
    <div className="fixed inset-0 z-50 print:p-0 print:static">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity animate-in fade-in duration-200 z-40 print:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-In Drawer Panel from Right */}
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="inward-details-title" tabIndex={-1} className="print-alone outline-none fixed inset-y-0 right-0 w-full sm:w-[440px] bg-white shadow-2xl border-l border-zinc-200 z-50 overflow-hidden flex flex-col animate-in slide-in-from-right duration-250 print:static print:w-full print:border-none print:shadow-none">
        {/* Panel Header */}
        <div className="px-5 py-4 border-b border-zinc-200 flex items-start justify-between bg-white shrink-0">
          <div className="space-y-1 min-w-0 pr-2">
            <h2 id="inward-details-title" className="text-base font-bold text-zinc-900 truncate">
              Weighbridge Transaction
            </h2>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono font-bold text-zinc-700">
                {transaction.bill_number || transaction.id.slice(0, 12)}
              </span>
              <span className="text-zinc-300">&bull;</span>
              <span className="text-xs text-zinc-500 font-medium">
                {formatISTDate(transaction.transaction_date)}
              </span>
              <span className="text-zinc-300">&bull;</span>
              {/* Status Badge */}
              {transaction.status === 'completed' && (
                <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.2 rounded-full">
                  ✓ Done
                </span>
              )}
              {transaction.status === 'draft' && (
                <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold px-2 py-0.2 rounded-full">
                  ◌ Draft
                </span>
              )}
              {transaction.status === 'cancelled' && (
                <span className="inline-flex items-center gap-1 bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold px-2 py-0.2 rounded-full">
                  ✕ Void
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className={iconButton('print:hidden')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 text-sm print:text-xs">
          {/* Section 1: Party & Material Spec */}
          <div className="px-5 py-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-600 print:text-zinc-400 mb-2">
              PARTY &amp; COMMODITY
            </h3>

            <div className="flex justify-between items-start py-0.5">
              <span className="text-zinc-600 print:text-zinc-400 w-28 shrink-0 font-medium">From Party:</span>
              <div className="text-right flex-1 min-w-0">
                <span className="font-semibold text-zinc-900 block truncate">
                  {party?.party_name || transaction.party_id}
                </span>
                {party?.party_code && (
                  <span className="text-[10px] font-mono text-zinc-600 print:text-zinc-400 block">
                    {party.party_code}
                    {party.city ? ` • ${party.city}` : ''}
                  </span>
                )}
              </div>
            </div>

            <div className="flex justify-between items-start py-0.5">
              <span className="text-zinc-600 print:text-zinc-400 w-28 shrink-0 font-medium">Quality Spec:</span>
              <div className="text-right flex-1 flex items-center justify-end gap-1.5">
                <span className="font-semibold text-zinc-900">
                  {quality?.quality_name || transaction.quality_id}
                </span>
                {quality?.category && (
                  <span className="bg-blue-50 text-blue-600 border border-blue-100 text-[10px] font-bold uppercase px-1.5 py-0.2 rounded">
                    {quality.category}
                  </span>
                )}
              </div>
            </div>

            <div className="flex justify-between items-start py-0.5">
              <span className="text-zinc-600 print:text-zinc-400 w-28 shrink-0 font-medium">Storage Bay:</span>
              <span className="font-medium text-zinc-800 text-right flex-1">
                {savedPlace(transaction)}
              </span>
            </div>

            <div className="flex justify-between items-start py-0.5">
              <span className="text-zinc-600 print:text-zinc-400 w-28 shrink-0 font-medium">Bill / Inv Ref:</span>
              <span className="font-mono font-semibold text-zinc-900 text-right flex-1">
                {transaction.bill_number || '—'}
              </span>
            </div>
          </div>

          {/* Section 2: Consignment Weight Calculation Desk */}
          <div className="px-5 py-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-600 print:text-zinc-400 mb-2 flex items-center gap-1.5">
              <Scale className="h-3.5 w-3.5 text-indigo-600" />
              <span>CONSIGNMENT</span>
            </h3>

            {/* Inward Receipt */}
            <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200/80 space-y-2">
              <div className="flex justify-between items-center text-xs">
                <span className="text-zinc-500 font-medium flex items-center gap-1">
                  <ArrowDown className="h-3.5 w-3.5 text-blue-600" />
                  <span>Inward Weight:</span>
                </span>
                <span className="font-mono font-bold text-zinc-900 text-sm">
                  {inWeight.toFixed(3)} MT
                </span>
              </div>
            </div>

            {/* Inward Transport */}
            <div className="flex justify-between items-center py-0.5">
              <span className="text-zinc-600 print:text-zinc-400 w-28 shrink-0 font-medium">Lorry no.:</span>
              <span className="font-mono font-medium px-2 py-0.5 rounded bg-zinc-100 text-zinc-800 border border-zinc-200/70">
                {transaction.vehicles_in?.lorry_number || transaction.vehicle_in_id || '—'}
              </span>
            </div>
          </div>

        </div>

        {/* Panel Footer Actions */}
        <div className="p-4 border-t border-zinc-200 bg-zinc-50/50 flex items-center justify-between gap-2 shrink-0 print:hidden">
          <button
            type="button"
            onClick={handlePrint}
            className={button()}
          >
            <Printer className="w-4 h-4" />
            <span>Print Chit</span>
          </button>

          <div className="flex items-center gap-2">
            {canDelete && onDelete && (
              <button
                type="button"
                onClick={() => onDelete(transaction)}
                className={iconButton('hover:bg-red-50 hover:text-red-700')}
                title="Delete Transaction"
                aria-label="Delete Transaction"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            {canEnterWeights(user?.role) && <Link
              to={`/inventory/edit/${transaction.id}`}
              state={{ from: pathname + search }}
              className={button('main')}
            >
              <Pencil className="w-4 h-4" />
              <span>Edit Entry</span>
            </Link>}
          </div>
        </div>
      </div>
    </div>
  )
}

export default TransactionDetailModal
