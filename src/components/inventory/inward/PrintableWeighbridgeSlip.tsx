import { X, Printer } from 'lucide-react'
import type { SavedWeighbridgeRecord } from './types'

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-zinc-200 max-w-xl w-full max-h-[90vh] overflow-y-auto flex flex-col">
        {/* Modal Top Bar (Hidden in Print) */}
        <div className="flex items-center justify-between p-4 border-b border-zinc-200 bg-zinc-50 print:hidden">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-zinc-600" />
            <span className="text-sm font-bold text-zinc-800">
              Printable Weighbridge Slip Preview
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-xs cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Slip</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200 transition cursor-pointer"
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
            className="px-4 py-2 rounded-xl border border-zinc-300 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 transition cursor-pointer"
          >
            Close Preview
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-xs cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print Official Slip (A5/80mm)</span>
          </button>
        </div>
      </div>
    </div>
  )
}

/** The slip itself, shared by the preview modal and the inline "Print slip" button. */
export function WeighbridgeSlipDocument({ record }: { record: SavedWeighbridgeRecord }) {
  return (
  <div
    id="printable-weighbridge-slip"
    className="p-6 sm:p-8 bg-white text-zinc-900 font-sans space-y-5 print:p-0"
  >
    {/* Header */}
    <div className="text-center border-b-2 border-zinc-900 pb-3 space-y-1">
      <h1 className="text-lg sm:text-xl font-black uppercase tracking-wider text-zinc-950">
        BRS INFRASTRUCTURE & RECYCLING PVT. LTD.
      </h1>
      <p className="text-xs text-zinc-600">
        Plot No. E-42, MIDC Industrial Area, Phase II, Jalna - 431203, Maharashtra
      </p>
      <p className="text-[11px] text-zinc-500 font-mono">
        GSTIN: 27AABCB1234F1Z8 • Weighbridge Scale ID: WB-01-60MT
      </p>
      <div className="pt-2">
        <span className="inline-block px-4 py-0.5 rounded bg-zinc-900 text-white text-xs font-bold uppercase tracking-widest">
          WEIGHMENT SLIP
        </span>
      </div>
    </div>

    {/* Slip Meta Grid */}
    <div className="grid grid-cols-2 gap-3 text-xs border-b border-zinc-300 pb-3">
      <div>
        <span className="text-zinc-500 block text-[10px] uppercase font-bold">
          Slip Number
        </span>
        <span className="font-mono font-black text-sm text-zinc-900">
          {record.slipNumber}
        </span>
      </div>
      <div className="text-right">
        <span className="text-zinc-500 block text-[10px] uppercase font-bold">
          Date & Time Inward
        </span>
        <span className="font-mono font-bold text-xs text-zinc-800">
          {record.transactionDate} {record.inwardTime}
        </span>
      </div>
    </div>

    {/* Consignment Details Table */}
    <div className="border border-zinc-300 rounded-lg overflow-hidden text-xs">
      <div className="grid grid-cols-2 border-b border-zinc-200 divide-x divide-zinc-200">
        <div className="p-2.5 space-y-0.5">
          <span className="text-[10px] uppercase font-bold text-zinc-500 block">
            Lorry no.
          </span>
          <span className="font-mono font-bold text-sm text-zinc-900">
            {record.lorryNumber}
          </span>
        </div>
        <div className="p-2.5 space-y-0.5">
          <span className="text-[10px] uppercase font-bold text-zinc-500 block">
            Transporter
          </span>
          <span className="font-semibold text-zinc-800">
            {record.transporterName || 'Self / Own Fleet'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 border-b border-zinc-200 divide-x divide-zinc-200">
        <div className="p-2.5 space-y-0.5">
          <span className="text-[10px] uppercase font-bold text-zinc-500 block">
            Supplier
          </span>
          <span className="font-bold text-zinc-900">
            {record.partyName}
          </span>
        </div>
        <div className="p-2.5 space-y-0.5">
          <span className="text-[10px] uppercase font-bold text-zinc-500 block">
            Challan no.
          </span>
          <span className="font-mono font-semibold text-zinc-800">
            {record.supplierChallanNo || '—'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 divide-x divide-zinc-200">
        <div className="p-2.5 space-y-0.5">
          <span className="text-[10px] uppercase font-bold text-zinc-500 block">
            Grade
          </span>
          <span className="font-bold text-blue-700">
            {record.qualityName}
          </span>
        </div>
        <div className="p-2.5 space-y-0.5">
          <span className="text-[10px] uppercase font-bold text-zinc-500 block">
            Godown bay
          </span>
          <span className="font-semibold text-zinc-800">
            {record.targetYardLot}
          </span>
        </div>
      </div>
    </div>

    {/* Weight Breakdown Box */}
    <div className="border-2 border-zinc-900 rounded-lg p-3 space-y-2 bg-zinc-50/50">
      <div className="flex items-center justify-between text-xs font-mono">
        <span className="text-zinc-600 font-bold uppercase">Gross weight:</span>
        <span className="font-bold text-zinc-900">
          {record.grossWeightMt.toFixed(3)} MT ({Math.round(record.grossWeightMt * 1000).toLocaleString('en-IN')} kg)
        </span>
      </div>

      <div className="flex items-center justify-between text-xs font-mono">
        <span className="text-zinc-600 font-bold uppercase">Tare weight:</span>
        <span className="font-bold text-zinc-900">
          {record.tareWeightMt.toFixed(3)} MT ({Math.round(record.tareWeightMt * 1000).toLocaleString('en-IN')} kg)
        </span>
      </div>

      {record.deductionMt > 0 && (
        <div className="flex items-center justify-between text-xs font-mono text-zinc-700">
          <span className="font-bold uppercase">Deduction:</span>
          <span className="font-bold">
            -{record.deductionMt.toFixed(3)} MT (-{Math.round(record.deductionMt * 1000).toLocaleString('en-IN')} kg)
          </span>
        </div>
      )}

      <div className="border-t-2 border-dashed border-zinc-400 pt-2 flex items-baseline justify-between">
        <span className="text-sm font-sans font-black uppercase text-zinc-950">
          NET WEIGHT:
        </span>
        <div className="text-right">
          <span className="text-xl font-mono font-black text-emerald-700">
            {record.netWeightMt.toFixed(3)} MT
          </span>
          <span className="text-xs font-mono font-bold text-zinc-600 block">
            ({record.netWeightKg.toLocaleString('en-IN')} Kilograms)
          </span>
        </div>
      </div>
    </div>

    {/* Signatures */}
    <div className="pt-8 grid grid-cols-3 gap-4 text-center text-xs text-zinc-700">
      <div className="border-t border-zinc-400 pt-1">
        <span className="font-semibold block">Driver Signature</span>
        <span className="text-[10px] text-zinc-400">Truck Operator</span>
      </div>
      <div className="border-t border-zinc-400 pt-1">
        <span className="font-semibold block">Weighbridge Clerk</span>
        <span className="text-[10px] text-zinc-400">Scale Operator</span>
      </div>
      <div className="border-t border-zinc-400 pt-1">
        <span className="font-semibold block">Yard Incharge</span>
        <span className="text-[10px] text-zinc-400">Security Clearance</span>
      </div>
    </div>

    {/* Footer Note */}
    <div className="text-[10px] text-zinc-400 text-center border-t border-zinc-200 pt-2">
      This is an electronically generated weighment certificate recorded into BRS Enterprise Stock Ledger.
    </div>
  </div>
  )
}
