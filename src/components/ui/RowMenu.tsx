import { useEffect, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { cn } from '@lib/utils'

export interface RowMenuItem {
  label: string
  onClick: () => void
  danger?: boolean
}

/** "⋯" row-action menu. Renders nothing when there are no items (hide, never disable). */
export function RowMenu({ items, label }: { items: RowMenuItem[]; label: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btnRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (items.length === 0) return null

  return (
    <div ref={ref} className="relative inline-block text-left">
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="p-1.5 rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/40"
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-1 min-w-[160px] rounded-md border border-zinc-200 bg-white py-1 shadow-md"
        >
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false)
                it.onClick()
              }}
              className={cn(
                'block w-full px-3 py-1.5 text-left text-sm cursor-pointer hover:bg-zinc-50 focus:outline-none focus-visible:bg-zinc-100',
                it.danger ? 'text-red-600' : 'text-zinc-800'
              )}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
