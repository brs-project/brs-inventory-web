export type SortDir = 'asc' | 'desc' | false

/** For aria-sort on the heading cell. */
export const ariaSort = (dir: SortDir) => (dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none')
