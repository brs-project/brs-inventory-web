import { X, Printer } from 'lucide-react'
import type { SavedWeighbridgeRecord } from './types'
import { formatISTDate } from '@lib/dateUtils'
import { SlipSheet, type SlipRow } from '@components/print/SlipSheet'

export interface PrintableWeighbridgeSlipProps {
  open: boolean
  onClose: () => void
  record: SavedWeighbridgeRecord
}

export function PrintableWeighbridgeSlip({
  open,
  onClose,
  record,
}: PrintableWeighbridgeSlipProps) {
  if (!open) return null

  const handlePrint = () => {
    window.print()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/40">
      <div className="bg-white rounded-md shadow-lg border border-zinc-200 max-w-[560px] w-full max-h-[90vh] overflow-y-auto flex flex-col">
        {/* Modal Top Bar (Hidden in Print) */}
        <div className="flex items-center justify-between p-4 border-b border-zinc-200 bg-zinc-50 print:hidden">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-zinc-600" />
            <span className="text-sm font-bold text-zinc-800">
              Inward slip preview
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition shadow-xs cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Slip</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <WeighbridgeSlipDocument record={record} />

        {/* Modal Bottom Action (Hidden in Print) */}
        <div className="p-4 border-t border-zinc-200 bg-zinc-50 flex items-center justify-between print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-md border border-zinc-300 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 transition cursor-pointer"
          >
            Close
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition shadow-xs cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print slip</span>
          </button>
        </div>
      </div>
    </div>
  )
}

/** The slip itself, shared by the preview modal and the inline "Print slip" button. */
export function WeighbridgeSlipDocument({ record }: { record: SavedWeighbridgeRecord }) {
  const kg = (mt: number) => `${Math.round(mt * 1000).toLocaleString('en-IN')} kg`
  const rows: SlipRow[] = [
    { label: 'Lorry no.', value: record.lorryNumber, mono: true },
    { label: 'Supplier', value: record.partyName },
    { label: 'Grade', value: record.qualityName },
    { label: 'Transporter', value: record.transporterName || 'Own vehicle' },
    { label: 'Challan no.', value: record.supplierChallanNo, mono: true },
    { label: 'Godown bay', value: record.targetYardLot },
    { label: 'Gross weight', value: `${record.grossWeightMt.toFixed(3)} MT (${kg(record.grossWeightMt)})` },
    { label: 'Tare weight', value: `${record.tareWeightMt.toFixed(3)} MT (${kg(record.tareWeightMt)})` },
  ]
  if (record.deductionMt > 0) {
    rows.push({ label: 'Deduction', value: `−${record.deductionMt.toFixed(3)} MT (${kg(record.deductionMt)})` })
  }
  return (
    <SlipSheet
      id="printable-weighbridge-slip"
      title="Inward slip"
      number={record.slipNumber}
      stamp={`${formatISTDate(record.transactionDate)} ${record.inwardTime}`}
      rows={rows}
      total={{
        label: 'Net weight',
        value: `${record.netWeightMt.toFixed(3)} MT`,
        note: `${record.netWeightKg.toLocaleString('en-IN')} kg`,
      }}
      signatures={['Driver', 'Weighbridge', 'Godown']}
    />
  )
}
