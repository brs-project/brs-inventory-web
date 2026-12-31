import { button } from './styles'

interface DraftNoticeProps {
  title: string
  text: string
  restoreLabel: string
  discardLabel: string
  onRestore: () => void
  onDiscard: () => void
}

/** Shown above a form when an unsaved draft was found on this computer. */
export function DraftNotice({ title, text, restoreLabel, discardLabel, onRestore, onDiscard }: DraftNoticeProps) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3">
      <div>
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        <p className="text-[13px] text-slate-700">{text}</p>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onDiscard} className={button()}>{discardLabel}</button>
        <button type="button" onClick={onRestore} className={button()}>{restoreLabel}</button>
      </div>
    </div>
  )
}
