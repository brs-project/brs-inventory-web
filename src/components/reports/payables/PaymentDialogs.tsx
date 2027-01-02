import { useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { SearchableSelect } from '@components/inventory/SearchableSelect'
import { formatISTDate, getISTTodayDateString } from '@lib/dateUtils'
import { cn } from '@lib/utils'
import { isAtInvoiceRate, round2, rupees } from '@lib/payables'
import { PAYMENT_MODES } from '@/services/paymentService'
import { fetchPayees, fetchSupplierLedger, fetchTripLedger, recordPayeePayment, reversePayeePayment, type PayeeKind } from '@/services/payablesService'
import { btn, Dialog, field, Labelled, primaryBtn } from './parts'

interface OpenItem { id: string; label: string; open: number }

/** What is still unpaid today, whatever date the report shows. */
async function fetchOpenItems(kind: PayeeKind, id: string): Promise<OpenItem[]> {
  if (kind === 'supplier') {
    const l = await fetchSupplierLedger(id, null, null)
    return l.entries.filter((e) => e.kind === 'BILL' && (e.open_balance ?? 0) > 0)
      .map((e) => ({ id: e.id, label: [formatISTDate(e.date), e.lorry_no ?? 'No lorry', e.grade, isAtInvoiceRate(e) && 'at invoice rate'].filter(Boolean).join(' · '), open: e.open_balance ?? 0 }))
  }
  const l = await fetchTripLedger(id, null, null)
  return l.trips.filter((t) => t.freight_id !== null && (t.open_balance ?? 0) > 0)
    .map((t) => ({ id: t.freight_id ?? '', label: [formatISTDate(t.date), t.lorry_no ?? 'No lorry', t.direction].join(' · '), open: t.open_balance ?? 0 }))
}

export function PayeePaymentDialog({ kind, payee, onClose, onSaved }: { kind: PayeeKind; payee: { id: string; name: string } | null; onClose: () => void; onSaved: () => void }) {
  const [requestId] = useState(() => crypto.randomUUID())
  const [chosenPayee, setChosenPayee] = useState(payee?.id ?? '')
  const [chosen, setChosen] = useState<string[]>([])
  const [amount, setAmount] = useState<string | null>(null)
  const [paidOn, setPaidOn] = useState(getISTTodayDateString)
  const [mode, setMode] = useState('RTGS')
  const [utr, setUtr] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const word = kind === 'supplier' ? 'bill' : 'trip'
  const payees = useQuery({ queryKey: ['payables', 'payees', kind], queryFn: () => fetchPayees(kind), enabled: payee === null })
  const items = useQuery({ queryKey: ['payables', 'open-items', kind, chosenPayee], queryFn: () => fetchOpenItems(kind, chosenPayee), enabled: chosenPayee !== '', staleTime: 0 })
  const options = useMemo(() => (payees.data ?? []).map((p) => ({ value: p.id, label: p.name, sublabel: p.sub })), [payees.data])

  const list = items.data ?? []
  const totalOpen = round2(list.reduce((a, i) => a + i.open, 0))
  const chosenOpen = round2(list.filter((i) => chosen.includes(i.id)).reduce((a, i) => a + i.open, 0))
  const shown = amount ?? (chosenOpen > 0 ? String(chosenOpen) : '')
  const value = round2(Number(shown))
  const beyond = round2(value - totalOpen)
  const ready = chosenPayee !== '' && items.isSuccess

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (saving || !ready) return
    if (!(value > 0)) return setError('Enter an amount above 0.')
    if (!paidOn || paidOn > getISTTodayDateString()) return setError('Choose today or an earlier date.')
    setError(null)
    setSaving(true)
    try {
      await recordPayeePayment(kind, chosenPayee, { amount: value, paidOn, mode, utr, note, itemIds: chosen, requestId })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The payment could not be saved.')
      setSaving(false)
      void items.refetch() // someone else may have paid meanwhile
      return
    }
    toast.success('Payment recorded')
    onSaved()
    onClose()
  }

  return (
    <Dialog title="Record payment" subtitle={payee?.name} busy={saving} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {payee === null && (
          <div>
            <p className="mb-1 text-sm font-medium text-slate-800">{kind === 'supplier' ? 'Supplier' : 'Transporter'}</p>
            <SearchableSelect options={options} value={chosenPayee} onChange={(v) => { setChosenPayee(v); setChosen([]); setAmount(null) }} placeholder={`Choose a ${kind}`} searchPlaceholder={`Search ${kind}`} />
          </div>
        )}
        {(items.error ?? payees.error) && <p role="alert" className="text-sm text-red-700">{(items.error ?? payees.error)?.message}</p>}
        {items.isLoading && <p role="status" className="text-sm text-slate-600">Loading unpaid {word}s…</p>}
        {items.isSuccess && (
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-slate-800">Unpaid {word}s <span className="font-normal text-slate-600">(optional: choose which to pay first)</span></legend>
            {list.length === 0 ? (
              <p className="text-sm text-slate-600">Nothing is unpaid. The payment will be kept as an advance.</p>
            ) : (
              <ul className="max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200">
                {list.map((i) => (
                  <li key={i.id}>
                    <label className="flex cursor-pointer items-center min-h-11 gap-2 px-3 text-sm md:min-h-9 hover:bg-slate-50">
                      <input type="checkbox" className="h-4 w-4 accent-primary" checked={chosen.includes(i.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, i.id] : c.filter((x) => x !== i.id)))} />
                      <span className="min-w-0 flex-1 truncate">{i.label}</span>
                      <span className="tabular-nums">{rupees(i.open)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-[13px] tabular-nums text-slate-600">Total unpaid {rupees(totalOpen)}. The {word}s you choose are paid first, then the oldest.</p>
          </fieldset>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Labelled label="Amount paid (₹)">{(id) => <input id={id} type="number" min="0" step="0.01" inputMode="decimal" value={shown} disabled={!ready} onChange={(e) => setAmount(e.target.value)} className={cn(field, 'w-full text-right tabular-nums')} />}</Labelled>
          <Labelled label="Date">{(id) => <input id={id} type="date" max={getISTTodayDateString()} value={paidOn} disabled={!ready} onChange={(e) => setPaidOn(e.target.value)} className={cn(field, 'w-full')} />}</Labelled>
          <Labelled label="Mode">{(id) => <select id={id} value={mode} disabled={!ready} onChange={(e) => setMode(e.target.value)} className={cn(field, 'w-full')}>{PAYMENT_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>}</Labelled>
          <Labelled label="UTR or cheque no. (optional)">{(id) => <input id={id} type="text" maxLength={64} value={utr} disabled={!ready} onChange={(e) => setUtr(e.target.value)} className={cn(field, 'font-id w-full')} />}</Labelled>
        </div>
        <Labelled label="Note (optional)">{(id) => <input id={id} type="text" maxLength={500} value={note} disabled={!ready} onChange={(e) => setNote(e.target.value)} className={cn(field, 'w-full')} />}</Labelled>
        {ready && value > 0 && beyond > 0 && list.length > 0 && <p className="text-sm text-amber-800">{rupees(beyond)} is more than is owed. It will be kept as an advance.</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
          <button type="button" onClick={onClose} disabled={saving} className={btn}>Cancel</button>
          <button type="submit" disabled={!ready || saving} className={primaryBtn}>{saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Record payment</button>
        </div>
      </form>
    </Dialog>
  )
}

export function ReversePaymentDialog({ kind, payment, moved, onClose, onSaved }: { kind: PayeeKind; payment: { id: string; amount: number; date: string }; /** The part that moved off a bill, when that is where this was opened. */ moved?: number; onClose: () => void; onSaved: () => void }) {
  const [requestId] = useState(() => crypto.randomUUID())
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const confirm = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    if (!reason.trim()) return setError('Enter a reason.')
    setSaving(true)
    try {
      await reversePayeePayment(kind, payment.id, reason, requestId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The payment could not be reversed.')
      setSaving(false)
      return
    }
    toast.success('Payment reversed')
    onSaved()
    onClose()
  }
  return (
    <Dialog title="Reverse payment" subtitle={`${rupees(payment.amount)} · ${formatISTDate(payment.date)}`} busy={saving} onClose={onClose}>
      <form onSubmit={confirm} noValidate className="space-y-4">
        {moved !== undefined && moved !== payment.amount && <p className="text-sm text-slate-900">This reverses the whole payment of {rupees(payment.amount)}, not only the {rupees(moved)} that moved.</p>}
        <p className="text-sm text-slate-600">The payment stays in the list, marked as reversed. The reversal is dated today.</p>
        <Labelled label="Reason">{(id) => <input id={id} type="text" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={cn(field, 'w-full')} />}</Labelled>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className={btn}>Cancel</button>
          <button type="submit" disabled={saving} className={primaryBtn}>Confirm reversal</button>
        </div>
      </form>
    </Dialog>
  )
}
