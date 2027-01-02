import { Fragment, useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { Dialog as Window } from '@components/ui/Dialog'
import { button, input } from '@components/ui/styles'
import { cn } from '@lib/utils'
import { NOT_AVAILABLE } from '@lib/payables'

const ring = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary'
export const btn = button('outline', 'px-3')
export const primaryBtn = button('main', 'px-3')
export const linkBtn = cn('cursor-pointer rounded text-left font-medium text-primary underline-offset-2 hover:underline', ring)
export const field = input(false, 'px-2.5 disabled:bg-slate-50 disabled:text-slate-600 md:h-9')
export const filterBar = 'no-print z-30 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3'
/*
 * The ledgers have more columns than a laptop screen is wide. Between a phone (cards) and 1800px, the lesser columns
 * are stacked into one cell, so amount, paid and balance need no sideways scrolling. Cards, wide screens and print
 * keep every column: these rules are for the screen only.
 */
/** A column that is stacked into another one on a laptop. */
export const wideOnly = '[@media_screen_and_(min-width:768px)_and_(max-width:1799px)]:hidden'
/** The stacked column that stands in for them. */
export const laptopOnly = 'card-hide hidden [@media_screen_and_(min-width:768px)_and_(max-width:1799px)]:table-cell'
/** Lets a label and its amount go on two lines on a laptop. */
export const laptopWrap = '[@media_screen_and_(min-width:768px)_and_(max-width:1799px)]:whitespace-normal'
export const tableBox = 'overflow-x-auto rounded-xl border border-slate-200 bg-white [@media_screen_and_(min-width:768px)_and_(max-width:1799px)]:[&_:is(td,th)]:px-1.5'
export const headRow = 'bg-slate-50 text-sm text-slate-700'
export const th = 'px-2 py-2.5 text-left font-medium'
export const thr = 'px-2 py-2.5 text-right font-medium'
export const td = 'px-2 py-2 align-top'
export const tdr = 'whitespace-nowrap px-2 py-2 text-right align-top tabular-nums'
export const sub = 'block text-[13px] font-normal text-slate-600'

const TONES = {
  pay: 'border-blue-200 bg-blue-50 text-blue-700',
  recover: 'border-red-200 bg-red-50 text-red-700',
  warn: 'border-amber-200 bg-amber-50 text-amber-800',
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  plain: 'border-slate-300 bg-slate-50 text-slate-700',
}
export function Chip({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[13px] font-medium tabular-nums', TONES[tone])}>{children}</span>
}

/** A figure that cannot be worked out, with the reason. Never a 0. "relative" keeps the hidden text inside a scrolling table. */
export function Unknown({ why }: { why: string }) {
  return <span className="relative text-amber-800" title={why}>{NOT_AVAILABLE}<span className="sr-only">: {why}</span></span>
}

export function Kpi({ label, value, note, accent }: { label: string; value: ReactNode; note?: ReactNode; accent?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-[13px] text-slate-600">{label}</p>
      <p className={cn('mt-1 text-lg font-semibold tabular-nums text-slate-900', accent)}>{value}</p>
      {note && <p className="mt-0.5 text-[13px] tabular-nums text-slate-600">{note}</p>}
    </div>
  )
}

export function Notice({ children }: { children: ReactNode }) {
  return <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">{children}</div>
}

/** Several small figures in one cell, each with its name. */
export function Stack({ items }: { items: [label: string, figure: ReactNode][] }) {
  return (
    <span className="grid grid-cols-[auto_auto] justify-end gap-x-2 text-[13px] font-normal">
      {items.map(([label, figure]) => <Fragment key={label}><span className="text-slate-600">{label}</span><span>{figure}</span></Fragment>)}
    </span>
  )
}

interface SortProps { label: string; active: boolean; desc: boolean; onSort: () => void }
export function SortButton({ label, active, desc, onSort }: SortProps) {
  return (
    <button type="button" onClick={onSort} className={cn('print-keep inline-flex cursor-pointer items-center gap-1 rounded hover:text-slate-950', ring)}>
      {label}
      {active && (desc ? <ArrowDown className="h-3 w-3" aria-hidden="true" /> : <ArrowUp className="h-3 w-3" aria-hidden="true" />)}
    </button>
  )
}

export function SortTh({ left, className, ...sort }: SortProps & { left?: boolean; className?: string }) {
  return (
    <th scope="col" aria-sort={sort.active ? (sort.desc ? 'descending' : 'ascending') : 'none'} className={cn(left ? th : thr, className)}>
      <SortButton {...sort} />
    </th>
  )
}

/** The shared window. It asks before typed data is lost. */
export function Dialog({ title, subtitle, busy, onClose, children }: { title: string; subtitle?: string; busy: boolean; onClose: () => void; children: ReactNode }) {
  const [typed, setTyped] = useState(false)
  return (
    <Window open wide title={title} description={subtitle} dirty={typed} busy={busy} onClose={onClose}>
      <div onChange={() => setTyped(true)}>{children}</div>
    </Window>
  )
}

export function Labelled({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-800">{label}</label>
      {children(id)}
    </div>
  )
}

/** Filters live in the page address, so a link shares the view. An empty value leaves the address. */
export function useAddress() {
  const [params, setParams] = useSearchParams()
  const set = useCallback((patch: Record<string, string | null>) => {
    setParams((old) => {
      const next = new URLSearchParams(old)
      if (!('page' in patch)) next.delete('page')
      for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k) }
      return next
    }, { replace: true })
  }, [setParams])
  const clear = useCallback(() => setParams(new URLSearchParams(), { replace: true }), [setParams])
  return { get: (k: string) => params.get(k), set, clear, any: params.size > 0 }
}

/** Search box that waits for a pause in typing. */
export function SearchBox({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  useEffect(() => {
    if (text.trim() === value) return
    const t = setTimeout(() => onChange(text.trim()), 300)
    return () => clearTimeout(t)
  }, [text, value, onChange])
  return (
    <label className="w-full text-sm font-medium text-slate-800 sm:w-52">
      {label}
      <input type="search" value={text} maxLength={60} onChange={(e) => setText(e.target.value)} className={cn(field, 'mt-1 block font-normal')} />
    </label>
  )
}
