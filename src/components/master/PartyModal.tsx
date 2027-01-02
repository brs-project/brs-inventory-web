import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Loader2 } from 'lucide-react'
import { Dialog } from '@components/ui/Dialog'
import { ActiveSwitch } from '@components/ui/ActiveSwitch'
import { Field } from '@components/ui/Field'
import { button, choice, choices, input } from '@components/ui/styles'
import { cn } from '@lib/utils'
import type { Party } from '@types'

const INDIAN_STATES = [
  'Andhra Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Tamil Nadu',
  'Telangana',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
]

const partySchema = z.object({
  party_code: z
    .string()
    .min(1, 'Party code is required')
    .max(20, 'Maximum 20 characters'),
  party_name: z
    .string()
    .min(2, 'Party name must be at least 2 characters')
    .max(255, 'Maximum 255 characters'),
  party_type: z.enum(['BUYER', 'SELLER', 'BOTH']),
  contact_person: z.string().optional(),
  phone: z
    .string()
    .refine(
      (val) => !val || /^[0-9]{10}$/.test(val.trim()),
      'Phone must be exactly 10 digits'
    )
    .optional(),
  gst_number: z
    .string()
    .refine(
      (val) =>
        !val ||
        /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(
          val.trim().toUpperCase()
        ),
      'Invalid GSTIN format (e.g. 27AABCU9603R1ZX)'
    )
    .optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  address: z.string().optional(),
  is_active: z.boolean(),
})

type PartyFormData = z.infer<typeof partySchema>

export interface PartyModalProps {
  open: boolean
  onClose: () => void
  party?: Party | null
  onSave: (data: Omit<Party, 'id' | 'created_at'> & { types: ('BUYER' | 'SELLER')[] }) => Promise<void>
  nextCode?: string
}

export function PartyModal({
  open,
  onClose,
  party,
  onSave,
  nextCode = 'C-1',
}: PartyModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isEditing = Boolean(party)

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isDirty },
  } = useForm<PartyFormData>({
    resolver: zodResolver(partySchema),
    defaultValues: {
      party_code: nextCode,
      party_name: '',
      party_type: 'BUYER',
      contact_person: '',
      phone: '',
      gst_number: '',
      city: '',
      state: 'Maharashtra',
      address: '',
      is_active: true,
    },
  })

  const selectedType = watch('party_type')

  // Determine initial party type from party.types
  const getInitialPartyType = (p?: Party | null): 'BUYER' | 'SELLER' | 'BOTH' => {
    if (!p) return 'BUYER'
    const types = (p as any).types || []
    const isBuyer = types.includes('BUYER')
    const isSeller = types.includes('SELLER')
    if (isBuyer && isSeller) return 'BOTH'
    if (isSeller) return 'SELLER'
    return 'BUYER'
  }

  useEffect(() => {
    if (open) {
      if (party) {
        reset({
          party_code: party.party_code || (party as any).code || '',
          party_name: party.party_name || (party as any).name || '',
          party_type: getInitialPartyType(party),
          contact_person: party.contact_person || (party as any).contactPerson || '',
          phone: party.phone || (party as any).phoneNumber || '',
          gst_number: party.gst_number || (party as any).gstin || '',
          city: party.city || '',
          state: party.state || 'Maharashtra',
          address: party.address || '',
          is_active: party.is_active !== undefined ? party.is_active : true,
        })
      } else {
        reset({
          party_code: nextCode,
          party_name: '',
          party_type: 'BUYER',
          contact_person: '',
          phone: '',
          gst_number: '',
          city: '',
          state: 'Maharashtra',
          address: '',
          is_active: true,
        })
      }
    }
  }, [open, party, nextCode, reset])

  if (!open) return null

  const onSubmit = async (data: PartyFormData) => {
    setIsSubmitting(true)
    try {
      const types: ('BUYER' | 'SELLER')[] =
        data.party_type === 'BOTH'
          ? ['BUYER', 'SELLER']
          : data.party_type === 'SELLER'
          ? ['SELLER']
          : ['BUYER']

      await onSave({
        ...data,
        party_code: data.party_code.toUpperCase().trim(),
        party_name: data.party_name.trim(),
        gst_number: data.gst_number ? data.gst_number.toUpperCase().trim() : undefined,
        types,
      })
      onClose()
    } catch {
      // Error handled by caller
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog
      open
      wide
      title={isEditing ? 'Edit party' : 'Add party'}
      dirty={isDirty}
      busy={isSubmitting}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={button()}>Cancel</button>
          <button type="submit" form="party-form" disabled={isSubmitting} className={button('main')}>
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {isSubmitting ? 'Saving...' : isEditing ? 'Update Party' : 'Save Party'}
          </button>
        </>
      }
    >
      <form id="party-form" onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Party Code" htmlFor="party-code" required error={errors.party_code?.message}>
            <input id="party-code" type="text" {...register('party_code')} onChange={(e) => setValue('party_code', e.target.value.toUpperCase(), { shouldDirty: true })} className={input(!!errors.party_code, 'font-id uppercase')} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Company / Trade Name" htmlFor="party-name" required error={errors.party_name?.message}>
              <input id="party-name" type="text" {...register('party_name')} className={input(!!errors.party_name)} />
            </Field>
          </div>
        </div>
        <Field label="Trading Account Type" labelId="party-type-label" required>
          <div role="group" aria-labelledby="party-type-label" className={choices}>
            {([['BUYER', 'Buyer (Customer)'], ['SELLER', 'Seller (Supplier)'], ['BOTH', 'Both (Buyer & Seller)']] as const).map(([id, word]) => (
              <button key={id} type="button" aria-pressed={selectedType === id} onClick={() => setValue('party_type', id, { shouldDirty: true })} className={cn(choice(selectedType === id), 'text-[13px] leading-tight')}>
                {word}
              </button>
            ))}
          </div>
        </Field>
        <Field label="GSTIN (Tax Identification)" htmlFor="party-gstin" error={errors.gst_number?.message}>
          <input id="party-gstin" type="text" maxLength={15} {...register('gst_number')} onChange={(e) => setValue('gst_number', e.target.value.toUpperCase(), { shouldDirty: true })} className={input(!!errors.gst_number, 'font-id uppercase')} />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Contact Person" htmlFor="party-contact">
            <input id="party-contact" type="text" {...register('contact_person')} className={input()} />
          </Field>
          <Field label="Phone Number" htmlFor="party-phone" error={errors.phone?.message} help="10 digits.">
            <input id="party-phone" type="tel" inputMode="numeric" maxLength={10} {...register('phone')} className={input(!!errors.phone, 'tabular-nums')} />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="City" htmlFor="party-city">
            <input id="party-city" type="text" {...register('city')} className={input()} />
          </Field>
          <Field label="State" htmlFor="party-state">
            <select id="party-state" {...register('state')} className={input(false, 'cursor-pointer')}>
              {INDIAN_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </Field>
        </div>
        <ActiveSwitch label="Active Status" hint="Allow transactions, invoices, and vouchers with this party" {...register('is_active')} />
      </form>
    </Dialog>
  )
}

export default PartyModal
export { PartyModal as PartyFormModal }
