import { useEffect, useMemo, useRef, useState } from 'react'
import {
  addDays,
  addMonths,
  endOfMonth,
  format,
  parseISO,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
} from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@lib/utils'

export interface DateRange {
  /** yyyy-MM-dd, India time */
  from: string
  to: string
}

interface DateRangePickerProps {
  /** null means no dates chosen (show everything). Needs onClear. */
  value: DateRange | null
  onChange: (range: DateRange) => void
  /** Adds an "All dates" choice that calls this. */
  onClear?: () => void
  label?: string
  /** A single 36px row with no label above it, for filter bars. */
  compact?: boolean
  /** For a picker at the right edge of the page: the window opens towards the left. */
  alignRight?: boolean
  className?: string
}

const ISO = 'yyyy-MM-dd'
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

/** Today's date in India, as yyyy-MM-dd. Never later than this can be picked. */
export function todayIST(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

function show(iso: string) {
  return format(parseISO(iso), 'd MMM yyyy')
}

/**
 * Pick a from and to date in one popover. Two clicks choose the range.
 * Future dates are disabled. Esc or a click outside closes it.
 */
export function DateRangePicker({ value, onChange, onClear, label = 'Date range', compact, alignRight, className }: DateRangePickerProps) {
  const today = todayIST()
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(() => startOfMonth(parseISO(value?.to || today)))
  const [anchor, setAnchor] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  function close() {
    setOpen(false)
    setAnchor(null)
    setHover(null)
  }

  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(month), { weekStartsOn: 1 })
    const end = endOfMonth(month)
    const out: string[] = []
    for (let d = start; d <= end || out.length % 7 !== 0; d = addDays(d, 1)) out.push(format(d, ISO))
    return out
  }, [month])

  const pick = (iso: string) => {
    if (iso > today) return
    if (!anchor) {
      setAnchor(iso)
      return
    }
    const [from, to] = iso < anchor ? [iso, anchor] : [anchor, iso]
    onChange({ from, to })
    close()
  }

  const preset = (from: string, to: string) => {
    onChange({ from, to })
    close()
  }
  const now = parseISO(today)
  const presets: { label: string; from: string; to: string }[] = [
    { label: 'Today', from: today, to: today },
    { label: 'Yesterday', from: format(subDays(now, 1), ISO), to: format(subDays(now, 1), ISO) },
    { label: 'This week', from: format(startOfWeek(now, { weekStartsOn: 1 }), ISO), to: today },
    { label: 'Last 30 days', from: format(subDays(now, 29), ISO), to: today },
    { label: 'This month', from: format(startOfMonth(now), ISO), to: today },
    {
      label: 'Last month',
      from: format(startOfMonth(subMonths(now, 1)), ISO),
      to: format(endOfMonth(subMonths(now, 1)), ISO),
    },
  ]

  // While the first click is made, preview the range up to the hovered day.
  const lo = anchor ? (hover && hover < anchor ? hover : anchor) : value?.from ?? ''
  const hi = anchor ? (hover && hover > anchor ? hover : anchor) : value?.to ?? ''
  const summary = !value ? 'All dates' : value.from === value.to ? show(value.from) : `${show(value.from)} – ${show(value.to)}`

  return (
    <div ref={ref} className={cn('relative', className)}>
      {!compact && <span className="mb-1 block text-sm font-medium text-slate-700">{label}</span>}
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setMonth(startOfMonth(parseISO(value?.to || today)))
          setOpen((o) => !o)
        }}
        className={cn(compact ? 'h-9' : 'h-10', 'w-full min-w-[200px] cursor-pointer rounded-md border border-slate-300 bg-white px-3 text-left text-sm tabular-nums text-slate-900 hover:border-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30')}
        aria-label={label}
      >
        {summary}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={label}
          className={cn('absolute left-0 top-full z-40 mt-1 flex w-[440px] max-w-[92vw] rounded-xl border border-slate-200 bg-white shadow-lg', alignRight && 'md:left-auto md:right-0')}
        >
          <ul className="w-[130px] shrink-0 space-y-0.5 border-r border-slate-200 p-2">
            {onClear && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    onClear()
                    close()
                  }}
                  className={cn(
                    'w-full cursor-pointer rounded px-2 py-1.5 text-left text-sm hover:bg-slate-100',
                    !value ? 'font-semibold text-indigo-700' : 'text-slate-800'
                  )}
                >
                  All dates
                </button>
              </li>
            )}
            {presets.map((p) => (
              <li key={p.label}>
                <button
                  type="button"
                  onClick={() => preset(p.from, p.to)}
                  className={cn(
                    'w-full cursor-pointer rounded px-2 py-1.5 text-left text-sm hover:bg-slate-100',
                    value && value.from === p.from && value.to === p.to ? 'font-semibold text-indigo-700' : 'text-slate-800'
                  )}
                >
                  {p.label}
                </button>
              </li>
            ))}
          </ul>

          <div className="flex-1 p-3">
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setMonth(subMonths(month, 1))}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded hover:bg-slate-100"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="text-sm font-semibold text-slate-900">{format(month, 'MMMM yyyy')}</span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setMonth(addMonths(month, 1))}
                disabled={format(addMonths(month, 1), 'yyyy-MM') > today.slice(0, 7)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-7 text-center text-xs text-slate-600">
              {WEEKDAYS.map((d) => (
                <span key={d} className="py-1">{d}</span>
              ))}
            </div>
            <div className="grid grid-cols-7" onMouseLeave={() => setHover(null)}>
              {days.map((iso) => {
                const inMonth = iso.slice(0, 7) === format(month, 'yyyy-MM')
                const future = iso > today
                const inRange = iso >= lo && iso <= hi
                const edge = iso === lo || iso === hi
                return (
                  <button
                    key={iso}
                    type="button"
                    disabled={future}
                    onClick={() => pick(iso)}
                    onMouseEnter={() => anchor && setHover(iso)}
                    aria-label={show(iso)}
                    aria-pressed={edge}
                    className={cn(
                      'h-8 cursor-pointer text-sm tabular-nums',
                      !inMonth && 'text-slate-400',
                      inMonth && !inRange && 'text-slate-900 hover:bg-slate-100',
                      inRange && !edge && 'bg-indigo-50 text-slate-900',
                      edge && 'rounded bg-indigo-600 font-medium text-white',
                      future && 'cursor-not-allowed text-slate-300 hover:bg-transparent'
                    )}
                  >
                    {Number(iso.slice(8))}
                  </button>
                )
              })}
            </div>
            <p className="mt-2 text-sm text-slate-600">
              {anchor ? `From ${show(anchor)}. Pick the last day.` : 'Pick the first day, then the last day.'}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
