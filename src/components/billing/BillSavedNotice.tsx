import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { savedTitle, type BillSavedError } from '../../lib/billSavedError'

export interface BillSavedNoticeProps {
  error: BillSavedError
  onAddAnother: () => void
}

const button =
  'inline-flex h-[38px] items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50'

/** Shown in place of the form when the bill exists but a later step failed, so the same bill cannot be sent twice. */
export function BillSavedNotice({ error, onAddAnother }: BillSavedNoticeProps) {
  return (
    <div role="alert" className="mx-auto max-w-3xl rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-slate-800">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
        <div className="min-w-0 space-y-2">
          <h3 className="text-base font-semibold text-slate-900">{savedTitle(error.status)}</h3>
          <p>
            Reference: <strong className="font-mono">{error.reference}</strong>
          </p>
          <p>Reason: {error.reason}</p>
          <p>
            {error.status === 'pending'
              ? 'Do not add this bill again. Settle it later from All bills.'
              : 'Do not add this bill again. Open it to check its status.'}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link to={`/billing/edit/${error.billId}`} className={button}>
          Open this bill
        </Link>
        <Link to="/billing/list" className={button}>
          All bills
        </Link>
        <button type="button" onClick={onAddAnother} className={button}>
          Add a different bill
        </button>
      </div>
    </div>
  )
}
