import { useEffect, useRef } from 'react'

export interface KeyboardShortcutsModalProps {
  open: boolean
  onClose: () => void
}

const SHORTCUTS: Array<[string, string]> = [
  ['N', 'New entry'],
  ['/', 'Search'],
  ['Ctrl K', 'Search'],
  ['Ctrl D', 'Go to Dashboard'],
  ['Ctrl B', 'Collapse or expand the menu'],
  ['?', 'Show this list'],
  ['Esc', 'Close dialog or panel'],
]

export function KeyboardShortcutsModal({ open, onClose }: KeyboardShortcutsModalProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (open) closeRef.current?.focus()
  }, [open])
  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl border border-slate-200 bg-white shadow-xs p-5 shadow-lg"
      >
        <h2 className="mb-3 text-base font-semibold text-slate-900">Keyboard shortcuts</h2>
        <dl className="divide-y divide-slate-100 text-[13px]">
          {SHORTCUTS.map(([key, label]) => (
            <div key={key + label} className="flex items-center justify-between py-2">
              <dt className="text-slate-700">{label}</dt>
              <dd>
                <kbd className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-id text-xs text-slate-700">
                  {key}
                </kbd>
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-4 flex justify-end">
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded-md bg-primary px-4 py-1.5 text-sm font-medium text-white hover:bg-primary-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

export default KeyboardShortcutsModal
