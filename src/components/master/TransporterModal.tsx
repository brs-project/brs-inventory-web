import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Loader2 } from 'lucide-react'
import { ActiveSwitch } from '@components/ui/ActiveSwitch'
import { Dialog } from '@components/ui/Dialog'
import { Facts } from '@components/ui/Facts'
import { Field } from '@components/ui/Field'
import { StatusDot } from '@components/ui/StatusDot'
import { button, input } from '@components/ui/styles'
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
  readOnly?: boolean
}



export function TransporterModal({ open, onClose, transporter, onSave, readOnly = false }: TransporterModalProps) {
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
    formState: { errors, isDirty },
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

  if (readOnly && transporter) {
    return (
      <Dialog open title={transporter.name} description={'Transporter'} onClose={onClose} footer={<button type="button" onClick={onClose} className={button()}>Close</button>}>
        <Facts items={[
          ['Contact', transporter.contact_person || '—'],
          ['Phone', transporter.phone || '—'],
          ['City', transporter.city || '—'],
          ['State', transporter.state || '—'],
          ['GSTIN', transporter.gstin || '—'],
          ['Status', <StatusDot key="status" active={transporter.is_active} />],
        ]} />
      </Dialog>
    )
  }

  return (
    <Dialog
      open
      title={isEditing ? 'Edit transporter' : 'Add transporter'}
      dirty={isDirty}
      busy={isSubmitting}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={button()}>Cancel</button>
          <button type="submit" form="transporter-form" disabled={isSubmitting} className={button('main')}>
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {isSubmitting ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="transporter-form" onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Field label="Name" htmlFor="tr-name" required error={errors.name?.message}>
          <input id="tr-name" type="text" autoComplete="off" aria-invalid={!!errors.name} {...register('name')} className={input(!!errors.name)} />
        </Field>
        <Field label="Contact person" htmlFor="tr-contact">
          <input id="tr-contact" type="text" autoComplete="off" {...register('contact_person')} className={input()} />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Phone" htmlFor="tr-phone" error={errors.phone?.message}>
            <input id="tr-phone" type="tel" inputMode="numeric" maxLength={10} autoComplete="off" aria-invalid={!!errors.phone} {...phoneReg} className={input(!!errors.phone, 'tabular-nums')} />
          </Field>
          <Field label="City" htmlFor="tr-city">
            <input id="tr-city" type="text" autoComplete="off" {...register('city')} className={input()} />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="State" htmlFor="tr-state" required error={errors.state?.message}>
            <StateCombobox
              id="tr-state"
              value={stateValue}
              invalid={!!errors.state}
              onChange={(name) => {
                setValue('state', name, { shouldDirty: true, shouldValidate: true })
                // The GSTIN prefix check depends on the state.
                if (getValues('gstin')) void trigger('gstin')
              }}
            />
          </Field>
          <Field label="GSTIN (optional)" htmlFor="tr-gstin" error={errors.gstin?.message}>
            <input id="tr-gstin" type="text" maxLength={15} autoComplete="off" autoCapitalize="characters" aria-invalid={!!errors.gstin} {...gstinReg} className={input(!!errors.gstin, 'font-id uppercase')} />
          </Field>
        </div>
        <ActiveSwitch label="Active" hint="Available for dispatch" {...register('is_active')} />
      </form>
    </Dialog>
  )
}

export default TransporterModal
export { TransporterModal as TransporterFormModal }
