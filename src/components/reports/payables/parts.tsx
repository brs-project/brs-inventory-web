import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, X } from 'lucide-react'
import { cn } from '@lib/utils'
import { NOT_AVAILABLE } from '@lib/payables'

const ring = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40'
export const btn = cn('inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50', ring)
export const primaryBtn = cn('inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-emerald-700 px-3 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50', ring)
export const linkBtn = cn('cursor-pointer text-left font-medium text-emerald-800 underline-offset-2 hover:underline', ring)
export const field = cn('h-9 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-400', ring)
export const filterBar = 'no-print z-30 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm'
export const tableBox = 'overflow-x-auto rounded-xl border border-slate-200 bg-white'
export const headRow = 'bg-slate-50 text-xs text-slate-600'
export const th = 'px-2.5 py-2.5 text-left font-medium'
export const thr = 'whitespace-nowrap px-2.5 py-2.5 text-right font-medium'
export const td = 'px-2.5 py-2 align-top'
export const tdr = 'whitespace-nowrap px-2.5 py-2 text-right align-top tabular-nums'
export const sub = 'block text-xs font-normal text-slate-500'

const TONES = {
  pay: 'border-blue-200 bg-blue-50 text-blue-700',
  recover: 'border-red-200 bg-red-50 text-red-700',
  warn: 'border-amber-200 bg-amber-50 text-amber-800',
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  plain: 'border-slate-300 bg-slate-50 text-slate-700',
}
export function Chip({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums', TONES[tone])}>{children}</span>
}

/** A figure that cannot be worked out, with the reason. Never a 0. "relative" keeps the hidden text inside a scrolling table. */
export function Unknown({ why }: { why: string }) {
  return <span className="relative text-amber-800" title={why}>{NOT_AVAILABLE}<span className="sr-only">: {why}</span></span>
}

export function Kpi({ label, value, note, accent }: { label: string; value: ReactNode; note?: ReactNode; accent?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={cn('mt-1 text-lg font-semibold tabular-nums text-slate-900', accent)}>{value}</p>
      {note && <p className="mt-0.5 text-xs tabular-nums text-slate-500">{note}</p>}
    </div>
  )
}

export function Notice({ children }: { children: ReactNode }) {
  return <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">{children}</div>
}

export function SortTh({ label, active, desc, onSort, left }: { label: string; active: boolean; desc: boolean; onSort: () => void; left?: boolean }) {
  return (
    <th scope="col" aria-sort={active ? (desc ? 'descending' : 'ascending') : 'none'} className={left ? th : thr}>
      <button type="button" onClick={onSort} className={cn('print-keep inline-flex cursor-pointer items-center gap-1 hover:text-slate-900', ring)}>
        {label}
        {active && (desc ? <ArrowDown className="h-3 w-3" aria-hidden="true" /> : <ArrowUp className="h-3 w-3" aria-hidden="true" />)}
      </button>
    </th>
  )
}

export function Dialog({ title, subtitle, busy, onClose, children }: { title: string; subtitle?: string; busy: boolean; onClose: () => void; children: ReactNode }) {
  const id = useId()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])
  // On the body, so the page's own spacing cannot shift it.
  return createPortal(
    <div className="no-print fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby={id} className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-xl border border-slate-200 bg-white shadow-lg">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div className="min-w-0">
            <h2 id={id} className="text-lg font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="truncate text-sm text-slate-600">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className={cn('cursor-pointer rounded-md p-1 text-slate-600 hover:bg-slate-100', ring)}><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export function Labelled({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">{label}</label>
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
    <label className="text-xs text-slate-500">
      {label}
      <input type="search" value={text} maxLength={60} onChange={(e) => setText(e.target.value)} className={cn(field, 'mt-1 block w-44')} />
    </label>
  )
}
