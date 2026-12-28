const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import { useState, useEffect, useMemo, useId, useRef } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { agreedRateField, agreedRateProblem, agreedRateToSend, invoiceRateField, invoiceRateProblem, mayAutofillAgreedRate } from '@lib/billFormRules'
import { NOT_RATED, invoiceProblem, settleProblem, toInvoiceRateOrNull, toRateOrNull } from '@lib/agreedRate'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { format } from 'date-fns'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useVehicles } from '@hooks/useMasterData'
import supabase from '@/services/supabaseClient'
import { calculateBillEntry, formatCurrency } from '@lib/billCalculations'
import { SearchableSelect, type SearchableSelectOption } from '@components/inventory/SearchableSelect'
import { BillDatePicker } from './form/BillDatePicker'
import { DraftRestoreBanner } from './form/DraftRestoreBanner'
import { cn } from '@lib/utils'
import type { BillEntry } from '@types'
import { fetchRateMap } from '@/services/masterRatesService'
import { usePartyRateLookup } from '@/hooks/usePartyRates'

const DRAFT_KEY = 'brs_bill_entry_draft_v2'

const billFormSchema = z.object({
  bill_date: z.string().min(1, 'Date is required').refine((val) => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    return val <= today;
  }, {
    message: 'Future dates are not allowed. Please select today or a past date.',
  }),
  bill_number: z.string().optional(),
  party_code: z.string().min(1, 'Choose a supplier'),
  party_id: z.string().min(1, 'Choose a supplier'),
  quality_id: z.string().min(1, 'Choose a grade'),
  lorry_number: z.string().min(1, 'Enter the lorry no.'),
  quantity_mt: z
    .number({ error: 'Enter the weight in MT' })
    .positive('Weight must be more than 0')
    .max(100, 'Weight cannot be more than 100 MT'),
  bill_rate: invoiceRateField,
  actual_rate: agreedRateField,
  payment_status: z.enum(['pending', 'paid', 'partial', 'na']),
  rtgs_reference: z.string().optional(),
  remarks: z.string().max(300, 'Remarks cannot exceed 300 characters').optional(),
})

export type BillFormData = z.infer<typeof billFormSchema>

export interface BillEntryFormProps {
  initialData?: BillEntry
  onSubmit: (
    data: Omit<
      BillEntry,
      | 'id'
      | 'created_at'
      | 'updated_at'
      | 'rate_difference'
      | 'rtgs_amount'
      | 'quantity_kg'
      | 'billing_type'
      | 'parties'
      | 'qualities'
    > & {
      quality_grade_id?: string
      lorry_no?: string
    }
  ) => Promise<void>
  onCancel?: () => void
  isSubmitting?: boolean
  /** When false, actual_rate field, contract auto-fill, and rate breakdown are hidden. */
  isAdmin?: boolean
}

export function BillEntryForm({
  initialData,
  onSubmit,
  onCancel,
  isSubmitting = false,
  isAdmin = false,
}: BillEntryFormProps) {
  const formId = useId()
  /** An existing bill with no agreed rate. It opens blank and stays unrated unless a rate is typed in. */
  const editingUnrated = isAdmin && !!initialData && initialData.actual_rate === null
  const editingNoInvoice = !!initialData && initialData.bill_rate === null
  const autofillAgreed = mayAutofillAgreedRate(isAdmin, editingUnrated)
  // Dynamically load party & quality options from live Supabase tables
  const [parties, setParties] = useState<
    { id: string; code: string; name: string; types: string[]; gstin: string | null }[]
  >([])
  const [qualities, setQualities] = useState<
    { id: string; name: string; default_rate_per_kg: number }[]
  >([])
  const [isLoadingMasterData, setIsLoadingMasterData] = useState<boolean>(true)
  const { vehicles: masterVehicles } = useVehicles()

  useEffect(() => {
    let isMounted = true
    async function loadDynamicDropdowns() {
      setIsLoadingMasterData(true)
      try {
        const [partiesRes, qualitiesRes] = await Promise.all([
          supabase.from('parties').select('id, code, name, types, gstin').order('name'),
          supabase.from('quality_grades').select('id, name').order('name'),
        ])
        // Default rates sit in a private table; they come back empty for roles that may not see them.
        const rateMap = await fetchRateMap('grade')

        if (partiesRes.error) throw partiesRes.error
        if (qualitiesRes.error) throw qualitiesRes.error

        if (isMounted) {
          setParties((partiesRes.data as any) || [])
          setQualities(
            ((qualitiesRes.data as any[]) || []).map((q) => ({
              id: q.id,
              name: q.name,
              default_rate_per_kg: rateMap.get(q.id) ?? 0,
            }))
          )
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to load master dropdown options'
        toast.error(msg)
      } finally {
        if (isMounted) setIsLoadingMasterData(false)
      }
    }

    loadDynamicDropdowns()
    return () => {
      isMounted = false
    }
  }, [])
  // dispatchesList removed
  const [, setDispatchesList] = useState<{ id: string; outward_bill_no: string; lorry_no: string }[]>([])

  useEffect(() => {
    supabase.from('dispatch_records').select('id, outward_bill_no, lorry_no').then(({ data }) => {
      if (data) setDispatchesList(data)
    })
  }, [])
  const [hasDraft, setHasDraft] = useState<boolean>(false)
  const [lastDraftSaved, setLastDraftSaved] = useState<string | null>(null)
  const [clearDialogOpen, setClearDialogOpen] = useState<boolean>(false)

  const defaultValues: BillFormData = useMemo(() => {
    if (initialData) {
      return {
        bill_date: initialData.bill_date || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
        bill_number: initialData.bill_number || '',
        party_code: initialData.party_code || '',
        party_id: initialData.party_id || '',
        quality_id: initialData.quality_id || '',
        lorry_number: initialData.lorry_number || '',
        quantity_mt: initialData.quantity_mt ?? ('' as any),
        bill_rate: initialData.bill_rate ?? ('' as any),
        actual_rate: initialData.actual_rate ?? ('' as any),
        payment_status: initialData.payment_status || 'pending',
        rtgs_reference: initialData.rtgs_reference || '',
        remarks: initialData.remarks || '',
      }
    }
    return {
      bill_date: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
      bill_number: '',
      party_code: '',
      party_id: '',
      quality_id: '',
      lorry_number: '',
      quantity_mt: '' as any,
      bill_rate: '' as any,
      actual_rate: '' as any,
      payment_status: 'pending',
      rtgs_reference: '',
      remarks: '',
    }
  }, [initialData])

  const {
    register,
    handleSubmit,
    control,
    setValue,
    getValues,
    watch,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<BillFormData>({
    resolver: zodResolver(billFormSchema),
    defaultValues,
  })

  // Check for saved draft on mount
  useEffect(() => {
    if (!initialData) {
      try {
        const saved = localStorage.getItem(DRAFT_KEY)
        if (saved) {
          const parsed = JSON.parse(saved)
          if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
            setHasDraft(true)
          }
        }
      } catch {
        // ignore
      }
    }
  }, [initialData])

  // Auto-save draft every 30 seconds
  const currentValues = watch()
  useEffect(() => {
    if (initialData) return

    const timer = setInterval(() => {
      const hasContent =
        currentValues.party_id ||
        currentValues.party_code ||
        currentValues.quality_id ||
        currentValues.lorry_number ||
        currentValues.quantity_mt ||
        currentValues.bill_rate ||
        currentValues.actual_rate ||
        currentValues.remarks

      if (hasContent && isDirty) {
        try {
          localStorage.setItem(DRAFT_KEY, JSON.stringify(currentValues))
          setLastDraftSaved(format(new Date(), 'HH:mm:ss'))
        } catch {
          // ignore
        }
      }
    }, 30000)

    return () => clearInterval(timer)
  }, [currentValues, isDirty, initialData])

  const restoreDraft = () => {
    try {
      const saved = localStorage.getItem(DRAFT_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        reset(parsed)
        setHasDraft(false)
        toast.success('Draft restored successfully')
      }
    } catch {
      toast.error('Failed to restore draft')
    }
  }

  const discardDraft = () => {
    localStorage.removeItem(DRAFT_KEY)
    setHasDraft(false)
    toast.info('Draft discarded')
  }

  // Watched fields for live calculations and party synchronization
  const watchedPartyId = watch('party_id')
  const watchedPartyCode = watch('party_code')
  const watchedQty = watch('quantity_mt')
  const watchedBillRate = watch('bill_rate')
  const watchedActualRate = watch('actual_rate')
  const watchedPaymentStatus = watch('payment_status')
  const watchedBillDate = watch('bill_date')

  // Contract rates for this firm on this bill date. Filled only into empty fields, or fields this
  // lookup filled earlier, so anything typed by hand is kept.
  const { rate: contractRate, notFound: noContract } = usePartyRateLookup(watchedPartyId || undefined, watchedBillDate, watch('quality_id') || null)
  const autoFilled = useRef<{ actual: number; bill: number } | null>(null)
  useEffect(() => {
    if (!contractRate) return
    const isEmpty = (v: unknown) => v === '' || v == null || (typeof v === 'number' && Number.isNaN(v))
    const prev = autoFilled.current
    if (autofillAgreed && (isEmpty(getValues('actual_rate')) || (prev && getValues('actual_rate') === prev.actual))) {
      setValue('actual_rate', contractRate.actual_rate, { shouldValidate: true })
    }
    if (isEmpty(getValues('bill_rate')) || (prev && getValues('bill_rate') === prev.bill)) {
      setValue('bill_rate', contractRate.over_billing_rate, { shouldValidate: true })
    }
    autoFilled.current = { actual: contractRate.actual_rate, bill: contractRate.over_billing_rate }
  }, [contractRate, getValues, setValue, autofillAgreed])

  // Find party object
  const matchedParty = useMemo(() => {
    if (watchedPartyId) {
      return parties.find((p) => p.id === watchedPartyId)
    }
    if (watchedPartyCode) {
      const clean = watchedPartyCode.trim().toUpperCase()
      return parties.find(
        (p) =>
          (p.code || '').toUpperCase() === clean ||
          (p.name || '').toUpperCase().includes(clean)
      )
    }
    return undefined
  }, [watchedPartyId, watchedPartyCode, parties])

  // Sync party_code when party is selected from SearchableSelect
  const handlePartySelect = (id: string) => {
    setValue('party_id', id, { shouldValidate: true, shouldDirty: true })
    const p = parties.find((item) => item.id === id)
    if (p?.code) {
      setValue('party_code', p.code, { shouldValidate: true, shouldDirty: true })
    }
  }

  // Auto-populate default rate when quality is selected (admin only)
  const handleQualitySelect = (id: string) => {
    setValue('quality_id', id, { shouldValidate: true, shouldDirty: true })
    const q = qualities.find((item) => item.id === id)
    // Only a blank field is filled, and only with a real default: no default must not become a rate of 0.
    if (autofillAgreed && q && toRateOrNull(watchedActualRate) === null && Number(q.default_rate_per_kg) > 0) {
      setValue('actual_rate', Number(q.default_rate_per_kg), {
        shouldValidate: true,
        shouldDirty: true,
      })
    }
  }

  // Live calculations
  const numQty = typeof watchedQty === 'number' && !isNaN(watchedQty) ? watchedQty : 0
  const numBillRate = typeof watchedBillRate === 'number' && !isNaN(watchedBillRate) ? watchedBillRate : 0
  const numActualRate = typeof watchedActualRate === 'number' && !isNaN(watchedActualRate) ? watchedActualRate : 0

  const calculation = useMemo(() => {
    return calculateBillEntry(numQty, numBillRate, numActualRate)
  }, [numQty, numBillRate, numActualRate])

  // Automatically update payment status when exact billing is detected
  useEffect(() => {
    const entered = numQty > 0 && numBillRate > 0 && numActualRate > 0
    if (!entered) return
    if (calculation.billing_type === 'exact' && watchedPaymentStatus !== 'na') {
      setValue('payment_status', 'na', { shouldDirty: true })
    } else if (
      calculation.billing_type !== 'exact' &&
      watchedPaymentStatus === 'na'
    ) {
      setValue('payment_status', 'pending', { shouldDirty: true })
    }
  }, [calculation.billing_type, watchedPaymentStatus, setValue, numQty, numBillRate, numActualRate])

  // Quality & Vehicle Options
  const qualityOptions = useMemo<SearchableSelectOption[]>(
    () =>
      qualities.map((q) => ({
        value: q.id,
        label: q.name,
        sublabel: `Default Rate: ₹${Number(q.default_rate_per_kg || 0).toFixed(2)}/kg`,
        badge: `₹${Number(q.default_rate_per_kg || 0).toFixed(0)}/kg`,
      })),
    [qualities]
  )

  const partyOptions = useMemo<SearchableSelectOption[]>(
    () =>
      parties.map((p) => ({
        value: p.id,
        label: `${p.code} — ${p.name}`,
        sublabel: p.gstin ? `GSTIN: ${p.gstin}` : (p.types?.length ? p.types.join(', ') : undefined),
        badge: p.types?.[0] || p.code,
      })),
    [parties]
  )

  const vehicleOptions = useMemo<SearchableSelectOption[]>(
    () =>
      masterVehicles
        .filter((v) => v.is_active)
        .map((v) => ({
          value: v.lorry_number,
          label: v.lorry_number,
          sublabel: v.owner_name
            ? `Owner: ${v.owner_name}${v.capacity_mt ? ` (${v.capacity_mt} MT)` : ''}`
            : undefined,
          badge: v.vehicle_type || 'Heavy',
        })),
    []
  )

        const onFormSubmit = async (data: BillFormData) => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    if (data.bill_date > today || new Date(data.bill_date) > new Date(today)) {
      toast.error('Future dates are not allowed. Please select today or a past date.');
      return;
    }
    const invoiceMsg =
      invoiceRateProblem(data.bill_rate, editingNoInvoice) ??
      invoiceProblem(toInvoiceRateOrNull(data.bill_rate), data.payment_status, initialData?.payment_status)
    if (invoiceMsg) {
      setError('bill_rate', { type: 'required', message: invoiceMsg })
      return
    }
    // Only Admin enters the agreed rate; for everyone else the field is hidden and optional.
    const rateMsg =
      agreedRateProblem(isAdmin, data.actual_rate, editingUnrated) ??
      (isAdmin ? settleProblem(toRateOrNull(data.actual_rate), data.payment_status, initialData?.payment_status) : null)
    if (rateMsg) {
      setError('actual_rate', { type: 'required', message: rateMsg })
      return
    }
    const partyId = (data.party_id || '').trim();
    const qualityGradeId = (data.quality_id || '').trim();

    if (!partyId) {
      toast.error('From Party is required.');
      return;
    }
    if (!UUID_REGEX.test(partyId)) {
      toast.error(`Invalid Party ID ('${partyId}'). Please select a party from the dropdown.`);
      return;
    }

    if (!qualityGradeId) {
      toast.error('Quality Grade is required.');
      return;
    }
    if (!UUID_REGEX.test(qualityGradeId)) {
      toast.error(`Invalid Quality Grade ID ('${qualityGradeId}'). Please select a quality from the dropdown.`);
      return;
    }

    if (!data.lorry_number?.trim()) {
      toast.error('Enter the lorry no.');
      return;
    }

    try {
      await onSubmit({
        bill_date: data.bill_date,
        bill_number: data.bill_number?.trim() || undefined,
        party_code: data.party_code.trim().toUpperCase(),
        party_id: partyId,
        quality_id: qualityGradeId,
        quality_grade_id: qualityGradeId,
        lorry_number: data.lorry_number.trim().toUpperCase(),
        lorry_no: data.lorry_number.trim().toUpperCase(),
        quantity_mt: data.quantity_mt,
        bill_rate: toInvoiceRateOrNull(data.bill_rate),
        // Only Admin sends an agreed rate. For everyone else the database links the contract rate.
        actual_rate: agreedRateToSend(isAdmin, data.actual_rate),
        payment_status: data.payment_status,
        rtgs_reference: data.rtgs_reference?.trim() || undefined,
        remarks: data.remarks?.trim() || undefined,
        created_by: initialData?.created_by || 'Admin User',
      } as any)

      if (!initialData) {
        localStorage.removeItem(DRAFT_KEY)
        setHasDraft(false)
      }
    } catch {
      // handled in parent/service
    }
  }

  const handleResetForm = () => {
    reset(defaultValues)
    localStorage.removeItem(DRAFT_KEY)
    setHasDraft(false)
    setClearDialogOpen(false)
    toast.info('Form cleared')
  }

  const isRtgsRefEnabled =
    watchedPaymentStatus === 'paid' || watchedPaymentStatus === 'partial'

  const lab = 'mb-1 block text-sm font-medium text-slate-700'
  const inp = (bad?: boolean) =>
    cn(
      'h-10 w-full rounded-md border bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30 focus:border-indigo-600',
      bad ? 'border-red-600' : 'border-slate-300'
    )
  const err = (m?: string) => (m ? <p className="mt-1 text-sm text-red-600">{m}</p> : null)
  const IN2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const diff = Math.abs(calculation.rate_difference)
  const amount = Math.abs(calculation.rtgs_amount)
  const hasNumbers = numQty > 0 && numBillRate > 0 && numActualRate > 0

  return (
    <div className="space-y-4 select-none">
      {hasDraft && !initialData && <DraftRestoreBanner onRestore={restoreDraft} onDiscard={discardDraft} />}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,640px)_360px]">
        <form id={formId} onSubmit={handleSubmit(onFormSubmit)} className="space-y-5 rounded-xl border border-slate-200 bg-white shadow-xs p-5" noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Controller
              control={control}
              name="bill_date"
              render={({ field }) => (
                <BillDatePicker label="Date" required value={field.value} onChange={field.onChange} error={errors.bill_date?.message} />
              )}
            />
            <div>
              <label className={lab} htmlFor={`${formId}-billno`}>Bill no.</label>
              <input id={`${formId}-billno`} type="text" placeholder="e.g. INV-2451" {...register('bill_number')} readOnly={!!initialData} className={cn(inp(), 'font-id')} />
            </div>
          </div>

          <div>
            <label className={lab}>Supplier</label>
            <Controller
              control={control}
              name="party_id"
              render={({ field }) => (
                <SearchableSelect
                  options={partyOptions}
                  value={field.value}
                  onChange={(val) => handlePartySelect(val)}
                  placeholder={isLoadingMasterData ? 'Loading…' : 'Search by code or name'}
                  searchPlaceholder="Search supplier"
                  error={errors.party_id?.message}
                />
              )}
            />
            {matchedParty?.gstin && <p className="mt-1 text-sm text-slate-600">GSTIN <span className="font-id">{matchedParty.gstin}</span></p>}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={lab}>Grade</label>
              <Controller
                control={control}
                name="quality_id"
                render={({ field }) => (
                  <SearchableSelect
                    options={qualityOptions}
                    value={field.value}
                    onChange={(val) => {
                      field.onChange(val)
                      handleQualitySelect(val)
                    }}
                    placeholder={isLoadingMasterData ? 'Loading…' : 'Select grade'}
                    searchPlaceholder="Search grade"
                    error={errors.quality_id?.message}
                  />
                )}
              />
            </div>
            <div>
              <label className={lab}>Lorry no.</label>
              <Controller
                control={control}
                name="lorry_number"
                render={({ field }) => (
                  <SearchableSelect
                    options={vehicleOptions}
                    value={field.value}
                    onChange={(val) => field.onChange(val.toUpperCase())}
                    placeholder="MH12AB1234"
                    searchPlaceholder="Search or type lorry no."
                    allowCustom
                    error={errors.lorry_number?.message}
                  />
                )}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className={lab} htmlFor={`${formId}-qty`}>Weight (MT)</label>
              <input
                id={`${formId}-qty`}
                type="number"
                step="0.001"
                min="0.001"
                inputMode="decimal"
                placeholder="0.000"
                value={typeof watchedQty === 'number' && !isNaN(watchedQty) ? watchedQty : ''}
                onChange={(e) => {
                  const val = e.target.value === '' ? ('' as any) : parseFloat(e.target.value)
                  setValue('quantity_mt', val, { shouldValidate: true, shouldDirty: true })
                }}
                aria-invalid={!!errors.quantity_mt}
                className={cn(inp(!!errors.quantity_mt), 'text-right tabular-nums')}
              />
              {numQty > 0 && <p className="mt-1 text-sm tabular-nums text-slate-600">{IN2(numQty * 1000).replace('.00', '')} kg</p>}
              {err(errors.quantity_mt?.message)}
            </div>
            <div>
              <label className={lab} htmlFor={`${formId}-inv`}>Invoice rate (₹/kg)</label>
              <input
                id={`${formId}-inv`}
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                placeholder="0.00"
                value={typeof watchedBillRate === 'number' && !isNaN(watchedBillRate) ? watchedBillRate : ''}
                onChange={(e) =>
                  setValue('bill_rate', (e.target.value === '' ? '' : parseFloat(e.target.value)) as any, { shouldValidate: true, shouldDirty: true })
                }
                aria-invalid={!!errors.bill_rate}
                className={cn(inp(!!errors.bill_rate), 'text-right tabular-nums')}
              />
              <p className="mt-1 text-sm text-slate-600">
                {editingNoInvoice ? 'Not entered yet. Leave blank until you have the bill.' : "Rate on the supplier's bill"}
              </p>
              {err(errors.bill_rate?.message)}
              {noContract && !errors.bill_rate && (
                <p className="mt-1 text-xs text-slate-500">No rate contract found for this date.</p>
              )}
            </div>
            {isAdmin && (
              <div>
                <label className={lab} htmlFor={`${formId}-agr`}>Agreed rate (₹/kg)</label>
                <input
                  id={`${formId}-agr`}
                  type="number"
                  step="0.01"
                  min="0"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={typeof watchedActualRate === 'number' && !isNaN(watchedActualRate) ? watchedActualRate : ''}
                  onChange={(e) =>
                    setValue('actual_rate', (e.target.value === '' ? '' : parseFloat(e.target.value)) as any, { shouldValidate: true, shouldDirty: true })
                  }
                  aria-invalid={!!errors.actual_rate}
                  className={cn(inp(!!errors.actual_rate), 'text-right tabular-nums')}
                />
                <p className="mt-1 text-sm text-slate-600">
                  {editingUnrated ? `${NOT_RATED} yet. Leave blank to keep it that way.` : 'Rate you agreed on'}
                </p>
                {err(errors.actual_rate?.message)}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={lab} htmlFor={`${formId}-status`}>Settlement</label>
              <select
                id={`${formId}-status`}
                {...register('payment_status')}
                disabled={hasNumbers && calculation.billing_type === 'exact'}
                className={cn(inp(), 'cursor-pointer')}
              >
                {hasNumbers && calculation.billing_type === 'exact' ? (
                  <option value="na">Nothing to pay</option>
                ) : (
                  <>
                    <option value="pending">Pending</option>
                    <option value="partial">Part paid</option>
                    <option value="paid">Settled</option>
                  </>
                )}
              </select>
            </div>
            {isRtgsRefEnabled && (
              <div>
                <label className={lab} htmlFor={`${formId}-utr`}>UTR / reference</label>
                <input id={`${formId}-utr`} type="text" placeholder="e.g. RTGS20260916001" {...register('rtgs_reference')} className={cn(inp(), 'font-id')} />
              </div>
            )}
          </div>

          <div>
            <label className={lab} htmlFor={`${formId}-rem`}>Remarks</label>
            <textarea id={`${formId}-rem`} rows={2} maxLength={300} {...register('remarks')} className={cn(inp(), 'h-auto resize-none py-2')} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div className="flex items-center gap-3">
              {!initialData && (
                <button
                  type="button"
                  onClick={() => setClearDialogOpen(true)}
                  disabled={isSubmitting}
                  className="text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer disabled:opacity-50"
                >
                  Clear
                </button>
              )}
              {lastDraftSaved && !initialData && <span className="text-sm text-slate-500">Draft saved {lastDraftSaved}</span>}
            </div>
            <div className="flex items-center gap-2">
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={isSubmitting}
                  className="h-[38px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex h-[38px] items-center gap-2 rounded-md bg-indigo-600 px-5 text-sm font-medium text-white hover:bg-indigo-700 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:opacity-60"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {initialData ? 'Save changes' : 'Save bill'}
              </button>
            </div>
          </div>
        </form>

        <aside aria-label="Calculation" className="rounded-xl border border-slate-200 bg-white shadow-xs p-5 xl:sticky xl:top-4">
          <h3 className="text-sm font-semibold text-slate-900">Calculation</h3>
          {isAdmin ? (
            hasNumbers ? (
              <>
                <dl className="mt-2 divide-y divide-slate-100 border-y border-slate-200 text-sm tabular-nums">
                  <div className="flex justify-between gap-3 py-1.5"><dt className="text-slate-600">Weight</dt><dd>{numQty.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} MT × 1,000 = {IN2(calculation.quantity_kg).replace('.00', '')} kg</dd></div>
                  <div className="flex justify-between gap-3 py-1.5"><dt className="text-slate-600">Agreed rate</dt><dd>₹{IN2(numActualRate)}/kg</dd></div>
                  <div className="flex justify-between gap-3 py-1.5"><dt className="text-slate-600">Invoice rate</dt><dd>₹{IN2(numBillRate)}/kg</dd></div>
                  <div className="flex justify-between gap-3 py-1.5"><dt className="text-slate-600">Difference</dt><dd>{calculation.billing_type === 'over' ? '−' : ''}₹{IN2(diff)}/kg</dd></div>
                  <div className="flex justify-between gap-3 py-1.5 font-semibold text-slate-900"><dt>{IN2(diff)} × {IN2(calculation.quantity_kg).replace('.00', '')} kg</dt><dd>{formatCurrency(amount)}</dd></div>
                </dl>
                <p className="mt-2 text-sm text-slate-700">
                  {calculation.billing_type === 'under' && `Invoice is below the agreed rate. Pay ${formatCurrency(amount)} by RTGS.`}
                  {calculation.billing_type === 'over' && `Invoice is above the agreed rate. Recover ${formatCurrency(amount)} from the supplier.`}
                  {calculation.billing_type === 'exact' && 'Rates match. Nothing to pay.'}
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-slate-600">Enter the weight and both rates to see the amount.</p>
            )
          ) : (
            numQty > 0 && numBillRate > 0 ? (
              <dl className="mt-2 divide-y divide-slate-100 border-y border-slate-200 text-sm tabular-nums">
                <div className="flex justify-between gap-3 py-1.5"><dt className="text-slate-600">Weight</dt><dd>{numQty.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} MT × 1,000 = {IN2(numQty * 1000).replace('.00', '')} kg</dd></div>
                <div className="flex justify-between gap-3 py-1.5"><dt className="text-slate-600">Invoice rate</dt><dd>₹{IN2(numBillRate)}/kg</dd></div>
                <div className="flex justify-between gap-3 py-1.5 font-semibold text-slate-900"><dt>Invoice amount</dt><dd>{formatCurrency(Math.round(numBillRate * numQty * 1000))}</dd></div>
              </dl>
            ) : (
              <p className="mt-2 text-sm text-slate-600">Enter the weight and invoice rate to see the amount.</p>
            )
          )}
        </aside>
      </div>

      {clearDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Clear form">
          <div className="w-full max-w-[420px] rounded-xl border border-slate-200 bg-white shadow-xs p-5 shadow-lg">
            <h4 className="text-lg font-semibold text-slate-900">Clear this form?</h4>
            <p className="mt-1 text-sm text-slate-600">Everything you typed will be removed.</p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setClearDialogOpen(false)} className="h-[38px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer">
                Cancel
              </button>
              <button type="button" onClick={handleResetForm} className="h-[38px] rounded-lg bg-red-600 px-4 text-sm font-medium text-white hover:bg-red-700 cursor-pointer">
                Clear form
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default BillEntryForm
