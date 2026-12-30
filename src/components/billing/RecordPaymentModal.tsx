import { useEffect, useId, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { formatCurrency } from '@lib/billCalculations'
import { PAYMENT_MODES, fetchBillPayments, recordPayment, type BillPayments } from '@/services/paymentService'

export interface RecordPaymentModalProps {
  open: boolean
  onClose: () => void
  bill: { id: string; label: string; supplier: string } | null
  onSaved: () => void
}

const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const field = 'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:border-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-600/30'

/** Records one payment on a bill. Every screen that takes a payment uses this window. */
export function RecordPaymentModal({ open, bill, ...rest }: RecordPaymentModalProps) {
  // A new form, with its own ID, each time it opens.
  return open && bill ? <PaymentForm key={bill.id} bill={bill} {...rest} /> : null
}

function PaymentForm({ bill, onClose, onSaved }: { bill: NonNullable<RecordPaymentModalProps['bill']>; onClose: () => void; onSaved: () => void }) {
  const formId = useId()
  const [requestId] = useState(() => crypto.randomUUID())
  const [info, setInfo] = useState<BillPayments | null>(null)
  const [amount, setAmount] = useState<string | null>(null)
  const [paidOn, setPaidOn] = useState(todayIST)
  const [mode, setMode] = useState<string>('RTGS')
  const [utr, setUtr] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let live = true
    fetchBillPayments(bill.id).then(
      (i) => { if (live) setInfo(i) },
      () => { if (live) setError('The amount owed could not be loaded. Close this and try again.') },
    )
    return () => { live = false }
  }, [bill.id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saving) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, saving])

  const left = info?.left ?? 0
  const receive = info?.direction === 'RECEIVE'
  const shown = amount ?? (left > 0 ? left.toFixed(2) : '')
  const canPay = info !== null && !info.blocked && left > 0

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canPay || saving) return
    const value = Number(shown)
    if (!(value > 0)) return setError('Enter an amount above 0.')
    if (value > left) return setError(`Only ${formatCurrency(left)} is left on this bill.`)
    if (!paidOn || paidOn > todayIST()) return setError('Choose today or an earlier date.')
    setError(null)
    setSaving(true)
    try {
      await recordPayment(bill.id, { amount: value, paidOn, mode, utr, requestId })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The payment could not be saved.')
      // Someone else may have paid meanwhile: show what is left now.
      await fetchBillPayments(bill.id).then(setInfo, () => {})
      setSaving(false)
      return
    }
    onSaved()
    onClose()
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby={`${formId}-title`} className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div className="min-w-0">
            <h2 id={`${formId}-title`} className="text-lg font-semibold text-slate-900">Record payment</h2>
            <p className="truncate text-sm text-slate-600">{bill.label} · {bill.supplier}</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="cursor-pointer rounded-md p-1 text-slate-600 hover:bg-slate-100">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={submit} noValidate className="space-y-4 p-5">
          {info && !info.blocked && (
            <dl className="flex justify-between gap-3 border-b border-slate-200 pb-3 text-sm tabular-nums">
              <div><dt className="text-slate-600">Rate difference</dt><dd className="font-semibold text-slate-900">{formatCurrency(info.owed ?? 0)}</dd></div>
              <div><dt className="text-slate-600">{receive ? 'Received' : 'Paid'}</dt><dd className="font-semibold text-slate-900">{formatCurrency(info.paid)}</dd></div>
              <div><dt className="text-slate-600">Left</dt><dd className="font-semibold text-slate-900">{formatCurrency(left)}</dd></div>
            </dl>
          )}
          {!info && !error && <p role="status" className="text-sm text-slate-600">Loading…</p>}
          {info?.blocked && <p className="text-sm text-slate-700">{info.blocked}</p>}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${formId}-amount`} className="mb-1 block text-sm font-medium text-slate-700">Amount {receive ? 'received' : 'paid'} (₹)</label>
              <input id={`${formId}-amount`} type="number" step="0.01" min="0" inputMode="decimal" value={shown} disabled={!canPay}
                onChange={(e) => setAmount(e.target.value)} className={`${field} text-right tabular-nums`} />
            </div>
            <div>
              <label htmlFor={`${formId}-date`} className="mb-1 block text-sm font-medium text-slate-700">Date</label>
              <input id={`${formId}-date`} type="date" max={todayIST()} value={paidOn} disabled={!canPay} onChange={(e) => setPaidOn(e.target.value)} className={field} />
            </div>
            <div>
              <label htmlFor={`${formId}-mode`} className="mb-1 block text-sm font-medium text-slate-700">Mode</label>
              <select id={`${formId}-mode`} value={mode} disabled={!canPay} onChange={(e) => setMode(e.target.value)} className={`${field} cursor-pointer`}>
                {PAYMENT_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={`${formId}-utr`} className="mb-1 block text-sm font-medium text-slate-700">UTR or cheque no. (optional)</label>
              <input id={`${formId}-utr`} type="text" maxLength={64} value={utr} disabled={!canPay} onChange={(e) => setUtr(e.target.value)} className={`${field} font-id`} />
            </div>
          </div>

          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" onClick={onClose} disabled={saving} className="h-[38px] cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={!canPay || saving} className="inline-flex h-[38px] cursor-pointer items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Record payment
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
