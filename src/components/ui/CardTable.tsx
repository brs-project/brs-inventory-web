import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { cn } from '@lib/utils'
import { table as look } from './styles'

interface CardTableProps {
  children: ReactNode
  className?: string
  /** Read out as the name of the table. */
  label?: string
}

/** Name every cell after its heading, so a phone can show each row as a card (index.css, .cards). */
function nameCells(table: HTMLTableElement) {
  const heads = [...(table.tHead?.rows[0]?.cells ?? [])]
  for (const row of [...table.tBodies, ...(table.tFoot ? [table.tFoot] : [])].flatMap((part) => [...part.rows])) {
    let column = 0
    for (const cell of row.cells) {
      const head = heads[column]
      const text = head?.textContent?.trim() ?? ''
      if (cell.colSpan >= heads.length) cell.dataset.card = 'full'
      else if (head?.dataset.card) cell.dataset.card = head.dataset.card
      else if (column === 0) cell.dataset.card = 'title'
      else if (text) cell.dataset.label = text
      column += cell.colSpan
    }
  }
}

/** A report table. On a phone each row is a card. A heading can say data-card="actions" for a column of buttons. */
export function CardTable({ children, className, label }: CardTableProps) {
  const ref = useRef<HTMLTableElement>(null)
  useLayoutEffect(() => {
    if (ref.current) nameCells(ref.current)
  })
  return (
    <table ref={ref} aria-label={label} className={cn(look.root, look.cards, className)}>
      {children}
    </table>
  )
}
