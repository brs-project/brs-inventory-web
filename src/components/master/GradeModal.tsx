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
import { useAuth } from '@hooks/useAuth'
import { canSeeMoney } from '@lib/permissions'
import type { Quality } from '@types'

const CATEGORIES = ['Scrap', 'Heavy', 'Processed', 'Primary', 'Other']
const UOMS = ['MT', 'KG', 'Ton']

/** An empty rate is saved as no rate. A typed 0 is neither a rate nor empty. */
export const RATE_MESSAGE = 'Enter a rate above 0, or leave it empty.'

const gradeSchema = z.object({
  quality_code: z
    .string()
    .min(1, 'Grade code is required')
    .max(20, 'Maximum 20 characters'),
  quality_name: z
    .string()
    .min(2, 'Grade name must be at least 2 characters')
    .max(255, 'Maximum 255 characters'),
  category: z.string().optional(),
  unit_of_measure: z.string().min(1, 'Unit of measure is required'),
  hsn_code: z.string().min(1, 'HSN code is required'),
  default_rate_per_kg: z.number().positive(RATE_MESSAGE).nullable(),
  description: z.string().optional(),
  is_active: z.boolean(),
})

type GradeFormData = z.infer<typeof gradeSchema>

export interface GradeModalProps {
  open: boolean
  onClose: () => void
  quality?: Quality | null
  onSave: (data: Omit<Quality, 'id' | 'created_at'> & { default_rate_per_kg?: number | null }) => Promise<void>
  nextCode?: string
  readOnly?: boolean
}

export function GradeModal({
  open,
  onClose,
  quality,
  onSave,
  nextCode = 'Q001',
  readOnly = false,
}: GradeModalProps) {
  const { user } = useAuth()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isEditing = Boolean(quality)

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isDirty, dirtyFields },
  } = useForm<GradeFormData>({
    resolver: zodResolver(gradeSchema),
    defaultValues: {
      quality_code: nextCode,
      quality_name: '',
      category: 'Scrap',
      unit_of_measure: 'MT',
      hsn_code: '7204',
      default_rate_per_kg: null,
      description: '',
      is_active: true,
    },
  })


  useEffect(() => {
    if (open) {
      if (quality) {
        reset({
          quality_code: quality.quality_code || (quality as any).code || '',
          quality_name: quality.quality_name || (quality as any).name || '',
          category: quality.category || 'Scrap',
          unit_of_measure: quality.unit_of_measure || 'MT',
          hsn_code: quality.hsn_code || '7204',
          default_rate_per_kg: Number(quality.default_rate_per_kg) || null,
          description: quality.description || '',
          is_active: quality.is_active !== undefined ? quality.is_active : true,
        })
      } else {
        reset({
          quality_code: nextCode,
          quality_name: '',
          category: 'Scrap',
          unit_of_measure: 'MT',
          hsn_code: '7204',
          default_rate_per_kg: null,
          description: '',
          is_active: true,
        })
      }
    }
  }, [open, quality, nextCode, reset])

  if (!open) return null

  const onSubmit = async ({ default_rate_per_kg, ...data }: GradeFormData) => {
    setIsSubmitting(true)
    try {
      await onSave({
        ...data,
        quality_code: data.quality_code.toUpperCase().trim(),
        quality_name: data.quality_name.trim(),
        hsn_code: data.hsn_code.trim(),
        // An edit that does not touch the rate leaves the stored one alone.
        ...((!isEditing || dirtyFields.default_rate_per_kg) && { default_rate_per_kg }),
      })
      onClose()
    } catch {
      // Error handled by caller toast
    } finally {
      setIsSubmitting(false)
    }
  }

  if (readOnly && quality) {
    const showRate = canSeeMoney(user?.role)
    return (
      <Dialog open title={quality.quality_name} description={`${quality.quality_code} · ${quality.category || 'Grade'}`} onClose={onClose} footer={<button type="button" onClick={onClose} className={button()}>Close</button>}>
        <Facts items={[
          ['HSN Code', quality.hsn_code || '—'],
          ['Unit', quality.unit_of_measure],
          ...(showRate ? [['Default Rate', quality.default_rate_per_kg ? `₹${quality.default_rate_per_kg.toFixed(2)} / kg` : '—'] as [string, string]] : []),
          ['Status', <StatusDot key="status" active={quality.is_active} />],
        ]} />
      </Dialog>
    )
  }

  return (
    <Dialog
      open
      wide
      title={isEditing ? 'Edit grade' : 'Add grade'}
      dirty={isDirty}
      busy={isSubmitting}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={button()}>Cancel</button>
          <button type="submit" form="grade-form" disabled={isSubmitting} className={button('main')}>
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {isSubmitting ? 'Saving...' : isEditing ? 'Save changes' : 'Add grade'}
          </button>
        </>
      }
    >
      <form id="grade-form" onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Code" htmlFor="grade-code" required error={errors.quality_code?.message}>
            <input id="grade-code" type="text" {...register('quality_code')} onChange={(e) => setValue('quality_code', e.target.value.toUpperCase(), { shouldDirty: true })} className={input(!!errors.quality_code, 'font-id uppercase')} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Grade name" htmlFor="grade-name" required error={errors.quality_name?.message}>
              <input id="grade-name" type="text" {...register('quality_name')} className={input(!!errors.quality_name)} />
            </Field>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="HSN" htmlFor="grade-hsn" required error={errors.hsn_code?.message}>
            <input id="grade-hsn" type="text" {...register('hsn_code')} className={input(!!errors.hsn_code, 'tabular-nums')} />
          </Field>
          {canSeeMoney(user?.role) && (
          <Field label="Default rate (₹/kg)" htmlFor="grade-rate" error={errors.default_rate_per_kg?.message}>
            <input
              id="grade-rate"
              type="number"
              step="0.01"
              min="0"
              defaultValue={Number(quality?.default_rate_per_kg) || ''}
              onChange={(e) => setValue('default_rate_per_kg', e.target.value === '' ? null : Number(e.target.value), { shouldDirty: true })}
              className={input(!!errors.default_rate_per_kg, 'text-right tabular-nums')}
            />
          </Field>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Unit" htmlFor="grade-unit">
            <select id="grade-unit" {...register('unit_of_measure')} className={input(false, 'cursor-pointer')}>
              {UOMS.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </Field>
          <Field label="Category" htmlFor="grade-category">
            <select id="grade-category" {...register('category')} className={input(false, 'cursor-pointer')}>
              {CATEGORIES.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </Field>
        </div>
        <ActiveSwitch label="Active" hint="Can be picked on inward, dispatch and bills" {...register('is_active')} />
      </form>
    </Dialog>
  )
}

export default GradeModal
export { GradeModal as QualityFormModal }
