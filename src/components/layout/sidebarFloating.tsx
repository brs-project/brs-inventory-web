import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@lib/utils'

/** Closes on a press outside every given element, and on Escape (`onEscape`, which defaults to `onClose`). */
export function useDismiss(
  open: boolean,
  inside: Array<RefObject<HTMLElement | null>>,
  onClose: () => void,
  onEscape?: () => void
) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const escRef = useRef(onEscape ?? onClose)
  escRef.current = onEscape ?? onClose
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node
      if (inside.some((r) => r.current?.contains(t))) return
      closeRef.current()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        escRef.current()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
}

export interface FloatingPanelProps {
  anchor: HTMLElement | null
  /** right-top: top edges line up. right-bottom: bottom edges line up. Both stay inside the window. */
  placement?: 'right-top' | 'right-bottom'
  className?: string
  children: ReactNode
  panelRef?: RefObject<HTMLDivElement | null>
  role?: string
  'aria-label'?: string
  onMouseEnter?: () => void
  onMouseLeave?: () => void
  onKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>) => void
}

/** A panel drawn beside an anchor, in a portal, so the scrolling and masked nav can never clip it. */
export function FloatingPanel({
  anchor,
  placement = 'right-top',
  className,
  children,
  panelRef,
  role,
  onMouseEnter,
  onMouseLeave,
  onKeyDown,
  ...rest
}: FloatingPanelProps) {
  const own = useRef<HTMLDivElement>(null)
  const ref = panelRef ?? own
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  useLayoutEffect(() => {
    if (!anchor || !ref.current) return
    const a = anchor.getBoundingClientRect()
    const h = ref.current.offsetHeight
    let top = placement === 'right-top' ? a.top : a.bottom - h
    top = Math.max(8, Math.min(top, window.innerHeight - h - 8))
    setPos({ top, left: a.right + 6 })
  }, [anchor, placement, children, ref])

  if (!anchor) return null
  return createPortal(
    <div
      ref={ref}
      role={role}
      aria-label={rest['aria-label']}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onKeyDown={onKeyDown}
      // Hidden by opacity, not visibility, until positioned: a visibility:hidden panel cannot take focus.
      style={{ top: pos?.top ?? 0, left: pos?.left ?? 0, opacity: pos ? 1 : 0 }}
      className={cn(
        'fixed z-[70] min-w-[176px] rounded-lg bg-[#06221A] p-1 text-[#CFE3DA] shadow-xl ring-1 ring-white/10',
        className
      )}
    >
      {children}
    </div>,
    document.body
  )
}

/** Name beside an icon on the rail. Shows on hover, and on keyboard focus (or on focus only, when `focusOnly`). */
export function RailTip({ label, children, focusOnly = false }: { label: string; children: ReactNode; focusOnly?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [show, setShow] = useState(false)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const open = () => {
    setAnchor(ref.current)
    setShow(true)
  }
  const close = () => setShow(false)
  return (
    <div
      ref={ref}
      onMouseEnter={focusOnly ? undefined : open}
      onMouseLeave={focusOnly ? undefined : close}
      onFocus={(e) => {
        // Only keyboard focus: a mouse click already shows what the control is.
        if ((e.target as HTMLElement).matches(':focus-visible')) open()
      }}
      onBlur={close}
    >
      {children}
      {show && (
        <FloatingPanel anchor={anchor} role="tooltip" className="pointer-events-none min-w-0 whitespace-nowrap px-2.5 py-1.5 text-[13px] font-medium text-white">
          {label}
        </FloatingPanel>
      )}
    </div>
  )
}
