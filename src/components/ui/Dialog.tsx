import * as Radix from '@radix-ui/react-dialog'
import { useState, type ReactNode } from 'react'
import { Loader2, X } from 'lucide-react'
import { cn } from '@lib/utils'
import { button, iconButton } from './styles'

interface DialogProps {
  open: boolean
  title: string
  description?: ReactNode
  /** Something was typed: Escape, the cross and a click outside then ask before it is lost. */
  dirty?: boolean
  /** Saving: it cannot be closed until that is over. */
  busy?: boolean
  /** For forms with fields side by side. */
  wide?: boolean
  onClose: () => void
  children?: ReactNode
  /** Cancel, then the main button. Left out when the form inside has its own. */
  footer?: ReactNode
}

const BOX = 'fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl focus:outline-none'

/** Straight to typing: the first field, not the cross. */
const startInFirstField = (e: Event) => {
  const field = (e.currentTarget as HTMLElement).querySelector<HTMLElement>('input:not([type=checkbox]):not(:disabled), select:not(:disabled), textarea:not(:disabled)')
  if (!field) return
  e.preventDefault()
  field.focus()
}
/** Escape in an open list closes the list, not the dialog around it. */
const closeListFirst = (e: Event) => {
  if (document.querySelector('[role=dialog] [aria-expanded=true]')) e.preventDefault()
}

/** The one dialog. The keyboard stays inside it, and goes back to where it was afterwards. */
export function Dialog({ open, title, description, dirty = false, busy = false, wide = false, onClose, children, footer }: DialogProps) {
  const [asking, setAsking] = useState(false)
  const leave = () => {
    if (busy) return
    if (dirty) setAsking(true)
    else onClose()
  }
  return (
    <Radix.Root open={open} onOpenChange={(o) => !o && leave()}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-50 bg-black/40 print:hidden" />
        <Radix.Content
          className={cn(BOX, wide && 'sm:max-w-2xl')}
          onOpenAutoFocus={startInFirstField}
          onEscapeKeyDown={closeListFirst}
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          <div className="flex items-start justify-between gap-3">
            <Radix.Title className="text-base font-semibold text-slate-900">{title}</Radix.Title>
            <Radix.Close aria-label="Close" disabled={busy} className={iconButton('-mr-2 -mt-2')}>
              <X className="h-4 w-4" aria-hidden="true" />
            </Radix.Close>
          </div>
          {description && <Radix.Description className="text-sm text-slate-600">{description}</Radix.Description>}
          {children && <div className="mt-4 space-y-4">{children}</div>}
          {footer && <div className="mt-5 flex flex-wrap justify-end gap-2">{footer}</div>}
          {asking && (
            <ConfirmDialog
              open
              title="Discard what you typed?"
              message="It has not been saved."
              cancelLabel="Keep editing"
              confirmLabel="Discard"
              onCancel={() => setAsking(false)}
              onConfirm={() => {
                setAsking(false)
                onClose()
              }}
            />
          )}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  )
}

interface ConfirmDialogProps {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  cancelLabel?: string
  /** What the button says while it works. */
  busyLabel?: string
  busy?: boolean
  /** Red button, for deleting only. */
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** A yes or no question. Cancel has the focus, so Enter alone never deletes anything. */
export function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel = 'Cancel', busyLabel, busy = false, danger, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Radix.Root open={open} onOpenChange={(o) => !o && !busy && onCancel()}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-50 bg-black/40 print:hidden" />
        <Radix.Content className={BOX}>
          <Radix.Title className="text-base font-semibold text-slate-900">{title}</Radix.Title>
          <Radix.Description className="mt-1.5 text-sm text-slate-600">{message}</Radix.Description>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onCancel} disabled={busy} className={button()}>{cancelLabel}</button>
            <button type="button" onClick={onConfirm} disabled={busy} className={button(danger ? 'delete' : 'main')}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {busy && busyLabel ? busyLabel : confirmLabel}
            </button>
          </div>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  )
}
