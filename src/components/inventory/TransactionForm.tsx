import { toast } from 'sonner'
import { useState, useMemo, useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { format } from 'date-fns'
import { Sparkles, Trash2, RotateCcw } from 'lucide-react'
import { PartyFormModal } from '@components/master/PartyFormModal'
import { QualityFormModal } from '@components/master/QualityFormModal'
import { useParties, useQualities, useVehicles } from '@hooks/useMasterData'
import { ErrorState } from '@components/ui/ErrorState'
import { useInventory, type TransactionInput } from '@hooks/useInventory'
import type { Party, Quality } from '@types'

import { TransactionFormLayout } from './transaction-form/TransactionFormLayout'
import { BasicInfoSection } from './transaction-form/sections/BasicInfoSection'
import { TransactionPreview } from './transaction-form/preview/TransactionPreview'
import { FormActions } from './transaction-form/FormActions'

/** Only what the database stores. Remarks, godown and outward details have no column, so they are not asked for. */
export const transactionFormSchema = z.object({
  transaction_date: z.date({
    error: 'Date is required',
  }).refine((date) => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const dStr = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    return dStr <= today;
  }, {
    message: 'Future dates are not allowed. Please select today or a past date.',
  }),
  party_id: z.string().min(1, 'From Party is required'),
  quality_id: z.string().min(1, 'Quality grade is required'),
  vehicle_in_id: z.string().optional(),
  bill_number: z.string().optional(),
  inward_weight: z.number().min(0, 'Inward weight must be positive').optional(),
  status: z.enum(['draft', 'completed']),
})

export type TransactionFormData = z.infer<typeof transactionFormSchema>

/** Adds the fields with no database column. Only the unused godown, outward and remarks sections still refer to them. */
export type TransactionFormDataWithUnstored = TransactionFormData & {
  godown_id?: string
  godown_weight?: number
  vehicle_out_id?: string
  outward_weight?: number
  remarks?: string
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const DRAFT_STORAGE_KEY = 'inventory_transaction_form_draft_v1'

export interface TransactionFormProps {
  onSuccess?: (billNumber: string) => void
  initialValues?: Partial<TransactionFormData>
  transactionId?: string
  isEditing?: boolean
}

export function TransactionForm({
  onSuccess,
  initialValues,
  transactionId,
  isEditing = false,
}: TransactionFormProps) {
  const { parties, createParty, getNextPartyCode, loadFailed: partiesFailed, refetch: reloadParties } = useParties()
  const { qualities, createQuality, getNextQualityCode, loadFailed: gradesFailed, refetch: reloadGrades } = useQualities()
  const { vehicles } = useVehicles()
  const { createTransaction, updateTransaction, isSaving, getNextBillNumber } = useInventory()

  // Auto-Save Draft state
  const [hasDraftAvailable, setHasDraftAvailable] = useState(false)
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null)

  // Quick Master Modals state
  const [partyModalOpen, setPartyModalOpen] = useState(false)
  const [qualityModalOpen, setQualityModalOpen] = useState(false)

  // Mobile preview collapse state
  const [isMobilePreviewOpen, setIsMobilePreviewOpen] = useState(false)

  const {
    register,
    handleSubmit,
    control,
    watch,
    setValue,
    reset,
    getValues,
    formState: { errors },
  } = useForm<TransactionFormData>({
    resolver: zodResolver(transactionFormSchema),
    defaultValues: {
      transaction_date: initialValues?.transaction_date || new Date(),
      party_id: initialValues?.party_id || '',
      quality_id: initialValues?.quality_id || '',
      vehicle_in_id: initialValues?.vehicle_in_id || '',
      bill_number: initialValues?.bill_number || (isEditing ? '' : getNextBillNumber()),
      inward_weight: initialValues?.inward_weight ?? 0,
      status: initialValues?.status || 'completed',
    },
  })

  // Check for saved draft on mount (only for new entries)
  useEffect(() => {
    if (!isEditing && !initialValues) {
      try {
        const saved = localStorage.getItem(DRAFT_STORAGE_KEY)
        if (saved) {
          const parsed = JSON.parse(saved)
          if (parsed && (parsed.party_id || parsed.inward_weight > 0)) {
            setHasDraftAvailable(true)
            setDraftSavedAt(
              parsed.savedAt
                ? format(new Date(parsed.savedAt), 'dd/MM/yyyy HH:mm')
                : 'Recently'
            )
          }
        }
      } catch {
        // Ignore JSON error
      }
    }
  }, [isEditing, initialValues])

  // Periodic Auto-save draft every 30 seconds
  useEffect(() => {
    if (isEditing) return

    const interval = setInterval(() => {
      const vals = getValues()
      if (vals.party_id || vals.quality_id || vals.inward_weight) {
        try {
          const draftPayload = {
            ...vals,
            transaction_date: vals.transaction_date
              ? vals.transaction_date.toISOString()
              : new Date().toISOString(),
            savedAt: new Date().toISOString(),
          }
          localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftPayload))
        } catch {
          // Ignore write error
        }
      }
    }, 30000)

    return () => clearInterval(interval)
  }, [isEditing, getValues])

  // Resume Draft Handler
  const handleResumeDraft = () => {
    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        reset({
          ...parsed,
          transaction_date: parsed.transaction_date
            ? new Date(parsed.transaction_date)
            : new Date(),
        })
        setHasDraftAvailable(false)
      }
    } catch {
      setHasDraftAvailable(false)
    }
  }

  // Discard Draft Handler
  const handleDiscardDraft = () => {
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY)
    } catch {
      // Ignore
    }
    setHasDraftAvailable(false)
  }

  // Synchronize reset when initialValues changes
  useEffect(() => {
    if (initialValues) {
      reset({
        transaction_date: initialValues.transaction_date || new Date(),
        party_id: initialValues.party_id || '',
        quality_id: initialValues.quality_id || '',
        vehicle_in_id: initialValues.vehicle_in_id || '',
        bill_number: initialValues.bill_number || '',
        inward_weight: initialValues.inward_weight ?? 0,
        status: initialValues.status || 'completed',
      })
    }
  }, [initialValues, reset])

  // Watch fields for live real-time preview
  const watchedDate = watch('transaction_date')
  const watchedPartyId = watch('party_id')
  const watchedQualityId = watch('quality_id')
  const watchedBillNumber = watch('bill_number')
  const watchedVehicleInId = watch('vehicle_in_id')
  const watchedInward = watch('inward_weight')
  const watchedStatus = watch('status')

  const inwardNum = Number(watchedInward) || 0

  // Dropdown Options mapping
  const partyOptions = useMemo(() => {
    return parties
      .filter((p) => p.is_active && p.id)
      .map((p) => ({
        value: p.id, // Strictly Supabase UUID, not party.code or party.name
        label: p.party_name || p.name,
        sublabel: p.party_code || p.code,
        badge: p.city || 'Active',
      }))
  }, [parties])

  const qualityOptions = useMemo(() => {
    return qualities
      .filter((q) => q.is_active && q.id)
      .map((q) => ({
        value: q.id, // Strictly Supabase UUID from quality_grades, not grade.name
        label: q.quality_name || q.name,
        sublabel: q.quality_code || q.hsn_code,
        badge: q.category || 'Grade',
      }))
  }, [qualities])

  const vehicleOptions = useMemo(() => {
    return vehicles
      .filter((v) => v.is_active)
      .map((v) => ({
        value: v.lorry_number,
        label: v.lorry_number,
        sublabel: v.owner_name || undefined,
        badge: v.vehicle_type || undefined,
      }))
  }, [vehicles])

  // Submit handler
  const handleFormSubmit = async (data: TransactionFormData) => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const transDateStr = data.transaction_date instanceof Date
      ? data.transaction_date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      : new Date(data.transaction_date).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    if (transDateStr > today) {
      toast.error('Future dates are not allowed. Please select today or a past date.');
      return;
    }
    const partyId = (data.party_id || '').trim()
    const qualityGradeId = (data.quality_id || '').trim()
    const weightMt = Number(data.inward_weight)

    // Check all required fields (party_id, quality_grade_id, weight_mt) before submitting
    if (!partyId) {
      toast.error('From Party is required.')
      return
    }
    if (!UUID_REGEX.test(partyId)) {
      toast.error(`Invalid Party ID ('${partyId}'). Must be a valid UUID.`)
      return
    }

    if (!qualityGradeId) {
      toast.error('Quality Grade is required.')
      return
    }
    if (!UUID_REGEX.test(qualityGradeId)) {
      toast.error(`Invalid Quality Grade ID ('${qualityGradeId}'). Must be a valid UUID.`)
      return
    }

    if (!weightMt || isNaN(weightMt) || weightMt <= 0) {
      toast.error('Inward Weight (MT) is required and must be greater than 0.')
      return
    }

    const input: TransactionInput = {
      ...data,
      party_id: partyId,
      quality_id: qualityGradeId,
      qualityGradeId: qualityGradeId,
      // An edited entry keeps having no number until someone types one.
      bill_number: data.bill_number?.trim() || (isEditing ? undefined : getNextBillNumber()),
      inward_weight: weightMt,
      weightMt: weightMt,
    }

    console.log('[AddTransaction / TransactionForm] Exact form submission payload:', input)

    // Clear auto-saved draft upon submission
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY)
      setHasDraftAvailable(false)
    } catch {
      // Ignore
    }

    try {
      if (transactionId || isEditing) {
        const targetId = transactionId || data.bill_number || ''
        const updated = await updateTransaction(targetId, input)
        onSuccess?.(updated.bill_number || '')
      } else {
        const created = await createTransaction(input)
        onSuccess?.(created.bill_number || '')
      }
    } catch (err) {
      console.error('[AddTransaction / TransactionForm] Error submitting transaction:', err) // useInventory has already shown the reason
    }
  }

  // Clear Form handler
  const handleClearForm = () => {
    reset({
      transaction_date: new Date(),
      party_id: '',
      quality_id: '',
      vehicle_in_id: '',
      bill_number: getNextBillNumber(),
      inward_weight: 0,
      status: 'completed',
    })
  }

  // Quick save triggers
  const handleSaveAsDraft = () => {
    setValue('status', 'draft', { shouldValidate: true })
    handleSubmit(handleFormSubmit)()
  }

  const handleSaveAsCompleted = () => {
    setValue('status', 'completed', { shouldValidate: true })
    handleSubmit(handleFormSubmit)()
  }

  // No form, so no Save, until the lists are there. What was typed is kept, and is back after Retry.
  if (partiesFailed || gradesFailed) {
    return (
      <ErrorState
        title="Could not load the lists for this form"
        error="Check the connection and try again. What you typed is kept."
        onRetry={() => {
          if (partiesFailed) void reloadParties()
          if (gradesFailed) void reloadGrades()
        }}
      />
    )
  }

  return (
    <div className="space-y-4">
      {/* Draft Recovery Banner */}
      {hasDraftAvailable && (
        <div className="p-3.5 sm:p-4 rounded-xl bg-amber-50/90 border border-amber-200/90 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in duration-150 select-none">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-amber-100 text-amber-700 shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-amber-950">
                You have an unsaved draft from {draftSavedAt}
              </p>
              <p className="text-[11px] text-amber-700">
                Resume from previous state or discard to start clean.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            <button
              type="button"
              onClick={handleDiscardDraft}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 text-amber-800 hover:bg-amber-100 text-xs font-semibold transition cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Discard</span>
            </button>
            <button
              type="button"
              onClick={handleResumeDraft}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white text-xs font-semibold transition shadow-2xs cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Resume Draft</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Two-Column Layout */}
      <form onSubmit={handleSubmit(handleFormSubmit)}>
        <TransactionFormLayout
          formContent={
            <>
              <BasicInfoSection
                control={control}
                register={register}
                setValue={setValue}
                errors={errors}
                watchedDate={watchedDate}
                watchedStatus={watchedStatus}
                partyOptions={partyOptions}
                qualityOptions={qualityOptions}
                vehicleOptions={vehicleOptions}
                isSaving={isSaving}
                isEditing={isEditing}
                onOpenPartyModal={() => setPartyModalOpen(true)}
                onOpenQualityModal={() => setQualityModalOpen(true)}
              />

              {/* Bottom Action Buttons */}
              <FormActions
                isSaving={isSaving}
                isEditing={isEditing}
                onClear={isEditing ? undefined : handleClearForm}
                onSaveDraft={handleSaveAsDraft}
                onSaveCompleted={handleSaveAsCompleted}
              />
            </>
          }
          previewContent={
            <TransactionPreview
              date={watchedDate}
              billNumber={watchedBillNumber}
              status={watchedStatus}
              partyId={watchedPartyId}
              qualityId={watchedQualityId}
              vehicleInId={watchedVehicleInId}
              inwardWeight={inwardNum}
              parties={parties}
              qualities={qualities}
              isMobileOpen={isMobilePreviewOpen}
              onToggleMobile={() => setIsMobilePreviewOpen(!isMobilePreviewOpen)}
            />
          }
        />
      </form>

      {/* Quick Master Registration Modals */}
      <PartyFormModal
        open={partyModalOpen}
        onClose={() => setPartyModalOpen(false)}
        onSave={async (data: Omit<Party, 'id' | 'created_at'>) => {
          const newParty = await createParty(data)
          setValue('party_id', newParty.id, { shouldValidate: true })
        }}
        nextCode={getNextPartyCode()}
      />

      <QualityFormModal
        open={qualityModalOpen}
        onClose={() => setQualityModalOpen(false)}
        onSave={async (data: Omit<Quality, 'id' | 'created_at'>) => {
          const newQuality = await createQuality(data)
          setValue('quality_id', newQuality.id, { shouldValidate: true })
        }}
        nextCode={getNextQualityCode()}
      />
    </div>
  )
}

export default TransactionForm
