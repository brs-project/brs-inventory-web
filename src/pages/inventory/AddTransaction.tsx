import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { InwardWeighbridgeWorkflow } from '@components/inventory/inward/InwardWeighbridgeWorkflow'

/** The page title lives in the top bar, so the body starts straight with the form. */
export function AddTransaction() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-12">
      <div className="flex items-center justify-between text-sm print:hidden">
        <Link to="/inventory/list" className="text-indigo-700 hover:underline">
          View all inward entries
        </Link>
        <span className="text-slate-500">Today, {format(new Date(), 'EEE dd MMM yyyy')}</span>
      </div>
      <InwardWeighbridgeWorkflow />
    </div>
  )
}

export default AddTransaction
