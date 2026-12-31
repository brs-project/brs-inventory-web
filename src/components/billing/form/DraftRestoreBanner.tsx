import { DraftNotice } from '@components/ui/DraftNotice'

export interface DraftRestoreBannerProps {
  onRestore: () => void
  onDiscard: () => void
}

export function DraftRestoreBanner({
  onRestore,
  onDiscard,
}: DraftRestoreBannerProps) {
  return (
    <DraftNotice
      title="Unsaved draft found from previous session"
      text="Restore it, or discard it to start clean."
      restoreLabel="Restore Draft"
      discardLabel="Discard"
      onRestore={onRestore}
      onDiscard={onDiscard}
    />
  )
}

export default DraftRestoreBanner
