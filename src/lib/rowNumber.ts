import type { Table } from '@tanstack/react-table'

/** The number of a row as shown: counts in the order on screen and carries on across pages. */
export function rowNumber<T>(table: Table<T>, rowId: string): number {
  const { pageIndex, pageSize } = table.getState().pagination
  return pageIndex * pageSize + table.getRowModel().rows.findIndex((r) => r.id === rowId) + 1
}
