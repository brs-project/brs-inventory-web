import { Link } from 'react-router-dom'
import { X, Scale, ExternalLink } from 'lucide-react'
import { InwardWeighbridgeWorkflow } from '@components/inventory/inward/InwardWeighbridgeWorkflow'

export interface InwardEntryModalProps {
  open: boolean
  onClose: () => void
}

export function InwardEntryModal({ open, onClose }: InwardEntryModalProps) {
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-zinc-100 rounded-2xl shadow-2xl border border-zinc-300 max-w-6xl w-full max-h-[95vh] overflow-y-auto flex flex-col">
        {/* Header Strip */}
        <div className="flex items-center justify-between p-4 border-b border-zinc-200 bg-white sticky top-0 z-20">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-50 text-blue-600 border border-blue-100">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-zinc-900">
                Inward Weighbridge & Stock Receiving Entry
              </h2>
              <p className="text-[11px] text-zinc-500">
                Record gate consignment arrival, scrap grading, and digital scale weights
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/inventory/add"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-700 text-xs font-semibold transition"
            >
              <span>Full Screen</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Workflow Component Inside Modal */}
        <div className="p-4 sm:p-6">
          <InwardWeighbridgeWorkflow />
        </div>
      </div>
    </div>
  )
}

