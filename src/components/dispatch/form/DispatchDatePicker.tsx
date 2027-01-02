import { useState, useMemo, useRef, useEffect } from 'react'
import {
  format,
  isSameDay,
  addMonths,
  subMonths,
  subDays,
  eachDayOfInterval,
  startOfMonth,
  endOfMonth,
  isToday,
} from 'date-fns'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react'
import { Field } from '@components/ui/Field'
import { FIELD_LABELS } from '@lib/fieldLabels'
import { day as dayClass, iconButton } from '@components/ui/styles'
import { cn } from '@lib/utils'

export interface DispatchDatePickerProps {
  label?: string
  required?: boolean
  value: string
  onChange: (dateStr: string) => void
  error?: string
  className?: string
}

/** Today and Yesterday, under the date. */
const quick = (on: boolean) =>
  cn('inline-flex h-11 cursor-pointer items-center rounded-md px-2 text-[13px] font-medium text-primary hover:underline md:h-7', on && 'bg-primary-50 font-semibold')

export function DispatchDatePicker({
  label = FIELD_LABELS.date,
  required = true,
  value,
  onChange,
  error,
  className,
}: DispatchDatePickerProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  const dateValue = useMemo(() => {
    try {
      if (!value) return new Date()
      const d = new Date(value)
      return isNaN(d.getTime()) ? new Date() : d
    } catch {
      return new Date()
    }
  }, [value])

  const [currentMonth, setCurrentMonth] = useState<Date>(dateValue)

  useEffect(() => {
    setCurrentMonth(dateValue)
  }, [dateValue])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleClickOutside)
      return () => document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [open])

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

  const formattedDisplay = useMemo(() => {
    try {
      return format(dateValue, 'EEEE, dd MMM yyyy')
    } catch {
      return value
    }
  }, [dateValue, value])

  const handleSelectDate = (date: Date) => {
    const dateStr = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    if (dateStr > today) {
      return
    }
    onChange(dateStr)
    setOpen(false)
  }

  return (
    <div ref={ref} className={cn('relative', className)}>
      <Field label={label} htmlFor="dispatch-date" required={required} error={error}>
        <div className="relative">
          <button
            id="dispatch-date"
            type="button"
            onClick={() => {
              const initialPickerDate = dateValue && dateValue.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) <= today
                ? dateValue
                : new Date()
              setCurrentMonth(initialPickerDate)
              setOpen(!open)
            }}
            className={cn(
              'w-full h-11 md:h-10 px-3 border rounded-lg flex items-center justify-between transition-colors bg-white cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 text-sm',
              error
                ? 'border-red-500'
                : open
                ? 'border-primary ring-2 ring-primary/25'
                : 'border-slate-300 hover:border-slate-400'
            )}
          >
            <div className="flex items-center gap-2.5 truncate">
              <CalendarDays className="h-4 w-4 text-slate-500 shrink-0" />
              <span className="text-slate-900 truncate">
                {formattedDisplay}
              </span>
            </div>

          </button>

          {/* Quick Date Chips below */}
          <div className="mt-1 flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleSelectDate(new Date())}
              className={quick(isSameDay(dateValue, new Date()))}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => handleSelectDate(subDays(new Date(), 1))}
              className={quick(isSameDay(dateValue, subDays(new Date(), 1)))}
            >
              Yesterday
            </button>
          </div>

          {/* Popover Calendar */}
          {open && (
            <div className="absolute left-0 top-full mt-1.5 z-50 bg-white rounded-xl shadow-xl border border-slate-200 p-3 w-72 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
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
                        : 'hover:bg-slate-100 text-slate-600 cursor-pointer'
                    )}
                    aria-label="Next month"
                    title={isNextMonthInFuture ? 'Future months are disabled' : 'Next month'}
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center mb-1">
                {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                  <span key={d} className="text-xs font-medium text-slate-600">
                    {d}
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1">
                {calendarDays.map((day) => {
                  const dayStr = day.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
                  const isFuture = dayStr > today
                  const isSelected = isSameDay(day, dateValue)
                  const isCurrentDay = isToday(day)

                  return (
                    <button
                      key={day.toISOString()}
                      type="button"
                      disabled={isFuture}
                      onClick={() => {
                        if (isFuture) return
                        handleSelectDate(day)
                      }}
                      aria-label={format(day, 'dd MMM yyyy')}
                      className={dayClass(isFuture ? 'off' : isSelected ? 'on' : isCurrentDay ? 'today' : 'plain')}
                    >
                      {format(day, 'd')}
                    </button>
                  )
                })}
              </div>

              <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => handleSelectDate(new Date())}
                  className="inline-flex h-11 items-center px-1 text-sm font-medium text-primary hover:underline cursor-pointer md:h-9"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close the calendar"
                  className={iconButton()}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </Field>
    </div>
  )
}

export default DispatchDatePicker
