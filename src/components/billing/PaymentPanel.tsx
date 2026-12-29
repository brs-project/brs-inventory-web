import { useCallback, useEffect, useId, useState } from 'react'
import { formatISTDate } from '@lib/dateUtils'
import { formatCurrency } from '@lib/billCalculations'
import { PAYMENT_MODES, fetchBillPayments, reversePayment, type BillPayment, type BillPayments } from '@/services/paymentService'

export interface PaymentPanelProps {
  billId: string
  /** Admin only. The database refuses everyone else as well. */
  canReverse: boolean
  onChanged: () => void
}

const modeLabel = (m: string | null) => PAYMENT_MODES.find((x) => x.value === m)?.label ?? m

/** What a bill owes, what was paid, and every payment on it. */
export function PaymentPanel({ billId, canReverse, onChanged }: PaymentPanelProps) {
  const [info, setInfo] = useState<BillPayments | null>(null)
  const [failed, setFailed] = useState(false)
  const [reversing, setReversing] = useState<BillPayment | null>(null)

  const load = useCallback(() => fetchBillPayments(billId).then((i) => { setInfo(i); setFailed(false) }, () => setFailed(true)), [billId])
  useEffect(() => { void load() }, [load])

  if (failed) return <p role="alert" className="mt-2 text-sm text-red-700">The payments could not be loaded. Close this and open it again.</p>
  if (!info) return <p role="status" className="mt-2 text-sm text-zinc-600">Loading payments…</p>

  const done = info.direction === 'RECEIVE' ? 'Received' : 'Paid'
  return (
    <div className="mt-2 text-sm">
      {info.owed !== null && info.owed > 0 && (
        <dl className="flex justify-between gap-3 border-y border-zinc-200 py-2 tabular-nums">
          <div><dt className="text-zinc-600">Rate difference</dt><dd className="font-semibold text-zinc-900">{formatCurrency(info.owed)}</dd></div>
          <div><dt className="text-zinc-600">{done}</dt><dd className="font-semibold text-zinc-900">{formatCurrency(info.paid)}</dd></div>
          <div><dt className="text-zinc-600">Left</dt><dd className="font-semibold text-zinc-900">{formatCurrency(info.left ?? 0)}</dd></div>
        </dl>
      )}
      {info.earlier > 0 && (
        <p className="py-2 text-zinc-700">
          {info.status === 'paid' && info.entries.length === 0 ? 'Settled before payment records.' : `Earlier, no details: ${formatCurrency(info.earlier)}`}
        </p>
      )}
      {info.entries.length > 0 && (
        <ul className="divide-y divide-zinc-100 border-b border-zinc-200">
          {info.entries.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className={p.reversed ? 'text-zinc-500 line-through' : 'text-zinc-900'}>
                  {formatISTDate(p.paid_on)}{p.payment_mode && ` · ${modeLabel(p.payment_mode)}`}{p.utr && <> · <span className="font-id">{p.utr}</span></>}
                </p>
                <p className="text-xs text-zinc-500">
                  {p.kind === 'REVERSAL' ? `Reversal: ${p.reason}` : p.reversed ? 'Reversed' : 'Recorded'}{p.recorded_by_name && ` · ${p.recorded_by_name}`}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="tabular-nums text-zinc-900">{p.kind === 'REVERSAL' && '−'}{formatCurrency(p.amount)}</p>
                {canReverse && p.kind === 'PAYMENT' && !p.reversed && reversing?.id !== p.id && (
                  <button type="button" onClick={() => setReversing(p)} aria-label={`Reverse ${formatCurrency(p.amount)}`} className="cursor-pointer text-xs font-medium text-red-600 hover:underline">Reverse</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {reversing && (
        <ReverseForm key={reversing.id} payment={reversing} onCancel={() => setReversing(null)}
          onDone={() => { setReversing(null); void load(); onChanged() }} />
      )}
    </div>
  )
}

function ReverseForm({ payment, onCancel, onDone }: { payment: BillPayment; onCancel: () => void; onDone: () => void }) {
  const id = useId()
  const [requestId] = useState(() => crypto.randomUUID())
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const confirm = async () => {
    if (!reason.trim()) return setError('Enter a reason.')
    setSaving(true)
    try {
      await reversePayment(payment.id, reason, requestId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The payment could not be reversed.')
      setSaving(false)
      return
    }
    onDone()
  }

  return (
    <div className="mt-3 rounded-lg border border-zinc-200 p-3">
      <p className="font-medium text-zinc-900">Reverse {formatCurrency(payment.amount)}?</p>
      <p className="text-zinc-600">The payment stays in the list, marked as reversed.</p>
      <label htmlFor={id} className="mt-2 block font-medium text-zinc-700">Reason</label>
      <input id={id} type="text" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)}
        className="mt-1 h-9 w-full rounded-md border border-zinc-300 px-3 focus:outline-none focus:border-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-600/30" />
      {error && <p role="alert" className="mt-1 text-red-700">{error}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={saving} className="h-8 cursor-pointer rounded-lg border border-zinc-200 px-3 font-medium text-zinc-800 hover:bg-zinc-50">Cancel</button>
        <button type="button" onClick={confirm} disabled={saving} className="h-8 cursor-pointer rounded-lg bg-red-600 px-3 font-medium text-white hover:bg-red-700 disabled:opacity-50">Confirm reversal</button>
      </div>
    </div>
  )
}
