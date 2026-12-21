import { useMemo, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { SearchableSelect } from '@components/inventory/SearchableSelect'
import { useParties, useQualities, useTransporters } from '@hooks/useMasterData'
import { cn } from '@lib/utils'
import { formatISTDate, getISTTodayDateString } from '@lib/dateUtils'
import { BILL_RATE_HELP, billRateLabel } from '@lib/billRate'
import {
  BILL_TO_HELP,
  BILL_TO_LABEL,
  BILL_TYPE_HELP,
  BILL_TYPE_LABEL,
  CHALLAN_LABEL,
  NOT_SET,
  TRANSPORTER_LABEL,
} from '@lib/inwardBillFields'
import type { BillTo, BillType, InwardFormData, YardLot } from './types'

const BAYS: YardLot[] = ['Main Yard', 'Bay 1', 'Bay 2', 'Sponge Bay', 'Open Lot']

export interface InwardQuickFormProps {
  values: InwardFormData
  onChange: <K extends keyof InwardFormData>(key: K, value: InwardFormData[K]) => void
  netWeightMt: number
  /** Operators and viewers never see or enter rates. */
  showRate: boolean
  /** Agreed rate (sauda) is strictly Admin-only. */
  showAgreedRate?: boolean
  /** Bill rate (Admin and Manager only). */
  showBillRate?: boolean
  /** Rate unit from Settings, for example ₹/kg or ₹/MT. */
  rateUnit?: string
  isSubmitting: boolean
  submitError: string | null
  tareFilledFromVisit: boolean
  /** Shown under the Agreed rate, for example when no contract covers the date. */
  rateHint?: string
  /** Resolves true when the entry was saved, so the form can start clean for the next truck. */
  onSave: (printAfter?: boolean) => Promise<boolean> | void
  onClear: () => void
}

type FieldKey = 'lorry' | 'party' | 'grade' | 'gross' | 'tare' | 'deduction' | 'date' | 'shipTo'

/** Tab / Enter order. Rate fields (11, 12) only exist for roles that may see money. */
const SEQ: Record<FieldKey, number> = { lorry: 1, party: 2, grade: 3, gross: 4, tare: 5, deduction: 6, date: 7, shipTo: 10 }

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
    <div role="radiogroup" aria-labelledby={labelledBy} className="inline-flex h-10 w-full overflow-hidden rounded-md border border-slate-300">
      {options.map((o) => (
        <label
          key={o}
          className={cn(
            'flex flex-1 cursor-pointer items-center justify-center text-sm font-medium focus-within:ring-2 focus-within:ring-inset focus-within:ring-indigo-500/40',
            value === o ? 'bg-primary text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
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

const inputClass = (invalid: boolean) =>
  cn(
    'h-10 w-full rounded-md border bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2',
    invalid
      ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
      : 'border-slate-300 focus:ring-indigo-500/25 focus:border-indigo-500'
  )

function Field({
  label,
  htmlFor,
  labelId,
  labelRight,
  error,
  help,
  children,
}: {
  label: string
  /** id of the input this label belongs to: makes it a real, clickable label. */
  htmlFor?: string
  /** For a group of radio buttons, which has no single input: the id the group points at with aria-labelledby. */
  labelId?: string
  labelRight?: React.ReactNode
  error?: string
  help?: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        {labelId ? (
          <span id={labelId} className="block text-sm font-medium text-slate-800">{label}</span>
        ) : (
          <label htmlFor={htmlFor} className="block text-sm font-medium text-slate-800">{label}</label>
        )}
        {labelRight}
      </div>
      {children}
      {error ? (
        <p className="text-xs text-red-600">{error}</p>
      ) : help ? (
        <p className="text-xs text-slate-500">{help}</p>
      ) : null}
    </div>
  )
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle?: string
  children: React.ReactNode
}) {
  return (
    <section className="space-y-4">
      <div className="border-b border-slate-100 pb-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
      {children}
    </section>
  )
}

export function InwardQuickForm({
  values,
  onChange,
  netWeightMt,
  showRate,
  showAgreedRate = false,
  showBillRate = false,
  rateUnit = '₹/kg',
  rateHint,
  isSubmitting,
  submitError,
  tareFilledFromVisit,
  onSave,
  onClear,
}: InwardQuickFormProps) {
  const { parties } = useParties()
  const { qualities } = useQualities()
  const { transporters } = useTransporters()
  const formRef = useRef<HTMLFormElement>(null)
  const lorryInteractedRef = useRef(false)
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({})
  const [showMore, setShowMore] = useState(false)
  const [showRates, setShowRates] = useState(false)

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

  const visible = (k: FieldKey) => (touched[k] ? errors[k] : undefined)
  const touch = (k: FieldKey) => setTouched((t) => ({ ...t, [k]: true }))

  const focusSeq = (seq: number) => {
    const el = formRef.current?.querySelector<HTMLElement>(`[data-seq="${seq}"]`)
    if (!el) return false
    const target = el.matches('input,button,select') ? el : el.querySelector<HTMLElement>('input,button')
    target?.focus()
    return true
  }

  const trySave = async (printAfter = false) => {
    const keys = Object.keys(SEQ) as FieldKey[]
    setTouched(Object.fromEntries(keys.map((k) => [k, true])))
    const firstBad = keys.filter((k) => errors[k]).sort((a, b) => SEQ[a] - SEQ[b])[0]
    if (firstBad) {
      focusSeq(SEQ[firstBad])
      return
    }
    if ((await onSave(printAfter)) === true) {
      setTouched({})
      lorryInteractedRef.current = false
    }
  }

  // Enter moves to the next field; Enter on the last field saves.
  const hasRatesPanel = showRate || showAgreedRate
  // Tab order after the bill section: Bill rate (when shown), then Basic rate, then Agreed rate.
  const billRateSeq = showBillRate ? 11 : 0
  const basicSeq = 10 + (showBillRate ? 1 : 0) + 1
  const agreedSeq = basicSeq + (showRate ? 1 : 0)
  const lastSeq = hasRatesPanel && showRates ? (showAgreedRate ? agreedSeq : basicSeq) : showBillRate ? billRateSeq : 10
  const handleEnter = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter') return
    const target = e.target as HTMLElement
    const seqHost = target.closest<HTMLElement>('[data-seq]')
    if (!seqHost || !target.matches('input,select')) return
    if (target.closest('[role="listbox"]')) return
    e.preventDefault()
    const seq = Number(seqHost.dataset.seq)
    if (seq >= lastSeq) trySave()
    else focusSeq(seq + 1)
  }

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
      className="space-y-6 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
    >
      {/* Section 1: Vehicle & Consignment */}
      <Section title="Vehicle & Consignment">
        <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
          <Field label="Lorry no." error={visible('lorry')}>
            <input
              data-seq={1}
              autoFocus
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
              className={cn(inputClass(!!visible('lorry')), 'font-id tracking-wide')}
              autoComplete="off"
            />
          </Field>

          <Field label="Supplier" error={visible('party')}>
            <div data-seq={2}>
              <SearchableSelect
                options={partyOptions}
                value={values.partyId}
                onChange={(v) => {
                  onChange('partyId', v)
                  touch('party')
                }}
                onCommit={() => focusSeq(3)}
                placeholder="Search supplier"
                searchPlaceholder="Type name, code or city"
                error={visible('party')}
              />
            </div>
          </Field>

          <Field label="Grade" error={visible('grade')}>
            <div data-seq={3}>
              <SearchableSelect
                options={gradeOptions}
                value={values.qualityGradeId}
                onChange={(v) => {
                  onChange('qualityGradeId', v)
                  touch('grade')
                }}
                onCommit={() => focusSeq(4)}
                placeholder="Search grade"
                searchPlaceholder="Type grade name"
                error={visible('grade')}
              />
            </div>
          </Field>

          <Field
            label="Date"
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
              data-seq={7}
              type="date"
              value={values.transactionDate}
              max={today}
              onChange={(e) => onChange('transactionDate', e.target.value)}
              onBlur={() => touch('date')}
              className={cn(inputClass(!!visible('date')), 'font-mono tabular-nums')}
            />
          </Field>
        </div>
      </Section>

      {/* Section 2: Weighment & Live Calculation */}
      <Section title="Weighment (MT & kg)">
        <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-3">
          <Field label="Gross weight (MT)" error={visible('gross')}>
            <input
              data-seq={4}
              type="number"
              inputMode="decimal"
              step="0.001"
              min="0"
              value={values.grossWeightMt}
              onChange={(e) => onChange('grossWeightMt', num(e.target.value))}
              onBlur={() => touch('gross')}
              placeholder="0.000"
              className={cn(inputClass(!!visible('gross')), 'text-right font-mono tabular-nums')}
            />
          </Field>

          <Field
            label="Tare weight (MT)"
            error={visible('tare')}
            help={tareFilledFromVisit && !visible('tare') ? 'Filled from this lorry’s last visit.' : undefined}
          >
            <input
              data-seq={5}
              type="number"
              inputMode="decimal"
              step="0.001"
              min="0"
              value={values.tareWeightMt}
              onChange={(e) => onChange('tareWeightMt', num(e.target.value))}
              onBlur={() => touch('tare')}
              placeholder="0.000"
              className={cn(inputClass(!!visible('tare')), 'text-right font-mono tabular-nums')}
            />
          </Field>

          <Field
            label="Deduction (kg)"
            labelRight={
              <span className="font-mono text-xs text-slate-600 tabular-nums">
                {deductionMt.toFixed(3)} MT
              </span>
            }
            error={visible('deduction')}
            help="Moisture or dirt. Taken off net weight."
          >
            <input
              data-seq={6}
              type="number"
              inputMode="numeric"
              step="1"
              min="0"
              value={values.deductionValue}
              onChange={(e) => onChange('deductionValue', num(e.target.value))}
              onBlur={() => touch('deduction')}
              placeholder="0"
              className={cn(inputClass(!!visible('deduction')), 'text-right font-mono tabular-nums')}
            />
          </Field>
        </div>

        {/* Live calculation strip: Gross (MT) - Tare (MT) - (Deduction kg / 1000) */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] text-slate-700 tabular-nums"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              Gross <strong className="font-mono font-semibold text-slate-900">{gross.toFixed(3)} MT</strong>
            </span>
            <span className="text-slate-400">−</span>
            <span>
              Tare <strong className="font-mono font-semibold text-slate-900">{tare.toFixed(3)} MT</strong>
            </span>
            <span className="text-slate-400">−</span>
            <span>
              Deduction{' '}
              <strong className="font-mono font-semibold text-slate-900">
                {safeDeductionKg.toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg
              </strong>{' '}
              <span className="font-mono text-xs text-slate-600">({deductionMt.toFixed(3)} MT)</span>
            </span>
          </div>
          <div className="flex items-baseline gap-2 rounded-md bg-primary-50 px-3 py-1 text-primary ring-1 ring-primary-200">
            <span className="text-xs font-semibold uppercase tracking-wide">Net</span>
            <strong className="font-mono text-base font-bold text-primary-700">
              {netWeightMt.toFixed(3)} MT
            </strong>
            <span className="font-mono text-xs text-primary-600">
              ({Math.round(netWeightMt * 1000).toLocaleString('en-IN')} kg)
            </span>
          </div>
        </div>
      </Section>

      {/* Section 3: Allocation & Bill Details */}
      <Section title="Godown & Bill Details">
        <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
          <Field
            label={BILL_TYPE_LABEL}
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
                <span className="text-xs font-medium text-slate-500">{NOT_SET}</span>
              )
            }
          >
            <div data-seq={8}>
              <Segmented<BillType> name="billType" labelledBy="inward-bill-type-label" value={values.billType} options={['NC', 'C']} onChange={(v) => onChange('billType', v)} />
            </div>
          </Field>

          <Field label={BILL_TO_LABEL} labelId="inward-bill-to-label" help={BILL_TO_HELP}>
            <div data-seq={9}>
              <Segmented<BillTo> name="billTo" labelledBy="inward-bill-to-label" value={values.billTo} options={['Ship to', 'Godown']} onChange={(v) => onChange('billTo', v)} />
            </div>
          </Field>

          {values.billTo === 'Godown' ? (
            <Field label="Godown bay" help="Where this load is unloaded.">
              <div data-seq={10}>
                <SearchableSelect
                  options={BAYS.map((b) => ({ value: b, label: b }))}
                  value={values.targetYardLot}
                  onChange={(v) => onChange('targetYardLot', v as YardLot)}
                  placeholder="Search godown bay"
                  searchPlaceholder="Type bay name"
                />
              </div>
            </Field>
          ) : (
            <Field label="Ship to" error={visible('shipTo')} help="Consignee name or delivery address.">
              <input
                data-seq={10}
                value={values.shipToAddress}
                onChange={(e) => onChange('shipToAddress', e.target.value)}
                onBlur={() => touch('shipTo')}
                placeholder="Consignee / address"
                maxLength={200}
                className={inputClass(!!visible('shipTo'))}
                autoComplete="off"
              />
            </Field>
          )}

          {showBillRate && (
            <Field label={billRateLabel(rateUnit)} htmlFor="inward-bill-rate" help={BILL_RATE_HELP}>
              <input
                id="inward-bill-rate"
                data-seq={billRateSeq}
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={values.billRate ?? ''}
                onChange={(e) => onChange('billRate', num(e.target.value))}
                placeholder="0"
                className={cn(inputClass(false), 'text-right font-mono tabular-nums')}
              />
            </Field>
          )}
        </div>
      </Section>

      {/* Section 4: Optional transporter, challan & rates */}
      <div className="space-y-3 border-t border-slate-100 pt-3">
        <div>
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="text-sm font-medium text-primary hover:underline"
            aria-expanded={showMore}
          >
            {showMore ? 'Hide transporter & challan details' : 'Add transporter or challan no. (optional)'}
          </button>
          {showMore && (
            <div className="mt-3 grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
              <Field label={TRANSPORTER_LABEL} htmlFor="inward-transporter" help="Leave empty for your own lorry.">
                <SearchableSelect
                  id="inward-transporter"
                  options={transporterOptions}
                  value={values.transporterName}
                  onChange={(v) => onChange('transporterName', v)}
                  placeholder="Search transporter"
                  searchPlaceholder="Type transporter name"
                />
              </Field>
              <Field label={CHALLAN_LABEL} htmlFor="inward-challan-no">
                <input
                  id="inward-challan-no"
                  value={values.supplierChallanNo}
                  onChange={(e) => onChange('supplierChallanNo', e.target.value)}
                  className={cn(inputClass(false), 'font-mono')}
                  autoComplete="off"
                />
              </Field>
            </div>
          )}
        </div>

        {hasRatesPanel && (
          <div>
            <button
              type="button"
              onClick={() => setShowRates((v) => !v)}
              className="text-sm font-medium text-primary hover:underline"
              aria-expanded={showRates}
            >
              {showRates ? 'Hide rates' : 'Add rates (optional)'}
            </button>
            {showRates && (
              <div className="mt-3 grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
                {showRate && (
                  <Field label="Basic rate (₹/kg)" help="Base price before any bill adjustment.">
                    <input
                      data-seq={basicSeq}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={values.basicRatePerKg ?? ''}
                      onChange={(e) => onChange('basicRatePerKg', num(e.target.value))}
                      placeholder="0"
                      className={cn(inputClass(false), 'text-right font-mono tabular-nums')}
                    />
                  </Field>
                )}

                {showAgreedRate && (
                  <Field label="Agreed rate (₹/kg)" help={rateHint ?? 'The price agreed with the supplier. Leave empty if not known yet.'}>
                    <input
                      data-seq={agreedSeq}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={values.saudaRatePerMt === '' || values.saudaRatePerMt == null ? '' : Math.round(Number(values.saudaRatePerMt)) / 1000}
                      onChange={(e) => {
                        const kg = num(e.target.value)
                        onChange('saudaRatePerMt', kg === '' ? '' : Math.round(Number(kg) * 100000) / 100)
                      }}
                      placeholder="0"
                      className={cn(inputClass(false), 'text-right font-mono tabular-nums')}
                    />
                  </Field>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {submitError && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{submitError}</p>}

      <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
        <button
          type="button"
          onClick={() => {
            setTouched({})
            lorryInteractedRef.current = false
            setShowRates(false)
            onClear()
            focusSeq(1)
          }}
          className="h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Clear
        </button>
        <button
          type="button"
          disabled={isSubmitting}
          onClick={() => trySave(true)}
          className="h-10 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
        >
          Save and print slip
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-6 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-60"
        >
          {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>{isSubmitting ? 'Saving' : 'Save'}</span>
        </button>
      </div>
    </form>
  )
}
