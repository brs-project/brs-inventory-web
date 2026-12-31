import { useMemo, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { SearchableSelect } from '@components/inventory/SearchableSelect'
import { FormSection } from '@components/inventory/transaction-form/FormSection'
import { Field } from '@components/ui/Field'
import { button, card, input } from '@components/ui/styles'
import type { useParties, useQualities, useTransporters } from '@hooks/useMasterData'
import { cn } from '@lib/utils'
import { formatISTDate, getISTTodayDateString } from '@lib/dateUtils'
import { BILL_RATE_HELP, billRateLabel } from '@lib/billRate'
import { FIELD_LABELS } from '@lib/fieldLabels'
import { BILL_TO_HELP, BILL_TYPE_HELP, NOT_SET } from '@lib/inwardBillFields'
import type { BillTo, BillType, InwardFormData, YardLot } from './types'

/** The picker's hint text, dark enough to read. */
const PICKER = '[&>button_.text-slate-400]:text-slate-500'

const BAYS: YardLot[] = ['Main Yard', 'Bay 1', 'Bay 2', 'Sponge Bay', 'Open Lot']

export interface InwardQuickFormProps {
  parties: ReturnType<typeof useParties>['parties']
  qualities: ReturnType<typeof useQualities>['qualities']
  transporters: ReturnType<typeof useTransporters>['transporters']
  values: InwardFormData
  onChange: <K extends keyof InwardFormData>(key: K, value: InwardFormData[K]) => void
  netWeightMt: number
  /** Bill rate (Admin and Manager only). */
  showBillRate?: boolean
  /** Rate unit from Settings, for example ₹/kg or ₹/MT. */
  rateUnit?: string
  isSubmitting: boolean
  submitError: string | null
  tareFilledFromVisit: boolean
  /** Resolves true when the entry was saved, so the form can start clean for the next truck. */
  onSave: (printAfter?: boolean) => Promise<boolean> | void
  onClear: () => void
}

type FieldKey =
  | 'date' | 'party' | 'lorry' | 'grade'
  | 'gross' | 'tare' | 'deduction'
  | 'billRate'
  | 'billType' | 'billTo' | 'shipTo' | 'transporter'

function Segmented<T extends string>({
  name,
  value,
  options,
  onChange,
  labelledBy,
}: {
  name: string
  value: T | null
  options: T[]
  onChange: (v: T) => void
  /** id of the element that names this group */
  labelledBy?: string
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="inline-flex h-10 w-full overflow-hidden rounded-lg border border-slate-300">
      {options.map((o) => (
        <label
          key={o}
          className={cn(
            'relative flex flex-1 cursor-pointer items-center justify-center text-sm font-medium focus-within:ring-2 focus-within:ring-inset focus-within:ring-indigo-500/40',
            value === o ? 'bg-primary-50 font-semibold text-primary shadow-[inset_0_0_0_1px_#0F5132]' : 'bg-white text-slate-700 hover:bg-slate-50'
          )}
        >
          <input
            type="radio"
            name={name}
            value={o}
            checked={value === o}
            onChange={() => onChange(o)}
            className="sr-only"
          />
          {o}
        </label>
      ))}
    </div>
  )
}

export function InwardQuickForm({
  parties,
  qualities,
  transporters,
  values,
  onChange,
  netWeightMt,
  showBillRate = false,
  rateUnit = '₹/kg',
  isSubmitting,
  submitError,
  tareFilledFromVisit,
  onSave,
  onClear,
}: InwardQuickFormProps) {
  const formRef = useRef<HTMLFormElement>(null)
  const saveRef = useRef<HTMLButtonElement>(null)
  const lorryInteractedRef = useRef(false)
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({})

  const partyOptions = useMemo(
    () =>
      parties
        .filter((p) => p.is_active && p.id)
        .map((p) => ({
          value: p.id,
          label: p.name || p.party_name,
          sublabel: p.code || p.party_code,
          badge: p.city || undefined,
        })),
    [parties]
  )
  const gradeOptions = useMemo(
    () =>
      qualities
        .filter((q) => q.is_active && q.id)
        .map((q) => ({ value: q.id, label: q.name || q.quality_name })),
    [qualities]
  )
  const transporterOptions = useMemo(
    () =>
      transporters
        .filter((t) => t.is_active || t.name === values.transporterName)
        .map((t) => ({ value: t.name, label: t.name, sublabel: t.city || undefined })),
    [transporters, values.transporterName]
  )

  const gross = typeof values.grossWeightMt === 'number' ? values.grossWeightMt : 0
  const tare = typeof values.tareWeightMt === 'number' ? values.tareWeightMt : 0
  const deductionKg = typeof values.deductionValue === 'number' ? values.deductionValue : 0

  // One short sentence per problem, shown under the field once it has been visited.
  const errors: Partial<Record<FieldKey, string>> = {}
  if (values.lorryNumber.trim().length < 4) errors.lorry = 'Enter the lorry number.'
  if (!values.partyId) errors.party = 'Pick a supplier.'
  if (!values.qualityGradeId) errors.grade = 'Pick a grade.'
  if (gross <= 0) errors.gross = 'Enter the gross weight.'
  if (tare <= 0) errors.tare = 'Enter the tare weight.'
  else if (gross > 0 && tare >= gross) errors.tare = 'Tare must be less than gross.'
  const today = getISTTodayDateString()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.transactionDate) || Number.isNaN(Date.parse(values.transactionDate))) {
    errors.date = 'Pick a valid date.'
  } else if (values.transactionDate > today) {
    errors.date = 'The date cannot be in the future.'
  }
  if (values.billTo === 'Ship to' && !values.shipToAddress.trim()) errors.shipTo = 'Enter who or where it ships to.'
  if (deductionKg < 0) errors.deduction = 'Deduction cannot be negative.'
  else if (gross > tare && tare > 0 && deductionKg / 1000 >= gross - tare) {
    errors.deduction = 'Deduction must be less than the load.'
  }

  /** The fields on screen, top to bottom. Enter follows this list, so it must match the order they are drawn in. */
  const order: FieldKey[] = [
    'date', 'party', 'lorry', 'grade',
    'gross', 'tare', 'deduction',
    ...(showBillRate ? (['billRate'] as const) : []),
    'billType', 'billTo', 'shipTo', // Godown bay or Ship to: one place, whichever is shown
    'transporter',
  ]
  const seq = (k: FieldKey) => order.indexOf(k) + 1

  const visible = (k: FieldKey) => (touched[k] ? errors[k] : undefined)
  const touch = (k: FieldKey) => setTouched((t) => ({ ...t, [k]: true }))

  const focusSeq = (n: number) => {
    const el = formRef.current?.querySelector<HTMLElement>(`[data-seq="${n}"]`)
    if (!el) return false
    const target = el.matches('input,button,select') ? el : el.querySelector<HTMLElement>('input,button')
    target?.focus()
    return true
  }

  const trySave = async (printAfter = false) => {
    setTouched(Object.fromEntries(order.map((k) => [k, true])))
    const firstBad = order.find((k) => errors[k])
    if (firstBad) {
      focusSeq(seq(firstBad))
      return
    }
    if ((await onSave(printAfter)) === true) {
      setTouched({})
      lorryInteractedRef.current = false
    }
  }

  // Enter moves to the next field. Transporter, the last one, passes the focus to Save itself (onCommit):
  // it must not save from here, because Enter is also how a transporter is picked from its list.
  const handleEnter = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter') return
    const target = e.target as HTMLElement
    const seqHost = target.closest<HTMLElement>('[data-seq]')
    if (!seqHost || !target.matches('input,select')) return
    if (target.closest('[role="listbox"]')) return
    e.preventDefault()
    focusSeq(Number(seqHost.dataset.seq) + 1)
  }

  /** A weight as typed; a dash until there is one. */
  const amount = (typed: number | '', value: number) => (typed === '' ? '—' : `${value.toFixed(3)} MT`)
  const num = (raw: string) => (raw === '' ? '' : Number(raw))
  const safeDeductionKg = Math.max(0, deductionKg)
  const deductionMt = Math.round((safeDeductionKg / 1000) * 1000) / 1000
  const formattedDate = formatISTDate(values.transactionDate, '')

  return (
    <form
      ref={formRef}
      onKeyDown={handleEnter}
      onSubmit={(e) => {
        e.preventDefault()
        trySave()
      }}
      noValidate
      className={cn(card, 'space-y-4 p-4')}
    >
      {/* 1. Consignment */}
      <FormSection variant="plain" title="Consignment">
        <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 xl:grid-cols-4">
          <Field
            label={FIELD_LABELS.date}
            htmlFor="inward-date"
            labelRight={
              formattedDate ? (
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 tabular-nums">
                  {formattedDate}
                </span>
              ) : null
            }
            error={visible('date')}
            help="Defaults to today. Change it for an earlier weighment."
          >
            <input
              id="inward-date"
              data-seq={seq('date')}
              autoFocus
              type="date"
              value={values.transactionDate}
              max={today}
              onChange={(e) => onChange('transactionDate', e.target.value)}
              onBlur={() => touch('date')}
              className={input(!!visible('date'), 'tabular-nums')}
            />
          </Field>

          <Field label={FIELD_LABELS.supplier} htmlFor="inward-party">
            <div data-seq={seq('party')}>
              <SearchableSelect
                className={PICKER}
                id="inward-party"
                options={partyOptions}
                value={values.partyId}
                onChange={(v) => {
                  onChange('partyId', v)
                  touch('party')
                }}
                onCommit={() => focusSeq(seq('party') + 1)}
                placeholder="Search supplier"
                searchPlaceholder="Type name, code or city"
                error={visible('party')}
              />
            </div>
          </Field>

          <Field label={FIELD_LABELS.lorryNo} htmlFor="inward-lorry" error={visible('lorry')}>
            <input
              id="inward-lorry"
              data-seq={seq('lorry')}
              value={values.lorryNumber}
              onPointerDown={() => {
                lorryInteractedRef.current = true
              }}
              onChange={(e) => {
                lorryInteractedRef.current = true
                onChange('lorryNumber', e.target.value.toUpperCase().replace(/\s+/g, ' '))
              }}
              onBlur={() => {
                if (lorryInteractedRef.current) touch('lorry')
              }}
              placeholder="MH12AB1234"
              className={input(!!visible('lorry'), 'font-id tracking-wide')}
              autoComplete="off"
            />
          </Field>

          <Field label={FIELD_LABELS.grade} htmlFor="inward-grade">
            <div data-seq={seq('grade')}>
              <SearchableSelect
                className={PICKER}
                id="inward-grade"
                options={gradeOptions}
                value={values.qualityGradeId}
                onChange={(v) => {
                  onChange('qualityGradeId', v)
                  touch('grade')
                }}
                onCommit={() => focusSeq(seq('grade') + 1)}
                placeholder="Search grade"
                searchPlaceholder="Type grade name"
                error={visible('grade')}
              />
            </div>
          </Field>
        </div>
      </FormSection>

      {/* 2. Weights */}
      <FormSection variant="plain" title="Weights">
        <div className="grid grid-cols-2 gap-x-4 gap-y-4 md:grid-cols-3 md:gap-x-5 [&>:last-child]:col-span-2 md:[&>:last-child]:col-span-1">
          <Field label={FIELD_LABELS.grossWeight} htmlFor="inward-gross" error={visible('gross')}>
            <input
              id="inward-gross"
              data-seq={seq('gross')}
              type="number"
              inputMode="decimal"
              step="0.001"
              min="0"
              value={values.grossWeightMt}
              onChange={(e) => onChange('grossWeightMt', num(e.target.value))}
              onBlur={() => touch('gross')}
              className={input(!!visible('gross'), 'text-right tabular-nums')}
            />
          </Field>

          <Field
            label={FIELD_LABELS.tareWeight}
            htmlFor="inward-tare"
            error={visible('tare')}
            help={tareFilledFromVisit && !visible('tare') ? 'Filled from this lorry’s last visit.' : undefined}
          >
            <input
              id="inward-tare"
              data-seq={seq('tare')}
              type="number"
              inputMode="decimal"
              step="0.001"
              min="0"
              value={values.tareWeightMt}
              onChange={(e) => onChange('tareWeightMt', num(e.target.value))}
              onBlur={() => touch('tare')}
              className={input(!!visible('tare'), 'text-right tabular-nums')}
            />
          </Field>

          <Field
            label={FIELD_LABELS.deduction}
            htmlFor="inward-deduction"
            labelRight={values.deductionValue === '' ? null : <span className="text-xs text-slate-600 tabular-nums">{deductionMt.toFixed(3)} MT</span>}
            error={visible('deduction')}
            help="Moisture or dirt. Taken off net weight."
          >
            <input
              id="inward-deduction"
              data-seq={seq('deduction')}
              type="number"
              inputMode="numeric"
              step="1"
              min="0"
              value={values.deductionValue}
              onChange={(e) => onChange('deductionValue', num(e.target.value))}
              onBlur={() => touch('deduction')}
              className={input(!!visible('deduction'), 'text-right tabular-nums')}
            />
          </Field>
        </div>

        {/* Live calculation strip: Gross (MT) - Tare (MT) - (Deduction kg / 1000) */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 tabular-nums"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              Gross <strong className="font-semibold text-slate-900">{amount(values.grossWeightMt, gross)}</strong>
            </span>
            {values.grossWeightMt !== '' && <span className="text-slate-500">−</span>}
            <span>
              Tare <strong className="font-semibold text-slate-900">{amount(values.tareWeightMt, tare)}</strong>
            </span>
            {values.grossWeightMt !== '' && <span className="text-slate-500">−</span>}
            <span>
              Deduction{' '}
              <strong className="font-semibold text-slate-900">
                {values.deductionValue === '' ? '—' : `${safeDeductionKg.toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg`}
              </strong>
              {values.deductionValue !== '' && <span className="text-xs text-slate-600"> ({deductionMt.toFixed(3)} MT)</span>}
            </span>
          </div>
          <div className="flex items-baseline gap-2 rounded-md bg-primary-50 px-3 py-1 text-primary ring-1 ring-primary-200">
            <span className="text-xs font-semibold uppercase tracking-wide">Net</span>
            <strong className="text-base font-bold text-primary-700">
              {netWeightMt > 0 ? `${netWeightMt.toFixed(3)} MT` : '—'}
            </strong>
            {netWeightMt > 0 && <span className="text-xs">({Math.round(netWeightMt * 1000).toLocaleString('en-IN')} kg)</span>}
          </div>
        </div>
      </FormSection>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
      {/* 3. Rates: no section at all for a role with no rate field */}
      {showBillRate && (
        <FormSection variant="plain" title="Rates">
          <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 xl:grid-cols-1">
            <Field label={billRateLabel(rateUnit)} htmlFor="inward-bill-rate" help={BILL_RATE_HELP}>
              <input
                id="inward-bill-rate"
                data-seq={seq('billRate')}
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={values.billRate ?? ''}
                onChange={(e) => onChange('billRate', num(e.target.value))}
                className={input(false, 'text-right tabular-nums')}
              />
            </Field>
          </div>
        </FormSection>
      )}

      {/* 4. Bill and delivery */}
      <FormSection variant="plain" title="Bill and delivery" className={showBillRate ? 'xl:col-span-4' : 'xl:col-span-5'}>
        <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 xl:grid-cols-4">
          <Field
            label={FIELD_LABELS.billType}
            labelId="inward-bill-type-label"
            help={BILL_TYPE_HELP}
            labelRight={
              values.billType ? (
                <button
                  type="button"
                  onClick={() => onChange('billType', null)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Clear
                </button>
              ) : (
                <span className="text-xs font-medium text-slate-600">{NOT_SET}</span>
              )
            }
          >
            <div data-seq={seq('billType')}>
              <Segmented<BillType> name="billType" labelledBy="inward-bill-type-label" value={values.billType} options={['NC', 'C']} onChange={(v) => onChange('billType', v)} />
            </div>
          </Field>

          <Field label={FIELD_LABELS.billTo} labelId="inward-bill-to-label" help={BILL_TO_HELP}>
            <div data-seq={seq('billTo')}>
              <Segmented<BillTo> name="billTo" labelledBy="inward-bill-to-label" value={values.billTo} options={['Ship to', 'Godown']} onChange={(v) => onChange('billTo', v)} />
            </div>
          </Field>

          {values.billTo === 'Godown' ? (
            <Field label={FIELD_LABELS.godownBay} htmlFor="inward-bay" help="Where this load is unloaded.">
              <div data-seq={seq('shipTo')}>
                <SearchableSelect
                  className={PICKER}
                  id="inward-bay"
                  options={BAYS.map((b) => ({ value: b, label: b }))}
                  value={values.targetYardLot}
                  onChange={(v) => onChange('targetYardLot', v as YardLot)}
                  onCommit={() => focusSeq(seq('shipTo') + 1)}
                  placeholder="Search godown bay"
                  searchPlaceholder="Type bay name"
                />
              </div>
            </Field>
          ) : (
            <Field label={FIELD_LABELS.shipTo} htmlFor="inward-ship-to" error={visible('shipTo')} help="Consignee name or delivery address.">
              <input
                id="inward-ship-to"
                data-seq={seq('shipTo')}
                value={values.shipToAddress}
                onChange={(e) => onChange('shipToAddress', e.target.value)}
                onBlur={() => touch('shipTo')}
                placeholder="Consignee / address"
                maxLength={200}
                className={input(!!visible('shipTo'))}
                autoComplete="off"
              />
            </Field>
          )}

          <Field label={FIELD_LABELS.transporter} htmlFor="inward-transporter" help="Leave empty for your own lorry.">
            <div data-seq={seq('transporter')}>
              <SearchableSelect
                className={PICKER}
                id="inward-transporter"
                enterSkips
                options={transporterOptions}
                value={values.transporterName}
                onChange={(v) => onChange('transporterName', v)}
                onCommit={() => saveRef.current?.focus()}
                placeholder="Search transporter"
                searchPlaceholder="Type transporter name"
              />
            </div>
          </Field>
        </div>
      </FormSection>
      </div>

      {submitError && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{submitError}</p>}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4">
        <button
          type="button"
          onClick={() => {
            setTouched({})
            lorryInteractedRef.current = false
            onClear()
            focusSeq(1)
          }}
          className={button('outline', 'mr-auto max-md:px-3')}
        >
          Clear
        </button>
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => trySave(true)}
          className={button('outline', 'max-md:px-3')}
        >
          Save and print slip
        </button>
        <button
          ref={saveRef}
          type="submit"
          disabled={isSubmitting}
          className={button('main', 'max-md:px-3 md:px-6')}
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>{isSubmitting ? 'Saving' : 'Save'}</span>
        </button>
      </div>
    </form>
  )
}
