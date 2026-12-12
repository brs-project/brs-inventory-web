import { useEffect, useMemo, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { useQuery } from '@tanstack/react-query'
import { Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { SearchableSelect } from '@components/inventory/SearchableSelect'
import { cn } from '@lib/utils'
import { daysInclusive, formatISTDate, getISTTodayDateString } from '@lib/dateUtils'
import { calcRateDiff, findOverlap, getEditPolicy, validateRateForm } from '@lib/partyRates'
import { supabase } from '../../../services/supabaseClient'
import { createPartyRate, updatePartyRate } from '../../../services/partyRatesService'
import { usePartyRateUsage } from '../../../hooks/usePartyRates'
import type { PartyRateContract, PartyRateInput } from '../../../types/partyRates'

export type DrawerMode = 'create' | 'edit' | 'clone'

interface Props {
  open: boolean
  mode: DrawerMode
  /** Slab being edited, or the expired slab being renewed. */
  contract: PartyRateContract | null
  /** Every slab, used for the overlap check before saving. */
  allContracts: readonly PartyRateContract[]
  rateUnit: string
  onClose: () => void
  onSaved: (id: string, firmName: string) => void
}

interface PartyOption {
  id: string
  code: string
  name: string
  city: string
  gstin: string | null
  is_active: boolean
}

const inputCls =
  'h-[38px] w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40 disabled:bg-slate-50 disabled:text-slate-500'

function toNum(s: string): number | null {
  if (s.trim() === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export function RateContractDrawer({ open, mode, contract, allContracts, rateUnit, onClose, onSaved }: Props) {
  const today = getISTTodayDateString()
  const [partyId, setPartyId] = useState('')
  const [start, setStart] = useState(today)
  const [end, setEnd] = useState('')
  const [actual, setActual] = useState('')
  const [over, setOver] = useState('')
  const [remarks, setRemarks] = useState('')
  const [underConfirmed, setUnderConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [serverError, setServerError] = useState('')

  const { data: parties = [] } = useQuery({
    queryKey: ['party-options'],
    queryFn: async (): Promise<PartyOption[]> => {
      const { data, error } = await supabase.from('parties').select('id, code, name, city, gstin, is_active').order('name')
      if (error) throw error
      return data ?? []
    },
    enabled: open,
    staleTime: 60_000,
  })

  const editing = mode === 'edit' && contract !== null
  const usage = usePartyRateUsage(editing ? contract.id : undefined)
  const policy = useMemo(
    () => (editing ? getEditPolicy(contract, today, usage.data ?? null) : null),
    [editing, contract, today, usage.data]
  )
  const readOnly = policy?.readOnly ?? false
  const lockFirmStart = policy?.lockFirmAndStart ?? false

  // Fill the form each time it opens.
  useEffect(() => {
    if (!open) return
    setServerError('')
    setUnderConfirmed(false)
    if (contract && mode === 'edit') {
      setPartyId(contract.party_id)
      setStart(contract.start_date)
      setEnd(contract.end_date)
    } else if (contract && mode === 'clone') {
      setPartyId(contract.party_id)
      setStart(today)
      setEnd('')
    } else {
      setPartyId('')
      setStart(today)
      setEnd('')
    }
    setActual(contract ? String(contract.actual_rate) : '')
    setOver(contract ? String(contract.over_billing_rate) : '')
    setRemarks(contract?.remarks ?? '')
  }, [open, mode, contract, today])

  const actualN = toNum(actual)
  const overN = toNum(over)
  const errors = validateRateForm({ party_id: partyId, start_date: start, end_date: end, actual_rate: actualN, over_billing_rate: overN })
  const clash = findOverlap(allContracts, { party_id: partyId, start_date: start, end_date: end }, editing ? contract.id : undefined)
  const endTooEarly = Boolean(policy?.minEndDate && end && end < policy.minEndDate)
  const underBilling = actualN !== null && overN !== null && overN < actualN
  const valid = Object.keys(errors).length === 0 && !clash && !endTooEarly && (!underBilling || underConfirmed)
  const days = daysInclusive(start, end)
  const diff = actualN !== null && overN !== null ? calcRateDiff(actualN, overN) : null
  const party = parties.find((p) => p.id === partyId)

  const partyOptions = useMemo(
    () =>
      parties
        .filter((p) => p.is_active || p.id === partyId)
        .map((p) => ({ value: p.id, label: p.name, sublabel: `${p.code} · ${p.city}` })),
    [parties, partyId]
  )

  const save = async () => {
    if (!valid || busy || readOnly || actualN === null || overN === null) return
    setBusy(true)
    setServerError('')
    try {
      const input: PartyRateInput = {
        party_id: partyId,
        start_date: start,
        end_date: end,
        actual_rate: actualN,
        over_billing_rate: overN,
        remarks: remarks.trim() || null,
      }
      let id: string
      if (editing) {
        // Locked fields are left out so the database never sees an attempted change.
        const patch: Partial<PartyRateInput> = lockFirmStart
          ? { end_date: end, actual_rate: actualN, over_billing_rate: overN, remarks: input.remarks }
          : input
        await updatePartyRate(contract.id, patch)
        id = contract.id
      } else {
        id = await createPartyRate(input)
      }
      toast.success(`Rate slab saved for ${party?.name ?? 'firm'}`)
      onSaved(id, party?.name ?? '')
    } catch (e) {
      setServerError(e instanceof Error ? e.message : 'Could not save the rate slab.')
    } finally {
      setBusy(false)
    }
  }

  const title = mode === 'edit' ? (readOnly ? 'Rate slab' : 'Edit rate slab') : mode === 'clone' ? 'Renew rate slab' : 'Add firm rate'

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-xl focus:outline-none"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <Dialog.Title className="text-base font-semibold text-slate-900">{title}</Dialog.Title>
            <Dialog.Close
              aria-label="Close"
              disabled={busy}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
            >
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {readOnly && (
                <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                  This slab has expired or been switched off, so it cannot be changed. Use Renew to start a new one.
                </p>
              )}
              {lockFirmStart && !readOnly && (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  {usage.data && usage.data.linked_count > 0
                    ? `${usage.data.linked_count} bill(s) already use this slab, so the firm and start date are locked.`
                    : 'This slab is running, so the firm and start date are locked.'}
                </p>
              )}

              <div>
                <label htmlFor="pr-firm" className="mb-1 block text-sm font-medium text-slate-700">
                  Firm name <span className="text-red-600">*</span>
                </label>
                <SearchableSelect
                  id="pr-firm"
                  options={partyOptions}
                  value={partyId}
                  onChange={setPartyId}
                  placeholder="Choose a firm"
                  searchPlaceholder="Search by name or code"
                  disabled={readOnly || lockFirmStart}
                />
                {party && (
                  <p className="mt-1 text-xs text-slate-500">
                    GSTIN {party.gstin || 'not on file'} · {party.city}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pr-start" className="mb-1 block text-sm font-medium text-slate-700">
                    Start date <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="pr-start"
                    type="date"
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                    disabled={readOnly || lockFirmStart}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="pr-end" className="mb-1 block text-sm font-medium text-slate-700">
                    End date <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="pr-end"
                    type="date"
                    value={end}
                    min={policy?.minEndDate && policy.minEndDate > start ? policy.minEndDate : start}
                    onChange={(e) => setEnd(e.target.value)}
                    disabled={readOnly}
                    className={inputCls}
                  />
                </div>
              </div>
              {errors.end_date && end !== '' && <p className="-mt-2 text-xs text-red-600">{errors.end_date}</p>}
              {endTooEarly && policy?.minEndDate && (
                <p className="-mt-2 text-xs text-red-600">
                  The end date cannot be before {formatISTDate(policy.minEndDate)} (today or the latest bill).
                </p>
              )}
              {days > 0 && (
                <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                  {days} day{days === 1 ? '' : 's'} validity
                </span>
              )}

              {clash && (
                <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
                  This firm already has an active rate valid from {formatISTDate(clash.start_date)} to{' '}
                  {formatISTDate(clash.end_date)}. Adjust the dates or expire the existing slab first.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pr-actual" className="mb-1 block text-sm font-medium text-slate-700">
                    Actual rate ({rateUnit}) <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="pr-actual"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={actual}
                    onChange={(e) => setActual(e.target.value)}
                    disabled={readOnly}
                    className={cn(inputCls, 'tabular-nums')}
                  />
                </div>
                <div>
                  <label htmlFor="pr-over" className="mb-1 block text-sm font-medium text-slate-700">
                    Over billing rate ({rateUnit}) <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="pr-over"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={over}
                    onChange={(e) => setOver(e.target.value)}
                    disabled={readOnly}
                    className={cn(inputCls, 'tabular-nums')}
                  />
                </div>
              </div>
              {(errors.actual_rate && actual !== '') || (errors.over_billing_rate && over !== '') ? (
                <p className="-mt-2 text-xs text-red-600">Both rates must be above 0.</p>
              ) : null}

              {diff !== null && (
                <div
                  aria-live="polite"
                  className={cn(
                    'rounded-md border px-3 py-2 text-sm tabular-nums',
                    diff > 0 ? 'border-amber-200 bg-amber-50 text-amber-900' : diff < 0 ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-slate-50 text-slate-700'
                  )}
                >
                  Rate diff (Actual − Over billing): <strong>{diff.toFixed(2)}</strong> {rateUnit}
                  <span className="ml-1 text-xs">
                    {diff < 0 ? '· over-billing' : diff > 0 ? '· under-billing' : '· no difference'}
                  </span>
                </div>
              )}

              {underBilling && !readOnly && (
                <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <input
                    type="checkbox"
                    checked={underConfirmed}
                    onChange={(e) => setUnderConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-emerald-700"
                  />
                  <span>Over Billing Rate is lower than Actual Rate. Confirm under-billing slab?</span>
                </label>
              )}

              <div>
                <label htmlFor="pr-remarks" className="mb-1 block text-sm font-medium text-slate-700">
                  Remarks
                </label>
                <textarea
                  id="pr-remarks"
                  rows={3}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  disabled={readOnly}
                  className={cn(inputCls, 'h-auto py-2')}
                />
              </div>

              {serverError && (
                <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
                  {serverError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={onClose}
                disabled={busy}
                className="h-9 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {readOnly ? 'Close' : 'Cancel'}
              </button>
              {!readOnly && (
                <button
                  type="submit"
                  disabled={!valid || busy}
                  className="inline-flex h-9 items-center gap-2 rounded-md bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {busy ? 'Saving' : 'Save'}
                </button>
              )}
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
