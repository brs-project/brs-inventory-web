import { useCallback, useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { createBillFromTicket, fetchUnbilledTickets, type UnbilledTicket } from '@/services/billTicketService'
import { formatISTDate } from '@lib/dateUtils'
import { toRateOrNull } from '@lib/agreedRate'

interface UnbilledTicketsProps {
  /** Admin, Manager and Accountant. An auditor sees the list only. */
  canCreate: boolean
  onCreated: () => void
}

/** Completed inward entries with no linked bill. Entries that seem to have an older bill are listed for checking only. */
export function UnbilledTickets({ canCreate, onCreated }: UnbilledTicketsProps) {
  const [tickets, setTickets] = useState<UnbilledTicket[]>([])
  const [rates, setRates] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)

  const load = useCallback(
    () =>
      fetchUnbilledTickets().then(setTickets, (err: unknown) =>
        setError(`Entries without a bill could not load. ${err instanceof Error ? err.message : ''}`.trim())
      ),
    []
  )
  useEffect(() => {
    void load()
  }, [load])

  const create = async (t: UnbilledTicket) => {
    setError(null)
    const rate = toRateOrNull(rates[t.id])
    if (rate !== null && rate <= 0) {
      setError('Enter an invoice rate above 0, or leave it empty.')
      return
    }
    setBusyId(t.id)
    try {
      await createBillFromTicket(t.id, rate)
      onCreated()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'The bill was not created. Try again.')
    } finally {
      // Read again after a refusal too: someone else may have billed it.
      await load()
      setBusyId(null)
    }
  }

  const ready = tickets.filter((t) => !t.may_be_billed)
  const check = tickets.filter((t) => t.may_be_billed)
  if (!error && tickets.length === 0) return null

  const facts = (t: UnbilledTicket) => (
    <>
      <span className="font-id text-slate-900">{t.invoice_no || 'No slip no.'}</span>
      <span>{formatISTDate(t.transaction_date)}</span>
      <span>{t.party_name}</span>
      <span>{t.grade_name || '—'}</span>
      <span className="font-id">{t.lorry_number || '—'}</span>
      <span className="tabular-nums">{t.weight_mt.toFixed(3)} MT</span>
    </>
  )
  const row = 'flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm text-slate-700'

  return (
    <section aria-label="Entries without a bill" className="overflow-hidden rounded-lg border border-amber-200 bg-white print:hidden">
      {error && <p role="alert" className="px-4 py-2 text-sm text-red-700">{error}</p>}
      {tickets.length > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex w-full cursor-pointer items-center gap-2 bg-amber-50 px-4 py-2 text-left text-sm font-medium text-amber-900 hover:bg-amber-100"
        >
          <span>
            {ready.length || 'No'} {ready.length === 1 ? 'load' : 'loads'} waiting for a bill
            {check.length > 0 && <span className="font-normal"> · {check.length} to check</span>}
          </span>
          <span className="ml-auto inline-flex items-center gap-1 font-normal">
            {open ? 'Hide' : 'Show'}
            <ChevronDown className={`h-4 w-4 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </span>
        </button>
      )}
      {open && ready.length > 0 && (
        <>
          <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {ready.map((t) => (
              <li key={t.id} className={row}>
                {facts(t)}
                {canCreate && (
                  <span className="ml-auto flex items-center gap-2">
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Invoice rate"
                      aria-label={`Invoice rate (₹/kg) for ${t.invoice_no || t.lorry_number || 'this entry'}`}
                      value={rates[t.id] ?? ''}
                      onChange={(e) => setRates((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      className="h-9 w-28 rounded-lg border border-slate-300 px-2 text-sm"
                    />
                    <span className="text-slate-500">₹/kg</span>
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void create(t)}
                      className="h-9 cursor-pointer rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Create bill
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {open && check.length > 0 && (
        <div className="border-t border-slate-200">
          <p className="px-4 py-2 text-sm text-slate-700">
            {check.length} may already have a bill that is not linked. Check the bills list first.
          </p>
          <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {check.map((t) => <li key={t.id} className={row}>{facts(t)}</li>)}
          </ul>
        </div>
      )}
    </section>
  )
}
