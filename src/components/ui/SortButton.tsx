import type { ReactNode } from 'react'
import { ChevronDown, ChevronUp, ChevronsUpDown } from 'lucide-react'
import type { SortDir } from '@lib/sort'
import { cn } from '@lib/utils'

/** A table heading that sorts. */
export function SortButton({ dir, onClick, children }: { dir: SortDir; onClick: () => void; children: ReactNode }) {
  const Icon = dir === 'asc' ? ChevronUp : dir === 'desc' ? ChevronDown : ChevronsUpDown
  return (
    <button type="button" onClick={onClick} className="inline-flex cursor-pointer items-center gap-1 rounded hover:text-slate-950">
      {children}
      <Icon className={cn('h-3.5 w-3.5 print:hidden', dir ? 'text-primary' : 'text-slate-400')} aria-hidden="true" />
    </button>
  )
}
