import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { X, Loader2 } from 'lucide-react'
import { cn } from '@lib/utils'
import { GSTIN_PATTERN, findStateByName } from '@lib/indianStates'
import type { Transporter } from '@types'
import type { CreateTransporterInput } from '@/services/transporterService'
import { StateCombobox } from './StateCombobox'

const transporterSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter a name').max(255, 'Maximum 255 characters'),
    contact_person: z.string(),
    phone: z.string().refine((v) => v === '' || /^[0-9]{10}$/.test(v), 'Enter a 10-digit phone number'),
    city: z.string(),
    state: z.string().min(1, 'Select a state'),
    gstin: z.string(),
    is_active: z.boolean(),
  })
  .superRefine((d, ctx) => {
    if (!d.gstin) return
    if (!GSTIN_PATTERN.test(d.gstin)) {
      ctx.addIssue({ code: 'custom', path: ['gstin'], message: 'Enter a valid 15-character GSTIN' })
      return
    }
    const st = findStateByName(d.state)
    if (st && d.gstin.slice(0, 2) !== st.code) {
      ctx.addIssue({ code: 'custom', path: ['gstin'], message: "GSTIN doesn't match selected state" })
    }
  })

type TransporterFormData = z.infer<typeof transporterSchema>

const EMPTY: TransporterFormData = {
  name: '',
  contact_person: '',
  phone: '',
  city: '',
  state: '',
  gstin: '',
  is_active: true,
}

export interface TransporterModalProps {
  open: boolean
  onClose: () => void
  transporter?: Transporter | null
  onSave: (data: CreateTransporterInput) => Promise<void>
}

const inputClass = (invalid: boolean) =>
  cn(
    'w-full h-9 px-3 text-sm text-zinc-900 placeholder:text-zinc-400 bg-white border rounded-md transition-colors focus:outline-none focus-visible:ring-2',
    invalid
      ? 'border-red-500 focus-visible:ring-red-500/20'
      : 'border-zinc-300 hover:border-zinc-400 focus:border-indigo-600 focus-visible:ring-indigo-600/20'
  )

const labelClass = 'block text-sm font-medium text-zinc-800 mb-1'
const errorClass = 'mt-1 text-xs text-red-600'

export function TransporterModal({ open, onClose, transporter, onSave }: TransporterModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isEditing = Boolean(transporter)

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    setError,
    setFocus,
    trigger,
    watch,
    getValues,
    formState: { errors },
  } = useForm<TransporterFormData>({
    resolver: zodResolver(transporterSchema),
    mode: 'onBlur',
    defaultValues: EMPTY,
  })

  const stateValue = watch('state')

  useEffect(() => {
    if (!open) return
    reset(
      transporter
        ? {
            name: transporter.name || '',
            contact_person: transporter.contact_person || '',
            phone: transporter.phone || '',
            city: transporter.city || '',
            state: transporter.state || '',
            gstin: transporter.gstin || '',
            is_active: transporter.is_active ?? true,
          }
        : EMPTY
    )
    // Older records have no state: flag it as required straight away.
    if (transporter && !transporter.state) {
      setError('state', { type: 'required', message: 'Select a state' })
    }
    const frame = requestAnimationFrame(() => setFocus('name'))
    return () => cancelAnimationFrame(frame)
  }, [open, transporter, reset, setError, setFocus])

  if (!open) return null

  const onSubmit = async (data: TransporterFormData) => {
    setIsSubmitting(true)
    try {
      const st = findStateByName(data.state)
      await onSave({
        name: data.name.trim(),
        contact_person: data.contact_person.trim() || null,
        phone: data.phone || null,
        city: data.city.trim() || null,
        state: st?.name ?? data.state,
        state_code: st?.code ?? null,
        gstin: data.gstin || null,
        is_active: data.is_active,
      })
      onClose()
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      if (/gstin/i.test(msg)) setError('gstin', { type: 'server', message: msg })
      // Other errors are already reported by the parent.
    } finally {
      setIsSubmitting(false)
    }
  }

  const phoneReg = register('phone', {
    onChange: (e) => {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10)
    },
  })
  const gstinReg = register('gstin', {
    onChange: (e) => {
      e.target.value = e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15)
    },
  })

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
      }}
    >
      <div className="fixed inset-0 bg-zinc-900/40" onClick={onClose} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="transporter-modal-title"
        className="relative z-50 my-auto w-full max-w-lg rounded-md border border-zinc-200 bg-white shadow-xl"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-200">
          <h2 id="transporter-modal-title" className="text-base font-semibold text-zinc-900">
            {isEditing ? 'Edit Transporter' : 'Add Transporter'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="px-6 py-5 space-y-4">
          <div>
            <label htmlFor="tr-name" className={labelClass}>
              Name <span className="text-red-600">*</span>
            </label>
            <input
              id="tr-name"
              type="text"
              autoComplete="off"
              placeholder="Balaji Freight Movers"
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? 'tr-name-err' : undefined}
              {...register('name')}
              className={inputClass(!!errors.name)}
            />
            {errors.name && (
              <p id="tr-name-err" className={errorClass}>
                {errors.name.message}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="tr-contact" className={labelClass}>
              Contact person
            </label>
            <input
              id="tr-contact"
              type="text"
              autoComplete="off"
              placeholder="Balaji Shinde"
              {...register('contact_person')}
              className={inputClass(false)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tr-phone" className={labelClass}>
                Phone
              </label>
              <input
                id="tr-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                autoComplete="off"
                placeholder="98765 43210"
                aria-invalid={!!errors.phone}
                aria-describedby={errors.phone ? 'tr-phone-err' : undefined}
                {...phoneReg}
                className={inputClass(!!errors.phone)}
              />
              {errors.phone && (
                <p id="tr-phone-err" className={errorClass}>
                  {errors.phone.message}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="tr-city" className={labelClass}>
                City
              </label>
              <input
                id="tr-city"
                type="text"
                autoComplete="off"
                placeholder="Pune"
                {...register('city')}
                className={inputClass(false)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tr-state" className={labelClass}>
                State <span className="text-red-600">*</span>
              </label>
              <StateCombobox
                id="tr-state"
                value={stateValue}
                invalid={!!errors.state}
                describedBy={errors.state ? 'tr-state-err' : undefined}
                onChange={(name) => {
                  setValue('state', name, { shouldDirty: true, shouldValidate: true })
                  // The GSTIN prefix check depends on the state.
                  if (getValues('gstin')) void trigger('gstin')
                }}
              />
              {errors.state && (
                <p id="tr-state-err" className={errorClass}>
                  {errors.state.message}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="tr-gstin" className={labelClass}>
                GSTIN (optional)
              </label>
              <input
                id="tr-gstin"
                type="text"
                maxLength={15}
                autoComplete="off"
                autoCapitalize="characters"
                placeholder="27ABCDE1234F1Z5"
                aria-invalid={!!errors.gstin}
                aria-describedby={errors.gstin ? 'tr-gstin-err' : undefined}
                {...gstinReg}
                className={cn(inputClass(!!errors.gstin), 'uppercase')}
              />
              {errors.gstin && (
                <p id="tr-gstin-err" className={errorClass}>
                  {errors.gstin.message}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-md border border-zinc-200 px-3 py-2.5">
            <div>
              <span className="block text-sm font-medium text-zinc-800">Active</span>
              <span className="block text-xs text-zinc-500">Available for dispatch</span>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" {...register('is_active')} className="sr-only peer" aria-label="Active" />
              <div className="h-5 w-9 rounded-md bg-zinc-300 transition-colors peer-checked:bg-indigo-600 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-600/40 peer-focus-visible:ring-offset-1 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:h-4 after:w-4 after:rounded-[3px] after:bg-white after:transition-transform peer-checked:after:translate-x-4" />
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-4 border-t border-zinc-200">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="h-9 px-4 rounded-md border border-zinc-300 bg-white text-sm font-medium text-zinc-700 hover:bg-zinc-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/40 disabled:opacity-60 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="h-9 px-5 rounded-md bg-indigo-600 text-sm font-medium text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:opacity-70 inline-flex items-center gap-2 cursor-pointer"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isSubmitting ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default TransporterModal
export { TransporterModal as TransporterFormModal }
