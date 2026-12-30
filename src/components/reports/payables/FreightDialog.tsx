import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { formatISTDate } from '@lib/dateUtils'
import { freightFigures, rupees, tonnes } from '@lib/payables'
import { cn } from '@lib/utils'
import { fetchFreightNote, removeTripFreight, saveTripFreight } from '@/services/payablesService'
import type { FreightBasis, FreightPayer, TripRow } from '../../../types/payables'
import { btn, Dialog, field, Labelled, primaryBtn } from './parts'

const text = (n: number | null) => (n ? String(n) : '')
const toNumber = (s: string) => (s.trim() === '' ? 0 : Number(s))

/** Who pays the freight of one trip, and how much. */
export function FreightDialog({ trip, onClose, onSaved }: { trip: TripRow; onClose: () => void; onSaved: () => void }) {
  const [payer, setPayer] = useState<FreightPayer>(trip.payer ?? 'US')
  const [basis, setBasis] = useState<FreightBasis>(trip.basis ?? 'PER_MT')
  const [rate, setRate] = useState(text(trip.rate))
  const [hamali, setHamali] = useState(text(trip.hamali))
  const [weighment, setWeighment] = useState(text(trip.weighment))
  const [advance, setAdvance] = useState(text(trip.advance))
  const [note, setNote] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const saved = useQuery({ queryKey: ['payables', 'freight-note', trip.freight_id], queryFn: () => fetchFreightNote(trip.freight_id ?? ''), enabled: trip.freight_id !== null, staleTime: 0, gcTime: 0 })
  const ready = trip.freight_id === null || saved.isSuccess
  const shownNote = note ?? saved.data ?? ''
  const ours = payer === 'US'
  const input = { payer, basis, rate: toNumber(rate), hamali: toNumber(hamali), weighment: toNumber(weighment), advance: toNumber(advance), note: shownNote }
  const figures = freightFigures(input, trip.mt)
  const valid = [input.rate, input.hamali, input.weighment, input.advance].every(Number.isFinite)

  const run = async (work: () => Promise<void>, done: string) => {
    setError(null)
    setSaving(true)
    try {
      await work()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The freight could not be saved.')
      setSaving(false)
      return
    }
    toast.success(done)
    onSaved()
    onClose()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (saving || !ready) return
    if (ours) {
      if (!valid || input.rate <= 0) return setError('Enter a freight rate above 0.')
      if (Math.min(input.hamali, input.weighment, input.advance) < 0) return setError('Hamali, weighment and advance cannot be below 0.')
      if (figures.owed < 0) return setError('The advance is more than the freight and charges.')
    }
    void run(() => saveTripFreight(trip.trip_id, input), 'Freight saved')
  }
  const remove = () => {
    if (!reason.trim()) return setError('Enter a reason.')
    void run(() => removeTripFreight(trip.freight_id ?? '', reason), 'Freight removed')
  }
  const money = (label: string, value: string, set: (v: string) => void) => (
    <Labelled label={label}>{(id) => <input id={id} type="number" min="0" step="0.01" inputMode="decimal" value={ours ? value : ''} disabled={!ours || !ready} onChange={(e) => set(e.target.value)} className={cn(field, 'w-full text-right tabular-nums')} />}</Labelled>
  )

  return (
    <Dialog title={trip.freight_id ? 'Edit freight' : 'Enter freight'} subtitle={[trip.lorry_no ?? 'No lorry', formatISTDate(trip.date), `${tonnes(trip.mt)} MT`].join(' · ')} busy={saving} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Labelled label="Who pays the freight">
            {(id) => (
              <select id={id} value={payer} disabled={!ready} onChange={(e) => setPayer(e.target.value as FreightPayer)} className={cn(field, 'w-full')}>
                <option value="US">We pay</option>
                <option value="SUPPLIER">Supplier pays</option>
                <option value="CUSTOMER">Customer pays</option>
              </select>
            )}
          </Labelled>
          <Labelled label="Basis">
            {(id) => (
              <select id={id} value={basis} disabled={!ours || !ready} onChange={(e) => setBasis(e.target.value as FreightBasis)} className={cn(field, 'w-full')}>
                <option value="PER_MT">Per MT</option>
                <option value="PER_TRIP">Per trip</option>
              </select>
            )}
          </Labelled>
          {money(basis === 'PER_MT' ? 'Rate (₹ per MT)' : 'Rate (₹ per trip)', rate, setRate)}
          {money('Hamali (₹)', hamali, setHamali)}
          {money('Weighment (₹)', weighment, setWeighment)}
          {money('Advance given on the trip (₹)', advance, setAdvance)}
        </div>
        <Labelled label="Note (optional)">{(id) => <input id={id} type="text" maxLength={500} value={shownNote} disabled={!ready} onChange={(e) => setNote(e.target.value)} className={cn(field, 'w-full')} />}</Labelled>
        {ours && valid && input.rate > 0 && <p className="text-sm tabular-nums text-slate-700">Freight {rupees(figures.freight)}. Owed after charges and advance: <strong>{rupees(figures.owed)}</strong></p>}
        {!ours && <p className="text-sm text-slate-600">This trip will not count as money we owe.</p>}
        {(error ?? saved.error) && <p role="alert" className="text-sm text-red-700">{error ?? saved.error?.message}</p>}
        {removing && (
          <div className="space-y-2 rounded-lg border border-red-200 p-3">
            <Labelled label="Why remove this freight?">{(id) => <input id={id} type="text" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={cn(field, 'w-full')} />}</Labelled>
            <button type="button" onClick={remove} disabled={saving} className={cn(primaryBtn, 'bg-red-600 hover:bg-red-700')}>Remove freight</button>
          </div>
        )}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
          {trip.freight_id && !removing && <button type="button" onClick={() => setRemoving(true)} disabled={saving} className="mr-auto cursor-pointer text-sm font-medium text-red-700 hover:underline">Remove…</button>}
          <button type="button" onClick={onClose} disabled={saving} className={btn}>Cancel</button>
          <button type="submit" disabled={saving || !ready} className={primaryBtn}>{saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}Save freight</button>
        </div>
      </form>
    </Dialog>
  )
}
