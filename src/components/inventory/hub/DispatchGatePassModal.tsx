import { NOT_AVAILABLE } from '@lib/payables'
import { X, Printer } from 'lucide-react'
import { formatISTDate } from '@lib/dateUtils'
import { SlipSheet } from '@components/print/SlipSheet'

export interface DispatchGatePassItem {
  id: string
  dispatch_date: string
  quality_name: string
  lorry_no: string
  bill_wt_mt: number
  party_name: string
  bill_no: string
  transporter_name?: string
  cancelled?: boolean
}

export interface DispatchGatePassModalProps {
  open: boolean
  onClose: () => void
  item: DispatchGatePassItem
}

/** Dispatch slip preview. Same A5 black-and-white sheet as the inward slip, no rates. */
export function DispatchGatePassModal({ open, onClose, item }: DispatchGatePassModalProps) {
  if (!open) return null

  const kg = Math.round(item.bill_wt_mt * 1000)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-6">
      <div
        role="dialog"
        aria-label="Dispatch slip preview"
        className="flex max-h-[90vh] w-full max-w-[560px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 p-4 print:hidden">
          <div className="flex items-center gap-2">
            <Printer className="h-4 w-4 text-slate-600" />
            <span className="text-sm font-semibold text-slate-800">Dispatch slip preview</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-700"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print slip</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <SlipSheet
            id="printable-dispatch-slip"
            title="Dispatch slip"
            mark={item.cancelled ? 'CANCELLED' : undefined}
            number={item.bill_no}
            stamp={formatISTDate(item.dispatch_date)}
            rows={[
              { label: 'Lorry no.', value: item.lorry_no, mono: true },
              { label: 'Buyer', value: item.party_name },
              { label: 'Grade', value: item.quality_name },
              { label: 'Transporter', value: item.transporter_name || NOT_AVAILABLE },
            ]}
            total={{
              label: 'Weight on bill',
              value: `${item.bill_wt_mt.toFixed(3)} MT`,
              note: `${kg.toLocaleString('en-IN')} kg`,
            }}
            signatures={['Driver', 'Gate', 'Godown']}
          />
        </div>

        <div className="flex items-center border-t border-slate-200 bg-slate-50 p-4 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

export default DispatchGatePassModal
