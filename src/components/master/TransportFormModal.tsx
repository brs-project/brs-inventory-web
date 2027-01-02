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
import { formatCurrency } from '@lib/billCalculations'
import {
  fetchTransporterOptions,
  type TransporterPartyOption,
  type CreateTransportInput,
  type TransportWithParty,
} from '@/services/transportService'

const MATERIAL_SUGGESTIONS = [
  'Scrap',
  'HMS 1&2',
  'Heavy Melting Scrap',
  'Cast Iron',
  'Bundles',
  'Turning Scrap',
  'Shredded Scrap',
  'Sponge Iron',
  'Billet',
  'Rebar / TMT',
]

const transportSchema = z.object({
  vehicle_number: z
    .string()
    .min(3, 'Vehicle number is required (min 3 chars)')
    .max(25, 'Maximum 25 characters'),
  transporter_id: z.string().optional(),
  transporter_name: z.string().optional(),
  driver_name: z.string().optional(),
  driver_phone: z
    .string()
    .refine(
      (val) => !val || /^[0-9]{10}$/.test(val.trim()),
      'Phone must be a valid 10-digit number'
    )
    .optional(),
  default_tare_weight_mt: z.number().positive('Enter a tare above 0, or leave it empty.').nullable(),
  default_freight_rate_per_mt: z.number().min(0, 'Freight rate must be >= 0'),
  fixed_trip_charge: z.number().min(0, 'Fixed trip charge must be >= 0'),
  default_route: z.string().optional(),
  material_type: z.string().optional(),
  is_active: z.boolean(),
})

type TransportFormData = z.infer<typeof transportSchema>

interface TransportFormModalProps {
  open: boolean
  onClose: () => void
  transport?: TransportWithParty | null
  onSave: (data: CreateTransportInput) => Promise<void>
  readOnly?: boolean
  /** Freight rate and trip charge: only for roles that may see money. */
  showCharges?: boolean
}

export function TransportFormModal({
  open,
  onClose,
  transport,
  onSave,
  readOnly = false,
  showCharges = false,
}: TransportFormModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [transporterOptions, setTransporterOptions] = useState<TransporterPartyOption[]>([])
  const [loadingTransporters, setLoadingTransporters] = useState(false)
  const isEditing = Boolean(transport)

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isDirty, dirtyFields },
  } = useForm<TransportFormData>({
    resolver: zodResolver(transportSchema),
    defaultValues: {
      vehicle_number: '',
      transporter_id: '',
      transporter_name: '',
      driver_name: '',
      driver_phone: '',
      default_tare_weight_mt: null,
      default_freight_rate_per_mt: 0,
      fixed_trip_charge: 0,
      default_route: '',
      material_type: '',
      is_active: true,
    },
  })

  // Load transporter parties from Supabase
  useEffect(() => {
    let mounted = true
    async function loadTransporters() {
      if (!open) return
      setLoadingTransporters(true)
      try {
        const opts = await fetchTransporterOptions()
        if (mounted) {
          setTransporterOptions(opts)
        }
      } catch (err) {
        console.error('Failed to load transporters:', err)
      } finally {
        if (mounted) setLoadingTransporters(false)
      }
    }
    loadTransporters()
    return () => {
      mounted = false
    }
  }, [open])

  // Populate form on open / record change
  useEffect(() => {
    if (open) {
      if (transport) {
        reset({
          vehicle_number: transport.vehicle_number || '',
          transporter_id: transport.transporter_id || '',
          transporter_name: transport.transporter_name || '',
          driver_name: transport.driver_name || '',
          driver_phone: transport.driver_phone || '',
          default_tare_weight_mt: Number(transport.default_tare_weight_mt) || null,
          default_freight_rate_per_mt: Number(transport.default_freight_rate_per_mt ?? 0),
          fixed_trip_charge: Number(transport.fixed_trip_charge ?? 0),
          default_route: transport.default_route || '',
          material_type: transport.material_type || '',
          is_active: Boolean(transport.is_active),
        })
      } else {
        reset({
          vehicle_number: '',
          transporter_id: '',
          transporter_name: '',
          driver_name: '',
          driver_phone: '',
          default_tare_weight_mt: null,
          default_freight_rate_per_mt: 0,
          fixed_trip_charge: 0,
          default_route: '',
          material_type: '',
          is_active: true,
        })
      }
    }
  }, [open, transport, reset])

  if (!open) return null

  const handleTransporterChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedId = e.target.value
    setValue('transporter_id', selectedId, { shouldDirty: true })
    if (selectedId) {
      const match = transporterOptions.find((o) => o.id === selectedId)
      if (match) {
        setValue('transporter_name', match.name)
      }
    } else {
      setValue('transporter_name', '')
    }
  }

  const onSubmit = async (data: TransportFormData) => {
    setIsSubmitting(true)
    try {
      await onSave({
        vehicle_number: data.vehicle_number.trim().toUpperCase(),
        transporter_id: data.transporter_id ? data.transporter_id : null,
        transporter_name: data.transporter_name ? data.transporter_name.trim() : null,
        driver_name: data.driver_name ? data.driver_name.trim() : null,
        driver_phone: data.driver_phone ? data.driver_phone.trim() : null,
        // An edit that does not touch the tare leaves the stored one alone.
        ...((!isEditing || dirtyFields.default_tare_weight_mt) && { default_tare_weight_mt: data.default_tare_weight_mt }),
        ...(showCharges && {
          default_freight_rate_per_mt: isNaN(data.default_freight_rate_per_mt) ? 0 : data.default_freight_rate_per_mt,
          fixed_trip_charge: isNaN(data.fixed_trip_charge) ? 0 : data.fixed_trip_charge,
        }),
        default_route: data.default_route ? data.default_route.trim() : null,
        material_type: data.material_type ? data.material_type.trim() : null,
        is_active: data.is_active,
      })
      onClose()
    } catch {
      // Error is caught & toasted by parent
    } finally {
      setIsSubmitting(false)
    }
  }

  if (readOnly && transport) {
    return (
      <Dialog open title={transport.vehicle_number} description={transport.transporter_name || 'Transport'} onClose={onClose} footer={<button type="button" onClick={onClose} className={button()}>Close</button>}>
        <Facts items={[
          ['Driver', transport.driver_name || '—'],
          ['Driver Phone', transport.driver_phone || '—'],
          ['Route', transport.default_route || '—'],
          ['Material', transport.material_type || '—'],
          ['Tare (MT)', transport.default_tare_weight_mt ? Number(transport.default_tare_weight_mt).toFixed(3) : '—'],
          ...(showCharges ? [
            ['Freight/MT', transport.default_freight_rate_per_mt ? formatCurrency(Number(transport.default_freight_rate_per_mt)) : '—'],
            ['Trip Charge', transport.fixed_trip_charge ? formatCurrency(Number(transport.fixed_trip_charge)) : '—'],
          ] as [string, string][] : []),
          ['Status', <StatusDot active={transport.is_active} />],
        ]} />
      </Dialog>
    )
  }

  return (
    <Dialog
      open
      wide
      title={isEditing ? 'Edit Transport Vehicle' : 'Add New Transport'}
      description={`Register lorry number, transporter, driver contacts, ${showCharges ? 'tare weight, and freight tariff.' : 'and tare weight.'}`}
      dirty={isDirty}
      busy={isSubmitting}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={button()}>Cancel</button>
          <button type="submit" form="lorry-form" disabled={isSubmitting} className={button('main')}>
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {isSubmitting ? 'Saving...' : isEditing ? 'Update Transport' : 'Save Transport'}
          </button>
        </>
      }
    >
      <form id="lorry-form" onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Vehicle Number" htmlFor="lorry-no" required error={errors.vehicle_number?.message}>
            <input id="lorry-no" type="text" {...register('vehicle_number')} onChange={(e) => setValue('vehicle_number', e.target.value.toUpperCase(), { shouldDirty: true })} className={input(!!errors.vehicle_number, 'font-id uppercase')} />
          </Field>
          <Field label="Transporter Party" htmlFor="lorry-transporter" help={loadingTransporters ? 'Loading...' : undefined}>
            <select
              id="lorry-transporter"
              {...register('transporter_id')}
              onChange={handleTransporterChange}
              className={input(false, 'cursor-pointer')}
            >
              <option value="">Direct / Self Fleet (No Transporter)</option>
              {transporterOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.code ? '[' + opt.code + '] ' : ''}{opt.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Driver Name" htmlFor="lorry-driver">
            <input id="lorry-driver" type="text" {...register('driver_name')} className={input()} />
          </Field>
          <Field label="Driver Phone" htmlFor="lorry-phone" error={errors.driver_phone?.message} help="10 digits.">
            <input id="lorry-phone" type="tel" inputMode="numeric" maxLength={10} {...register('driver_phone')} className={input(!!errors.driver_phone, 'tabular-nums')} />
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Default Route" htmlFor="lorry-route">
            <input id="lorry-route" type="text" {...register('default_route')} className={input()} />
          </Field>
          <Field label="Preferred Material" htmlFor="lorry-material">
            <input id="lorry-material" type="text" list="material-options" {...register('material_type')} className={input()} />
            <datalist id="material-options">
              {MATERIAL_SUGGESTIONS.map((mat) => <option key={mat} value={mat} />)}
            </datalist>
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Tare Weight (MT)" htmlFor="lorry-tare" error={errors.default_tare_weight_mt?.message}>
            <input
              id="lorry-tare"
              type="number"
              step="0.001"
              min="0"
              defaultValue={Number(transport?.default_tare_weight_mt) || ''}
              onChange={(e) => setValue('default_tare_weight_mt', e.target.value === '' ? null : Number(e.target.value), { shouldDirty: true })}
              className={input(!!errors.default_tare_weight_mt, 'text-right tabular-nums')}
            />
          </Field>
          {showCharges && (
            <>
          <Field label="Freight Rate (₹/MT)" htmlFor="lorry-freight" error={errors.default_freight_rate_per_mt?.message}>
            <input
              id="lorry-freight"
              type="number"
              step="0.01"
              min="0"
              defaultValue={Number(transport?.default_freight_rate_per_mt) || ''}
              onChange={(e) => setValue('default_freight_rate_per_mt', Number(e.target.value) || 0, { shouldDirty: true })}
              className={input(!!errors.default_freight_rate_per_mt, 'text-right tabular-nums')}
            />
          </Field>
          <Field label="Fixed Trip Charge (₹)" htmlFor="lorry-trip" error={errors.fixed_trip_charge?.message}>
            <input
              id="lorry-trip"
              type="number"
              step="0.01"
              min="0"
              defaultValue={Number(transport?.fixed_trip_charge) || ''}
              onChange={(e) => setValue('fixed_trip_charge', Number(e.target.value) || 0, { shouldDirty: true })}
              className={input(!!errors.fixed_trip_charge, 'text-right tabular-nums')}
            />
          </Field>
            </>
          )}
        </div>
        <ActiveSwitch label="Active in Logistics" hint="Available for gate pass, weighment, dispatch, and purchase inward slips" {...register('is_active')} />
      </form>
    </Dialog>
  )
}

export default TransportFormModal
