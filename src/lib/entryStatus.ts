import type { BadgeTone } from '@components/ui/Badge'
import type { DispatchEntry, InventoryTransaction } from '@types'

export interface StatusLook { word: string; tone: BadgeTone }

/** The words for an inward entry's status, on every screen that shows one. */
export const INWARD_STATUS: Record<InventoryTransaction['status'], StatusLook> = {
  completed: { word: 'Received', tone: 'done' },
  draft: { word: 'Draft', tone: 'off' },
  cancelled: { word: 'Cancelled', tone: 'off' },
}

/** The same for a dispatch. */
export const DISPATCH_STATUS: Record<DispatchEntry['status'], StatusLook> = {
  dispatched: { word: 'Dispatched', tone: 'done' },
  draft: { word: 'Draft', tone: 'off' },
  cancelled: { word: 'Cancelled', tone: 'off' },
}
