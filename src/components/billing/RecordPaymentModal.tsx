import { useEffect, useId, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Dialog } from '@components/ui/Dialog'
import { button, input } from '@components/ui/styles'
import { formatCurrency } from '@lib/billCalculations'
import { PAYMENT_MODES, fetchBillPayments, recordPayment, type BillPayments } from '@/services/paymentService'

export interface RecordPaymentModalProps {
  open: boolean
  onClose: () => void
  bill: { id: string; label: string; supplier: string } | null
  onSaved: () => void
}

const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const field = input()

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
    <Dialog
      open
      title="Record payment"
      description={`${bill.label} · ${bill.supplier}`}
      dirty={(amount !== null && amount !== '') || utr !== ''}
      busy={saving}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={saving} className={button()}>Cancel</button>
          <button type="submit" form={`${formId}-form`} disabled={!canPay || saving} className={button('main')}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Record payment
          </button>
        </>
      }
    >
      <form id={`${formId}-form`} onSubmit={submit} noValidate className="space-y-4">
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
            <label htmlFor={`${formId}-amount`} className="mb-1 block text-sm font-medium text-slate-800">Amount {receive ? 'received' : 'paid'} (₹)</label>
            <input id={`${formId}-amount`} type="number" step="0.01" min="0" inputMode="decimal" value={shown} disabled={!canPay}
              onChange={(e) => setAmount(e.target.value)} className={input(false, 'text-right tabular-nums')} />
          </div>
          <div>
            <label htmlFor={`${formId}-date`} className="mb-1 block text-sm font-medium text-slate-800">Date</label>
            <input id={`${formId}-date`} type="date" max={todayIST()} value={paidOn} disabled={!canPay} onChange={(e) => setPaidOn(e.target.value)} className={field} />
          </div>
          <div>
            <label htmlFor={`${formId}-mode`} className="mb-1 block text-sm font-medium text-slate-800">Mode</label>
            <select id={`${formId}-mode`} value={mode} disabled={!canPay} onChange={(e) => setMode(e.target.value)} className={input(false, 'cursor-pointer')}>
              {PAYMENT_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${formId}-utr`} className="mb-1 block text-sm font-medium text-slate-800">UTR or cheque no. (optional)</label>
            <input id={`${formId}-utr`} type="text" maxLength={64} value={utr} disabled={!canPay} onChange={(e) => setUtr(e.target.value)} className={input(false, 'font-id')} />
          </div>
        </div>

        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </form>
    </Dialog>
  )
}
