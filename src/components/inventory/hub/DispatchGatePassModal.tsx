import { X, Printer } from 'lucide-react'

export interface DispatchGatePassItem {
  id: string
  dispatch_date: string
  quality_name: string
  lorry_no: string
  bill_wt_mt: number
  party_name: string
  bill_no: string
  transporter_name?: string
}

export interface DispatchGatePassModalProps {
  open: boolean
  onClose: () => void
  item: DispatchGatePassItem
}

export function DispatchGatePassModal({
  open,
  onClose,
  item,
}: DispatchGatePassModalProps) {
  if (!open) return null

  const handlePrint = () => {
    window.print()
  }

  const billWeightKg = Math.round(item.bill_wt_mt * 1000)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl shadow-2xl border border-zinc-200 max-w-xl w-full max-h-[90vh] overflow-y-auto flex flex-col">
        {/* Top Header (Hidden in Print) */}
        <div className="flex items-center justify-between p-4 border-b border-zinc-200 bg-zinc-50 print:hidden">
          <div className="flex items-center gap-2">
            <Printer className="w-4 h-4 text-zinc-600" />
            <span className="text-sm font-bold text-zinc-800">
              Printable Outward Gate Pass Preview
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-xs cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Gate Pass</span>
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

        {/* Printable Gate Pass Document */}
        <div
          id="printable-dispatch-gatepass"
          className="p-6 sm:p-8 bg-white text-zinc-900 font-sans space-y-5 print:p-0"
        >
          {/* Letterhead */}
          <div className="text-center border-b-2 border-zinc-900 pb-3 space-y-1">
            <h1 className="text-lg sm:text-xl font-black uppercase tracking-wider text-zinc-950">
              BRS INFRASTRUCTURE & RECYCLING PVT. LTD.
            </h1>
            <p className="text-xs text-zinc-600">
              Plot No. E-42, MIDC Industrial Area, Phase II, Jalna - 431203, Maharashtra
            </p>
            <p className="text-[11px] text-zinc-500 font-mono">
              GSTIN: 27AABCB1234F1Z8 • Exit Gate Security Office
            </p>
            <div className="pt-2">
              <span className="inline-block px-4 py-0.5 rounded bg-zinc-900 text-white text-xs font-bold uppercase tracking-widest">
                OUTWARD DISPATCH GATE PASS
              </span>
            </div>
          </div>

          {/* Gate Pass Meta */}
          <div className="grid grid-cols-2 gap-3 text-xs border-b border-zinc-300 pb-3">
            <div>
              <span className="text-zinc-500 block text-[10px] uppercase font-bold">
                Pass / Outward Bill No.
              </span>
              <span className="font-mono font-black text-sm text-zinc-900">
                {item.bill_no}
              </span>
            </div>
            <div className="text-right">
              <span className="text-zinc-500 block text-[10px] uppercase font-bold">
                Clearance Date
              </span>
              <span className="font-mono font-bold text-xs text-zinc-800">
                {item.dispatch_date}
              </span>
            </div>
          </div>

          {/* Details Table */}
          <div className="border border-zinc-300 rounded-lg overflow-hidden text-xs">
            <div className="grid grid-cols-2 border-b border-zinc-200 divide-x divide-zinc-200">
              <div className="p-2.5 space-y-0.5">
                <span className="text-[10px] uppercase font-bold text-zinc-500 block">
                  Lorry no.
                </span>
                <span className="font-mono font-bold text-sm text-zinc-900">
                  {item.lorry_no}
                </span>
              </div>
              <div className="p-2.5 space-y-0.5">
                <span className="text-[10px] uppercase font-bold text-zinc-500 block">
                  Transporter / Haulier
                </span>
                <span className="font-semibold text-zinc-800">
                  {item.transporter_name || 'Self / Own Fleet'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 border-b border-zinc-200 divide-x divide-zinc-200">
              <div className="p-2.5 space-y-0.5">
                <span className="text-[10px] uppercase font-bold text-zinc-500 block">
                  Buying Mill / Customer
                </span>
                <span className="font-bold text-zinc-900">
                  {item.party_name}
                </span>
              </div>
              <div className="p-2.5 space-y-0.5">
                <span className="text-[10px] uppercase font-bold text-zinc-500 block">
                  Commodity Scrap Grade
                </span>
                <span className="font-bold text-blue-700">
                  {item.quality_name}
                </span>
              </div>
            </div>
          </div>

          {/* Dispatched Weight Box */}
          <div className="border-2 border-zinc-900 rounded-lg p-3 space-y-2 bg-zinc-50/50">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-sans font-black uppercase text-zinc-950">
                TOTAL DISPATCHED BILL WEIGHT:
              </span>
              <div className="text-right">
                <span className="text-xl font-mono font-black text-emerald-700">
                  {item.bill_wt_mt.toFixed(3)} MT
                </span>
                <span className="text-xs font-mono font-bold text-zinc-600 block">
                  ({billWeightKg.toLocaleString('en-IN')} Kilograms)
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
              <span className="text-[10px] text-zinc-400">Tare & Gross Checked</span>
            </div>
            <div className="border-t border-zinc-400 pt-1">
              <span className="font-semibold block">Gate Security Officer</span>
              <span className="text-[10px] text-zinc-400">Exit Clearance Verified</span>
            </div>
          </div>

          {/* Footer Note */}
          <div className="text-[10px] text-zinc-400 text-center border-t border-zinc-200 pt-2">
            Material dispatched is authorized for inter-state / intra-state transit. Retain copy with driver.
          </div>
        </div>

        {/* Modal Bottom Action (Hidden in Print) */}
        <div className="p-4 border-t border-zinc-200 bg-zinc-50 flex items-center justify-between print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-zinc-300 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 transition cursor-pointer"
          >
            Close
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-xs cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print Official Gate Pass</span>
          </button>
        </div>
      </div>
    </div>
  )
}

