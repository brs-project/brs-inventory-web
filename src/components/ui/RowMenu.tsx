import { MoreHorizontal } from 'lucide-react'
import { ActionMenu } from './ActionMenu'
import { iconButton } from './styles'

export interface RowMenuItem {
  label: string
  onClick: () => void
  danger?: boolean
}

/** "⋯" row-action menu. Renders nothing when there are no items (hide, never disable). */
export function RowMenu({ items, label }: { items: RowMenuItem[]; label: string }) {
  if (items.length === 0) return null
  return (
    <ActionMenu label={label} className={iconButton()} items={items.map(({ label: text, onClick, danger }) => ({ label: text, danger, onSelect: onClick }))}>
      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
    </ActionMenu>
  )
}
