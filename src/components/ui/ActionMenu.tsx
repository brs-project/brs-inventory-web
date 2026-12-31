import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@lib/utils'
import { useDismiss } from '@components/layout/sidebarFloating'

export interface MenuAction { label: string; hint?: string; danger?: boolean; onSelect: () => void }

/** A button with a short menu under it. Drawn over the page, so a scrolling table cannot clip it. */
export function ActionMenu({ label, children, className, items }: { label?: string; children: ReactNode; className?: string; items: MenuAction[] }) {
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const close = () => setOpen(false)
  useDismiss(open, [button, panel], close, () => { close(); button.current?.focus() })

  useLayoutEffect(() => {
    if (!open || !button.current || !panel.current) return
    const a = button.current.getBoundingClientRect()
    const { offsetHeight: h, offsetWidth: w } = panel.current
    const below = a.bottom + 4
    setPos({ top: below + h > window.innerHeight - 8 ? Math.max(8, a.top - h - 4) : below, left: Math.max(8, a.right - w) })
    panel.current.querySelector<HTMLElement>('[role=menuitem]')?.focus()
    // The menu does not move with the page, so scrolling closes it.
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  const move = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') return close()
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const all = [...panel.current!.querySelectorAll<HTMLElement>('[role=menuitem]')]
    all[(all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
  }

  return (
    <>
      <button ref={button} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={className}>
        {children}
      </button>
      {open && createPortal(
        <div ref={panel} role="menu" onKeyDown={move} style={{ top: pos?.top ?? 0, left: pos?.left ?? 0 }}
          className="fixed z-[45] min-w-[170px] rounded-lg border border-slate-300 bg-white p-1 shadow-lg print:hidden">
          {items.map((i) => (
            <button key={i.label} type="button" role="menuitem" onClick={() => { close(); i.onSelect() }}
              className={cn('block w-full cursor-pointer rounded-md px-3 py-3 text-left text-sm hover:bg-slate-100 md:py-2 focus:bg-slate-100 focus:outline-none', i.danger ? 'text-red-700' : 'text-slate-800')}>
              {i.label}
              {i.hint && <span className="block text-xs text-slate-600">{i.hint}</span>}
            </button>
          ))}
        </div>,
        document.body
      )}
    </>
  )
}
