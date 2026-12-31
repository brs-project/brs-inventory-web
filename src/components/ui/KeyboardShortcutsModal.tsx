import { Dialog } from './Dialog'
import { button } from './styles'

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
  return (
    <Dialog open={open} title="Keyboard shortcuts" onClose={onClose} footer={<button type="button" onClick={onClose} className={button()}>Close</button>}>
      <dl className="divide-y divide-slate-100 text-sm">
        {SHORTCUTS.map(([key, label]) => (
          <div key={key + label} className="flex items-center justify-between py-2">
            <dt className="text-slate-700">{label}</dt>
            <dd>
              <kbd className="rounded-md border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-id text-[13px] text-slate-800">{key}</kbd>
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  )
}

export default KeyboardShortcutsModal
