import { useState, useRef, useEffect, useMemo } from 'react'
import { Controller, type Control, type UseFormSetValue, type UseFormRegister, type FieldErrors } from 'react-hook-form'
import {
  format,
  isToday,
  addMonths,
  subMonths,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  isSameDay,
} from 'date-fns'
import { Calendar as CalendarIcon, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { day as dayClass, iconButton, input } from '@components/ui/styles'
import { cn } from '@lib/utils'
import { FormSection } from '../FormSection'
import { StatusToggle } from '../fields/StatusToggle'
import { SearchableSelect } from '../../SearchableSelect'
import { WeightInputField } from '../../WeightInputField'
import type { TransactionFormData } from '../../TransactionForm'

export interface BasicInfoSectionProps {
  control: Control<TransactionFormData>
  register: UseFormRegister<TransactionFormData>
  setValue: UseFormSetValue<TransactionFormData>
  errors: FieldErrors<TransactionFormData>
  watchedDate: Date
  watchedStatus: 'completed' | 'draft'
  partyOptions: Array<{ value: string; label: string; sublabel?: string; badge?: string }>
  qualityOptions: Array<{ value: string; label: string; sublabel?: string; badge?: string }>
  vehicleOptions: Array<{ value: string; label: string; sublabel?: string; badge?: string }>
  isSaving?: boolean
  isEditing?: boolean
  onOpenPartyModal: () => void
  onOpenQualityModal: () => void
}

const LABEL = 'block text-sm font-medium text-slate-800'

export function BasicInfoSection({
  control,
  register,
  setValue,
  errors,
  watchedDate,
  watchedStatus,
  partyOptions,
  qualityOptions,
  vehicleOptions,
  isSaving = false,
  isEditing = false,
  onOpenPartyModal,
  onOpenQualityModal,
}: BasicInfoSectionProps) {
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [currentMonth, setCurrentMonth] = useState(new Date())
  const calendarRef = useRef<HTMLDivElement>(null)

  // Close calendar popover on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (calendarRef.current && !calendarRef.current.contains(e.target as Node)) {
        setCalendarOpen(false)
      }
    }
    if (calendarOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [calendarOpen])

  const today = useMemo(() => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), [])

  const isNextMonthInFuture = useMemo(() => {
    const nextMonthStart = startOfMonth(addMonths(currentMonth, 1))
    return nextMonthStart.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) > today
  }, [currentMonth, today])

  const calendarDays = useMemo(() => {
    const start = startOfMonth(currentMonth)
    const end = endOfMonth(currentMonth)
    return eachDayOfInterval({ start, end })
  }, [currentMonth])

  const handleSetToday = () => {
    const today = new Date()
    setValue('transaction_date', today, { shouldValidate: true })
    setCurrentMonth(today)
    setCalendarOpen(false)
  }

  return (
    <FormSection
      title="Consignment Source & Inward Receipt"
      subtitle="Supplier details, scrap grade, incoming lorry, and weighbridge inward receipt"
    >
      {/* Row 1: Transaction Date (1 col) | Bill No (1 col) | Status (1 col) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Transaction Date Picker */}
        <div className="space-y-1.5" ref={calendarRef}>
          <label htmlFor="inward-edit-date" className={LABEL}>
              Transaction date <span className="text-red-600">*</span>
            </label>

          <div className="relative">
            <button
              id="inward-edit-date"
              type="button"
              disabled={isSaving}
              onClick={() => {
                const initialPickerDate = watchedDate && watchedDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) <= today
                  ? watchedDate
                  : new Date()
                setCurrentMonth(initialPickerDate)
                setCalendarOpen(!calendarOpen)
              }}
              className={cn(
                'w-full h-11 md:h-10 px-3 border rounded-lg text-sm flex items-center justify-between transition-colors duration-150 cursor-pointer text-left bg-white',
                calendarOpen
                  ? 'border-primary ring-2 ring-primary/25'
                  : 'border-slate-300 hover:border-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25',
                isSaving && 'bg-zinc-50 opacity-60 cursor-not-allowed'
              )}
            >
              <div className="flex items-center gap-2 truncate">
                <CalendarIcon className="h-4 w-4 text-slate-500 shrink-0" />
                <span className="text-zinc-900 font-medium text-sm truncate">
                  {watchedDate ? format(watchedDate, 'dd MMM yyyy') : 'Select date'}
                </span>
              </div>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            </button>

            {/* Calendar Popover */}
            {calendarOpen && (
              <div className="absolute left-0 top-full mt-1.5 z-50 bg-white rounded-xl shadow-xl border border-zinc-200 p-3 w-72 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-zinc-100">
                  <span className="text-sm font-semibold text-slate-900">
                    {format(currentMonth, 'MMMM yyyy')}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}
                      aria-label="Previous month" className={iconButton()}
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={isNextMonthInFuture}
                      onClick={() => !isNextMonthInFuture && setCurrentMonth(addMonths(currentMonth, 1))}
                      className={cn(
                        iconButton(),
                        isNextMonthInFuture
                          ? 'pointer-events-none opacity-30'
                          : 'hover:bg-zinc-100 text-zinc-600 cursor-pointer'
                      )}
                      aria-label="Next month"
                    title={isNextMonthInFuture ? 'Future months are disabled' : 'Next month'}
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Day Names */}
                <div className="grid grid-cols-7 gap-1 text-center mb-1">
                  {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                    <span key={d} className="text-xs font-medium text-slate-600">
                      {d}
                    </span>
                  ))}
                </div>

                {/* Day Grid */}
                <div className="grid grid-cols-7 gap-1">
                  {calendarDays.map((day) => {
                    const dayStr = day.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
                    const isFuture = dayStr > today
                    const isSelected = watchedDate && isSameDay(day, watchedDate)
                    const isCurrentDay = isToday(day)

                    return (
                      <button
                        key={day.toISOString()}
                        type="button"
                        disabled={isFuture}
                        onClick={() => {
                          if (isFuture) return
                          setValue('transaction_date', day, { shouldValidate: true })
                          setCalendarOpen(false)
                        }}
                        aria-label={format(day, 'dd MMM yyyy')}
                      className={dayClass(isFuture ? 'off' : isSelected ? 'on' : isCurrentDay ? 'today' : 'plain')}
                      >
                        {format(day, 'd')}
                      </button>
                    )
                  })}
                </div>

                {/* Quick Today Button */}
                <div className="pt-2 mt-2 border-t border-zinc-100 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={handleSetToday}
                    className="inline-flex h-11 cursor-pointer items-center px-1 text-sm font-medium text-primary hover:underline md:h-9"
                  >
                    Set to Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalendarOpen(false)}
                    className="inline-flex h-11 cursor-pointer items-center px-1 text-sm text-slate-600 hover:text-slate-900 md:h-9"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Under-field helper and today link */}
          <div className="flex items-center justify-between text-[13px] text-slate-600">
            <span className="truncate">
              {watchedDate ? format(watchedDate, 'EEEE, dd MMMM yyyy') : 'No date'}
            </span>
            <button
              type="button"
              onClick={handleSetToday}
              className="ml-1 inline-flex h-11 shrink-0 cursor-pointer items-center font-medium text-primary hover:underline md:h-7"
            >
              [Today]
            </button>
          </div>
        </div>

        {/* Bill / Invoice Number */}
        <div className="space-y-1.5">
          <label htmlFor="bill_number" className={LABEL}>
              Bill / invoice no.
            </label>

          <input
            id="bill_number"
            type="text"
            disabled={isSaving}
            placeholder="e.g. INV-2026-1051"
            {...register('bill_number')}
            className={input(false, 'font-id disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600')}
          />

          {!isEditing && <p className="text-[13px] text-slate-600">Leave blank to auto-generate</p>}
        </div>

        {/* Record Status Toggle */}
        <StatusToggle
          value={watchedStatus}
          onChange={(val) => setValue('status', val, { shouldValidate: true })}
          disabled={isSaving}
        />
      </div>

      {/* Row 2: From Party & Quality */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* From Party Dropdown */}
        <div className="space-y-1.5">
          <label htmlFor="inward-edit-party" className={LABEL}>
              From party <span className="text-red-600">*</span>
            </label>

          <Controller
            name="party_id"
            control={control}
            render={({ field }) => (
              <SearchableSelect
                options={partyOptions}
                value={field.value}
                onChange={field.onChange}
                id="inward-edit-party"
                placeholder="Select vendor / supplier..."
                searchPlaceholder="Search party name, code, city..."
                error={errors.party_id?.message}
                disabled={isSaving}
                footerLink={{
                  label: '+ Register New Party Profile',
                  onClick: onOpenPartyModal,
                }}
              />
            )}
          />
        </div>

        {/* Quality / Grade Dropdown */}
        <div className="space-y-1.5">
          <label htmlFor="inward-edit-grade" className={LABEL}>
              Quality / grade <span className="text-red-600">*</span>
            </label>

          <Controller
            name="quality_id"
            control={control}
            render={({ field }) => (
              <SearchableSelect
                options={qualityOptions}
                value={field.value}
                onChange={field.onChange}
                id="inward-edit-grade"
                placeholder="Select scrap grade / technical spec..."
                searchPlaceholder="Search grade name, code, category..."
                error={errors.quality_id?.message}
                disabled={isSaving}
                footerLink={{
                  label: '+ Configure New Grade',
                  onClick: onOpenQualityModal,
                }}
              />
            )}
          />
        </div>
      </div>

      {/* Row 3: Lorry no. (In) & Inward Weight (MT) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Lorry no. (In) */}
        <div className="space-y-1.5">
          <label htmlFor="inward-edit-lorry" className={LABEL}>
              Inward lorry number
            </label>

          <Controller
            name="vehicle_in_id"
            control={control}
            render={({ field }) => (
              <SearchableSelect
                options={vehicleOptions}
                value={field.value || ''}
                onChange={field.onChange}
                id="inward-edit-lorry"
                placeholder="e.g. MH 12 EW 4171 (search or type)..."
                searchPlaceholder="Search lorry plate or type new number..."
                allowCustom={true}
                disabled={isSaving}
              />
            )}
          />
        </div>

        {/* Inward Weight */}
        <div>
          <Controller
            name="inward_weight"
            control={control}
            render={({ field }) => (
              <WeightInputField
                label="Inward weight (MT)"
                name={field.name}
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={errors.inward_weight?.message}
                disabled={isSaving}
                hint="Supplier weighbridge net receipt"
              />
            )}
          />
        </div>
      </div>
    </FormSection>
  )
}

export default BasicInfoSection
