import { useId, useMemo, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@lib/utils'
import { INDIAN_STATES, findStateByName } from '@lib/indianStates'

export interface StateComboboxProps {
  id?: string
  /** Selected state name ('' when none). */
  value: string
  onChange: (stateName: string) => void
  onBlur?: () => void
  invalid?: boolean
  describedBy?: string
  placeholder?: string
}

/** Searchable select of all Indian States / UTs. Options read "Maharashtra (27)". */
export function StateCombobox({
  id,
  value,
  onChange,
  onBlur,
  invalid,
  describedBy,
  placeholder = 'Select state',
}: StateComboboxProps) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLUListElement>(null)

  const selected = findStateByName(value)
  const selectedText = selected ? `${selected.name} (${selected.code})` : ''

  const options = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return INDIAN_STATES
    return INDIAN_STATES.filter((s) => s.name.toLowerCase().includes(q) || s.code.startsWith(q))
  }, [query])

  const openList = () => {
    setQuery('')
    setActive(Math.max(0, INDIAN_STATES.findIndex((s) => s.name === selected?.name)))
    setOpen(true)
  }

  const choose = (name: string) => {
    onChange(name)
    setOpen(false)
    setQuery('')
  }

  const scrollActiveIntoView = (index: number) => {
    const el = listRef.current?.children[index] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) return openList()
      const next = Math.min(active + 1, options.length - 1)
      setActive(next)
      scrollActiveIntoView(next)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      const next = Math.max(active - 1, 0)
      setActive(next)
      scrollActiveIntoView(next)
    } else if (e.key === 'Enter' && open) {
      e.preventDefault()
      if (options[active]) choose(options[active].name)
    } else if (e.key === 'Escape' && open) {
      // Close the list only; do not let Esc close the surrounding modal.
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        placeholder={placeholder}
        value={open ? query : selectedText}
        onFocus={openList}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
          if (!open) setOpen(true)
        }}
        onBlur={() => {
          setOpen(false)
          onBlur?.()
        }}
        onKeyDown={handleKeyDown}
        className={cn(
          'w-full h-9 pl-3 pr-9 text-sm text-zinc-900 placeholder:text-zinc-400 bg-white border rounded-md transition-colors focus:outline-none focus-visible:ring-2',
          invalid
            ? 'border-red-500 focus-visible:ring-red-500/20'
            : 'border-zinc-300 hover:border-zinc-400 focus:border-indigo-600 focus-visible:ring-indigo-600/20'
        )}
      />
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
      />

      {open && (
        <ul
          id={listId}
          ref={listRef}
          role="listbox"
          className="absolute left-0 right-0 z-10 mt-1 max-h-52 overflow-auto rounded-md border border-zinc-200 bg-white py-1 shadow-md"
        >
          {options.length === 0 ? (
            <li className="px-3 py-2 text-sm text-zinc-500">No matching state</li>
          ) : (
            options.map((s, i) => (
              <li
                key={s.code}
                role="option"
                aria-selected={s.name === selected?.name}
                // mousedown (not click) so the input blur does not close the list first
                onMouseDown={(e) => {
                  e.preventDefault()
                  choose(s.name)
                }}
                onMouseEnter={() => setActive(i)}
                className={cn(
                  'flex cursor-pointer items-center justify-between px-3 py-1.5 text-sm text-zinc-800',
                  i === active && 'bg-zinc-100',
                  s.name === selected?.name && 'font-medium text-indigo-700'
                )}
              >
                <span>{s.name}</span>
                <span className="tabular-nums text-xs text-zinc-500">{s.code}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  )
}
