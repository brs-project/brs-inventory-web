import type { Ref } from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@lib/utils'
import { input } from './styles'

interface SearchBoxProps {
  /** What can be searched. Shown in the empty box, and read out as its name. */
  placeholder: string
  value: string
  onChange: (value: string) => void
  className?: string
  inputRef?: Ref<HTMLInputElement>
}

/** The search box above a list. */
export function SearchBox({ placeholder, value, onChange, className, inputRef }: SearchBoxProps) {
  return (
    <div className={cn('relative w-full sm:w-80', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
      <input ref={inputRef} type="text" aria-label={placeholder} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className={input(false, 'h-11 pl-9 pr-10 md:h-9')} />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Clear search" className="absolute right-0 top-0 flex h-full w-10 cursor-pointer items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
