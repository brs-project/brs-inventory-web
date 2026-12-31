import { useState, useEffect, useMemo, useRef } from 'react'
import { ChevronDown, Truck } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { SearchableSelect, type SearchableSelectOption } from '@components/inventory/SearchableSelect'
import { FormSection } from '@components/inventory/transaction-form/FormSection'
import { ConfirmDialog } from '@components/ui/Dialog'
import { DraftNotice } from '@components/ui/DraftNotice'
import { ErrorState } from '@components/ui/ErrorState'
import { button, card, input } from '@components/ui/styles'
import { Field } from '@components/ui/Field'
import { FieldHint } from '@components/ui/FieldHint'
import { DispatchDatePicker } from './form/DispatchDatePicker'
import { DispatchStatusControl, type DispatchStatus } from './form/DispatchStatusControl'
import { DispatchPreviewPanel } from './preview/DispatchPreviewPanel'
import { useDispatch } from '@hooks/useDispatch'
import { useInvalidatePartyAutofill, usePartyAutofill } from '@hooks/usePartyAutofill'
import { useParties, useQualities, useVehicles, useTransporters } from '@hooks/useMasterData'
import { FIELD_LABELS } from '@lib/fieldLabels'
import { cn } from '@lib/utils'
import type { DispatchEntry } from '@types'
import { NOT_AVAILABLE } from '@lib/payables'
import { OWN_VEHICLE } from '@lib/transporterText'

const LOCAL_STORAGE_DRAFT_KEY = 'dispatch_entry_form_draft_v2'

const dispatchSchema = z.object({
  dispatch_date: z.string().min(1, 'Date is required').refine((val) => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    return val <= today;
  }, {
    message: 'Future dates are not allowed. Please select today or a past date.',
  }),
  quality_id: z.string().min(1, 'Quality is required'),
  lorry_number: z.string().min(1, 'Lorry number is required'),
  bill_weight: z.number().positive('Weight must be greater than 0'),
  party_id: z.string().min(1, 'Party is required'),
  bill_number: z.string().optional(),
  transporter: z.string(), // empty = own vehicle
  dispatch_bill_number: z.string().min(1, 'Dispatch bill number is required'),
  status: z.enum(['draft', 'dispatched', 'cancelled']),
})

export type DispatchFormData = z.infer<typeof dispatchSchema>

export interface DispatchEntryFormProps {
  parties?: any[]
  qualityGrades?: any[]
  initialData?: DispatchEntry
  isEdit?: boolean
  onSuccess?: (entry: DispatchEntry) => void
  onCancel?: () => void
}

export function DispatchEntryForm({
  initialData,
  isEdit = false,
  parties: propParties,
  qualityGrades: propQualityGrades,
  onSuccess,
  onCancel,
}: DispatchEntryFormProps) {
  const { parties: hookParties = [], loadFailed: partiesFailed, refetch: reloadParties } = useParties()
  const { qualities: hookQualities = [], loadFailed: gradesFailed, refetch: reloadGrades } = useQualities()
  const { vehicles: hookVehicles = [] } = useVehicles()

  const masterParties = (propParties && propParties.length > 0) ? propParties : (hookParties || [])
  const masterQualities = (propQualityGrades && propQualityGrades.length > 0) ? propQualityGrades : (hookQualities || [])
  const masterVehicles = hookVehicles || []

  // Ensure parties and qualityGrades are initialized as safe arrays []
  const [parties, setParties] = useState<any[]>(masterParties || [])
  const [qualityGrades, setQualityGrades] = useState<any[]>(masterQualities || [])

  useEffect(() => {
    setParties(masterParties || [])
  }, [masterParties])

  useEffect(() => {
    setQualityGrades(masterQualities || [])
  }, [masterQualities])
  const {
    createDispatch,
    updateDispatch,
    isSaving,
    getNextDispatchBillNumber,
  } = useDispatch()

  const { transporters: masterTransporters, loadFailed: transportersFailed, refresh: reloadTransporters } = useTransporters()

  const nextSuggestedDB = useMemo(() => getNextDispatchBillNumber(), [getNextDispatchBillNumber])

  // Form states
  const [dispatchDate, setDispatchDate] = useState<string>(
    initialData?.dispatch_date || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  )
  const [qualityId, setQualityId] = useState<string>(initialData?.quality_id || '')
  const [lorryNumber, setLorryNumber] = useState<string>(initialData?.lorry_number || '')
  const [billWeight, setBillWeight] = useState<number | ''>(
    initialData?.bill_weight !== undefined ? initialData.bill_weight : ''
  )
  const [partyId, setPartyId] = useState<string>(initialData?.party_id || '')
  const [billNumber, setBillNumber] = useState<string>(initialData?.bill_number || '')
  // A saved transporter whose name cannot be read shows as Not available and is left as it is when saving.
  const unnamedTransporter = !!initialData?.transporter_id && !initialData.transporter
  const [transporter, setTransporter] = useState<string>(initialData?.transporter || (unnamedTransporter ? NOT_AVAILABLE : ''))
  const [dispatchBillNumber, setDispatchBillNumber] = useState<string>(
    initialData?.dispatch_bill_number || (isEdit ? '' : nextSuggestedDB)
  )
  const [status, setStatus] = useState<DispatchStatus>(
    initialData?.status || 'dispatched'
  )

  // Pre-fill grade and transporter from this buyer's last dispatch. Never overwrites typing.
  const touchedRef = useRef<Set<'quality' | 'transporter'>>(new Set())
  const invalidateAutofill = useInvalidatePartyAutofill()
  const suggestion = usePartyAutofill('dispatch', partyId || undefined, !isEdit)
  useEffect(() => {
    if (isEdit || !suggestion) return
    if (suggestion.qualityGradeId && !touchedRef.current.has('quality')) {
      setQualityId((cur) => cur || suggestion.qualityGradeId!)
    }
    const tName = suggestion.transporterId
      ? masterTransporters.find((t) => t.id === suggestion.transporterId)?.name
      : undefined
    if (tName && !touchedRef.current.has('transporter')) {
      setTransporter((cur) => cur || tName)
    }
  }, [suggestion, masterTransporters, isEdit])

  // Validation errors
  const [errors, setErrors] = useState<Partial<Record<keyof DispatchFormData, string>>>({})

  // Mobile preview accordion toggle
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false)

  // Clear dialog state
  const [clearDialogOpen, setClearDialogOpen] = useState<boolean>(false)

  // Draft restore state
  const [restorableDraft, setRestorableDraft] = useState<Partial<DispatchFormData> | null>(() => {
    if (isEdit) return null
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_DRAFT_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
          return parsed
        }
      }
    } catch {
      // ignore
    }
    return null
  })
  const [showRestoreBanner, setShowRestoreBanner] = useState<boolean>(() => !isEdit && !!restorableDraft)

  // Options memoization
  // Only Master Hub transporters can be saved: dispatch_records.transporter_id is a foreign key to them.
  const liveTransporters = useMemo(
    () => masterTransporters.filter((t) => t.is_active || t.name === transporter).map((t) => t.name),
    [masterTransporters, transporter]
  )

  const qualityOptions = useMemo<SearchableSelectOption[]>(() => {
    return (qualityGrades || masterQualities || [])
      // An inactive grade stays listed while a saved record still uses it.
      .filter((q: any) => q && (q.is_active || q.id === qualityId))
      .map((q: any) => ({
        value: q.id,
        label: `${q.quality_code || ''} — ${q.quality_name || q.name || ''}`,
        sublabel: q.description,
        badge: q.category || undefined,
      }))
  }, [qualityGrades, masterQualities, qualityId])

  const vehicleOptions = useMemo<SearchableSelectOption[]>(() => {
    return (masterVehicles || [])
      .filter((v: any) => v && v.is_active)
      .map((v: any) => ({
        value: v.lorry_number,
        label: v.lorry_number,
        sublabel: v.owner_name
          ? `Owner: ${v.owner_name}${v.capacity_mt ? ` (${v.capacity_mt} MT)` : ''}`
          : undefined,
        badge: v.vehicle_type || undefined,
      }))
  }, [masterVehicles])

  const partyOptions = useMemo<SearchableSelectOption[]>(() => {
    return (parties || masterParties || [])
      // An inactive party stays listed while a saved record still uses it.
      .filter((p: any) => p && (p.is_active || p.id === partyId))
      .map((p: any) => ({
        value: p.id,
        label: p.party_name || p.name || 'Unnamed Party',
        sublabel: `${p.party_code || p.code || ''}${p.city ? ` • ${p.city}` : ''}`,
        badge: p.city,
      }))
  }, [parties, masterParties, partyId])

  const transporterList = liveTransporters || []
  const transporterOptions = useMemo<SearchableSelectOption[]>(() => {
    const names = (transporterList || []).map((t: string) => ({ value: t, label: t }))
    return [{ value: '', label: OWN_VEHICLE }, ...(unnamedTransporter ? [{ value: NOT_AVAILABLE, label: NOT_AVAILABLE }] : []), ...names]
  }, [transporterList, unnamedTransporter])

  // Check if current lorryNumber is in master vehicles
  const isCustomLorry = useMemo(() => {
    if (!lorryNumber || !lorryNumber.trim()) return false
    const match = (masterVehicles || []).some(
      (v: any) => v && v.lorry_number && v.lorry_number.toLowerCase() === lorryNumber.toLowerCase().trim()
    )
    return !match
  }, [lorryNumber, masterVehicles])

  // Auto-save draft every 30 seconds
  useEffect(() => {
    if (isEdit) return

    const interval = setInterval(() => {
      const hasContent =
        qualityId ||
        lorryNumber ||
        partyId ||
        billWeight !== '' ||
        billNumber ||
        transporter

      if (hasContent) {
        const currentData = {
          dispatch_date: dispatchDate,
          quality_id: qualityId,
          lorry_number: lorryNumber,
          bill_weight: billWeight,
          party_id: partyId,
          bill_number: billNumber,
          transporter,
          dispatch_bill_number: dispatchBillNumber,
          status,
          savedAt: new Date().toISOString(),
        }
        localStorage.setItem(LOCAL_STORAGE_DRAFT_KEY, JSON.stringify(currentData))
      }
    }, 30000)

    return () => clearInterval(interval)
  }, [
    isEdit,
    dispatchDate,
    qualityId,
    lorryNumber,
    billWeight,
    partyId,
    billNumber,
    transporter,
    dispatchBillNumber,
    status,
  ])

  // Restore draft handler
  const handleRestoreDraft = () => {
    if (restorableDraft) {
      if (restorableDraft.dispatch_date) setDispatchDate(restorableDraft.dispatch_date)
      if (restorableDraft.quality_id) setQualityId(restorableDraft.quality_id)
      if (restorableDraft.lorry_number) setLorryNumber(restorableDraft.lorry_number)
      if (restorableDraft.bill_weight !== undefined && !isNaN(Number(restorableDraft.bill_weight))) {
        setBillWeight(Number(restorableDraft.bill_weight))
      }
      if (restorableDraft.party_id) setPartyId(restorableDraft.party_id)
      if (restorableDraft.bill_number) setBillNumber(restorableDraft.bill_number)
      if (restorableDraft.transporter) setTransporter(restorableDraft.transporter)
      if (restorableDraft.dispatch_bill_number) setDispatchBillNumber(restorableDraft.dispatch_bill_number)
      if (restorableDraft.status) setStatus(restorableDraft.status)

      setShowRestoreBanner(false)
      toast.success('Draft restored successfully')
    }
  }

  const handleDismissDraft = () => {
    localStorage.removeItem(LOCAL_STORAGE_DRAFT_KEY)
    setShowRestoreBanner(false)
    setRestorableDraft(null)
  }

  // Clear form handler
  const handleClearForm = () => {
    setDispatchDate(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }))
    setQualityId('')
    setLorryNumber('')
    setBillWeight('')
    setPartyId('')
    setBillNumber('')
    setTransporter('')
    setDispatchBillNumber(nextSuggestedDB)
    setStatus('dispatched')
    setErrors({})
    touchedRef.current = new Set()
    localStorage.removeItem(LOCAL_STORAGE_DRAFT_KEY)
    setClearDialogOpen(false)
    toast.info('Form cleared')
  }

  // Submit handler
  const handleSubmit = async (targetStatus: DispatchStatus) => {
    setErrors({})

    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    if (dispatchDate > today || new Date(dispatchDate) > new Date(today)) {
      toast.error('Future dates are not allowed. Please select today or a past date.');
      return;
    }

    const payload = {
      dispatch_date: dispatchDate,
      quality_id: qualityId,
      lorry_number: lorryNumber.toUpperCase().trim(),
      bill_weight: billWeight === '' ? (NaN as any) : Number(Number(billWeight).toFixed(3)),
      party_id: partyId,
      bill_number: billNumber.trim(),
      transporter: transporter.trim(),
      dispatch_bill_number: dispatchBillNumber.trim() || (isEdit ? '' : nextSuggestedDB),
      status: targetStatus,
    }

    // Master Hub transporter for the picked name. A name that is not there cannot be linked, so stop
    // here instead of saving and leaving the old transporter in place.
    // null = own vehicle; undefined = leave the saved one alone.
    const keepSaved = unnamedTransporter && payload.transporter === NOT_AVAILABLE
    const transporterId = !payload.transporter
      ? null
      : masterTransporters.find((t) => t.name.trim().toLowerCase() === payload.transporter.toLowerCase())?.id
    if (transporterId === undefined && !keepSaved) {
      setErrors({ transporter: 'Not in Master Hub. Add it under Master Hub › Transporters, or pick one from the list.' })
      toast.error(`"${payload.transporter}" is not a Master Hub transporter.`)
      return
    }

    const validation = dispatchSchema.safeParse(payload)

    if (!validation.success) {
      const fieldErrors: Partial<Record<keyof DispatchFormData, string>> = {}
      validation.error.issues.forEach((issue) => {
        const field = issue.path[0] as keyof DispatchFormData
        if (field && !fieldErrors[field]) {
          fieldErrors[field] = issue.message
        }
      })
      setErrors(fieldErrors)
      toast.error('Please fix the highlighted errors in the form before submitting')
      return
    }

    try {
      if (isEdit && initialData) {
        const updated = await updateDispatch(initialData.id, { ...payload, transporterId })
        localStorage.removeItem(LOCAL_STORAGE_DRAFT_KEY)
        onSuccess?.(updated)
      } else {
        const created = await createDispatch({ ...payload, transporterId } as any)
        invalidateAutofill()
        localStorage.removeItem(LOCAL_STORAGE_DRAFT_KEY)
        onSuccess?.(created)
      }
    } catch {
      // Handled in hook
    }
  }

  const weightInKg = useMemo(() => {
    const w = typeof billWeight === 'number' ? billWeight : 0
    return Math.round(w * 1000)
  }, [billWeight])

  // Preview data object
  const previewData = {
    dispatch_date: dispatchDate,
    status,
    dispatch_bill_number: dispatchBillNumber,
    quality_id: qualityId,
    lorry_number: lorryNumber,
    bill_weight: billWeight,
    party_id: partyId,
    bill_number: billNumber,
    transporter: transporter || OWN_VEHICLE,
  }

  // No form, so no Save, until the lists are there. What was typed is kept, and is back after Retry.
  if (partiesFailed || gradesFailed || transportersFailed) {
    return (
      <ErrorState
        title="Could not load the lists for this form"
        error="Check the connection and try again. What you typed is kept."
        onRetry={() => {
          if (partiesFailed) void reloadParties()
          if (gradesFailed) void reloadGrades()
          if (transportersFailed) void reloadTransporters()
        }}
      />
    )
  }

  return (
    <div className="space-y-4">
      {/* Restore Draft Banner */}
      {showRestoreBanner && !isEdit && (
        <DraftNotice
          title="Unsaved Dispatch Draft Found"
          text="You have an unsaved dispatch entry from a previous session. Would you like to restore it?"
          restoreLabel="Restore Draft"
          discardLabel="Dismiss"
          onRestore={handleRestoreDraft}
          onDiscard={handleDismissDraft}
        />
      )}

      {/* Mobile Collapsible Preview Accordion (< 1024px) */}
      <div className={cn(card, 'overflow-hidden lg:hidden')}>
        <button
          type="button"
          aria-expanded={mobilePreviewOpen}
          onClick={() => setMobilePreviewOpen(!mobilePreviewOpen)}
          className="flex h-11 w-full cursor-pointer items-center justify-between px-4 text-sm font-semibold text-slate-900"
        >
          Dispatch Preview
          <span className="flex items-center gap-2 tabular-nums">
            {typeof billWeight === 'number' ? `${billWeight.toFixed(3)} MT` : '—'}
            <ChevronDown className={cn('h-4 w-4', mobilePreviewOpen && 'rotate-180')} aria-hidden="true" />
          </span>
        </button>

        {mobilePreviewOpen && (
          <div className="border-t border-slate-200">
            <DispatchPreviewPanel
              data={previewData}
              qualities={(qualityGrades || masterQualities || []) as any}
              parties={(parties || masterParties || []) as any}
            />
          </div>
        )}
      </div>

      {/* ─────────────────────────────────────────────────────────────
          TWO-COLUMN LAYOUT: Form Card (Left) + Sticky Preview (Right)
          ───────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4 items-start">
        {/* ─────────────────────────────────────────────────────────────
            LEFT COLUMN: FORM CARD
            ───────────────────────────────────────────────────────────── */}
        <div className={cn(card, 'space-y-4 p-4')}>
          <div className="space-y-4">
            {/* ─── 1. CONSIGNMENT ─── */}
            <FormSection variant="plain" title="Consignment">
              <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
                {/* Date Popover Picker */}
                <DispatchDatePicker
                  label={FIELD_LABELS.date}
                  required
                  value={dispatchDate}
                  onChange={(d) => {
                    setDispatchDate(d)
                    if (errors.dispatch_date) setErrors((prev) => ({ ...prev, dispatch_date: undefined }))
                  }}
                  error={errors.dispatch_date}
                />

                {/* Party Name Select */}
                <Field
                  label={FIELD_LABELS.partyName}
                  htmlFor="dispatch-party"
                  required
                >
                  <SearchableSelect
                    id="dispatch-party"
                    options={partyOptions}
                    value={partyId}
                    onChange={(val) => {
                      setPartyId(val)
                      if (errors.party_id) setErrors((prev) => ({ ...prev, party_id: undefined }))
                    }}
                    placeholder="Select party / buyer..."
                    searchPlaceholder="Search party name or code..."
                    error={errors.party_id}
                  />
                </Field>

                {/* Lorry No Select / Free Text */}
                <Field
                  label={FIELD_LABELS.lorryNo}
                  htmlFor="dispatch-lorry"
                  required
                >
                  <SearchableSelect
                    id="dispatch-lorry"
                    options={vehicleOptions}
                    value={lorryNumber}
                    onChange={(val) => {
                      setLorryNumber(val.toUpperCase())
                      if (errors.lorry_number) setErrors((prev) => ({ ...prev, lorry_number: undefined }))
                    }}
                    placeholder="MH 12 EW 4171..."
                    searchPlaceholder="Search / type lorry plate..."
                    allowCustom={true}
                    error={errors.lorry_number}
                  />
                  {isCustomLorry && (
                    <FieldHint className="flex items-center gap-1 text-amber-800">
                      <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Custom vehicle — not found in master database</span>
                    </FieldHint>
                  )}
                </Field>

                {/* Quality Select */}
                <Field
                  label={FIELD_LABELS.quality}
                  htmlFor="dispatch-quality"
                  required
                >
                  <SearchableSelect
                    id="dispatch-quality"
                    options={qualityOptions}
                    value={qualityId}
                    onChange={(val) => {
                      touchedRef.current.add('quality')
                      setQualityId(val)
                      if (errors.quality_id) setErrors((prev) => ({ ...prev, quality_id: undefined }))
                    }}
                    placeholder="Select scrap grade..."
                    searchPlaceholder="Search quality grades..."
                    error={errors.quality_id}
                  />
                </Field>
              </div>
            </FormSection>

            {/* ─── 2. WEIGHTS ─── */}
            <FormSection variant="plain" title="Weights">
              <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
                {/* Bill Weight (MT) */}
                <Field
                  label={FIELD_LABELS.billWeight}
                  htmlFor="dispatch-weight"
                  required
                  error={errors.bill_weight}
                >

                  <div
                    className={cn(
                      'flex items-center border rounded-lg overflow-hidden transition-colors bg-white',
                      errors.bill_weight
                        ? 'border-red-500'
                        : 'border-slate-300 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25'
                    )}
                  >
                    <input
                      id="dispatch-weight"
                      type="number"
                      step="0.001"
                      min="0"
                      value={billWeight}
                      onChange={(e) => {
                        const val = e.target.value === '' ? '' : parseFloat(e.target.value)
                        setBillWeight(val)
                        if (errors.bill_weight) setErrors((prev) => ({ ...prev, bill_weight: undefined }))
                      }}
                      className="min-w-0 flex-1 h-11 md:h-10 px-2.5 text-right text-sm text-slate-900 border-none outline-none tabular-nums bg-transparent placeholder:text-slate-400"
                    />
                    <div className="px-3 h-11 md:h-10 bg-slate-100 border-l border-slate-200 text-sm text-slate-700 flex items-center shrink-0">
                      MT
                    </div>
                  </div>

                  <FieldHint className="tabular-nums">{weightInKg > 0 ? `= ${weightInKg.toLocaleString('en-IN')} kg` : 'Up to 3 decimal places.'}</FieldHint>
                </Field>
              </div>
            </FormSection>

            {/* ─── 3. BILL AND DELIVERY ─── */}
            <FormSection variant="plain" title="Bill and delivery">
              <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
                {/* Transporter */}
                <Field
                  label={FIELD_LABELS.transporter}
                  htmlFor="dispatch-transporter"
                >
                  <SearchableSelect
                    id="dispatch-transporter"
                    options={transporterOptions}
                    value={transporter}
                    onChange={(val) => {
                      touchedRef.current.add('transporter')
                      setTransporter(val)
                      if (errors.transporter) setErrors((prev) => ({ ...prev, transporter: undefined }))
                    }}
                    placeholder="Select transporter"
                    searchPlaceholder="Search / enter transporter..."
                    allowCustom={true}
                    error={errors.transporter}
                  />
                </Field>

                {/* Purchase ref. (purchase_bill_no) */}
                <Field
                  label={FIELD_LABELS.purchaseRef}
                  htmlFor="dispatch-purchase-ref"
                  help="Optional."
                >

                  <input
                    id="dispatch-purchase-ref"
                    type="text"
                    value={billNumber}
                    onChange={(e) => setBillNumber(e.target.value)}
                    className={input(false, 'font-id')}
                  />
                </Field>

                {/* Dispatch Bill Number */}
                <Field
                  label={FIELD_LABELS.dispatchBillNo}
                  htmlFor="dispatch-bill-no"
                  required
                  error={errors.dispatch_bill_number}
                >

                  <input
                    id="dispatch-bill-no"
                    type="text"
                    value={dispatchBillNumber}
                    onChange={(e) => {
                      setDispatchBillNumber(e.target.value.toUpperCase())
                      if (errors.dispatch_bill_number) {
                        setErrors((prev) => ({ ...prev, dispatch_bill_number: undefined }))
                      }
                    }}
                    className={input(!!errors.dispatch_bill_number, 'font-id')}
                  />

                  {/* Suggestion Hint below */}
                  <FieldHint className="flex items-center gap-1">
                    <span>Next: <strong className="font-id">{nextSuggestedDB}</strong></span>
                    {dispatchBillNumber !== nextSuggestedDB && (
                      <button
                        type="button"
                        onClick={() => setDispatchBillNumber(nextSuggestedDB)}
                        className="-my-3 ml-1 inline-flex h-11 cursor-pointer items-center font-medium text-primary hover:underline md:my-0 md:h-auto"
                      >
                        Use this
                      </button>
                    )}
                  </FieldHint>
                </Field>

                {/* Status: a full row, so its three choices fit */}
                <DispatchStatusControl
                  value={status}
                  onChange={setStatus}
                  disabled={isSaving}
                  className="sm:col-span-2"
                />
              </div>
            </FormSection>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4">
            {!isEdit && (
              <button type="button" onClick={() => setClearDialogOpen(true)} disabled={isSaving} className={button('outline', 'mr-auto')}>Clear</button>
            )}
            {isEdit && onCancel && (
              <button type="button" onClick={onCancel} disabled={isSaving} className={button()}>Cancel</button>
            )}
            <button type="button" onClick={() => handleSubmit('draft')} disabled={isSaving} className={button()}>
              {isSaving ? 'Saving...' : 'Save Draft'}
            </button>
            <button type="button" onClick={() => handleSubmit(isEdit ? status : 'dispatched')} disabled={isSaving} className={button('main')}>
              {isSaving ? 'Saving...' : isEdit ? 'Update Dispatch' : 'Save Dispatch'}
            </button>
          </div>
        </div>

        {/* ─────────────────────────────────────────────────────────────
            RIGHT COLUMN: STICKY DISPATCH PREVIEW PANEL (Desktop)
            ───────────────────────────────────────────────────────────── */}
        <div className={cn(card, 'sticky top-4 hidden overflow-hidden lg:block')}>
          <DispatchPreviewPanel
            data={previewData}
            qualities={(qualityGrades || masterQualities || []) as any}
              parties={(parties || masterParties || []) as any}
          />
        </div>
      </div>

      <ConfirmDialog
        open={clearDialogOpen}
        title="Clear all fields?"
        message="This will reset all dispatch form inputs and discard unsaved draft changes."
        cancelLabel="No, Keep"
        confirmLabel="Yes, Clear All"
        onConfirm={handleClearForm}
        onCancel={() => setClearDialogOpen(false)}
      />
    </div>
  )
}

export default DispatchEntryForm
