import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { cn } from '@lib/utils'
import { button } from './styles'

interface PaginationProps {
  /** 1 is the first page. */
  page: number
  pageSize: number
  total: number
  onPage: (page: number) => void
  /** What is counted. */
  noun?: string
}

/** The page numbers to offer: the ends, and the ones around the current page. 0 stands for a gap. */
const offered = (page: number, pages: number) => {
  if (pages <= 5) return Array.from({ length: pages }, (_, i) => i + 1)
  if (page <= 3) return [1, 2, 3, 4, 0, pages]
  if (page >= pages - 2) return [1, 0, pages - 3, pages - 2, pages - 1, pages]
  return [1, 0, page - 1, page, page + 1, 0, pages]
}

/** "Showing 1–25 of 104 results" and the pages. A phone shows Back, Next and the page it is on. */
export function Pagination({ page, pageSize, total, onPage, noun = 'results' }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const step = (to: number, title: string, Icon: typeof ChevronLeft, extra?: string) => (
    <button type="button" title={title} aria-label={title} disabled={to < 1 || to > pages || to === page} onClick={() => onPage(to)} className={button('outline', cn('w-11 px-0 md:w-9', extra))}>
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  )
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 print:hidden">
      <span className="text-sm tabular-nums text-slate-600">
        Showing {total > 0 ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, total)} of {total} {noun}
      </span>
      <div className="flex items-center gap-1.5">
        {step(page === 1 ? 0 : 1, 'First page', ChevronsLeft, 'hidden md:inline-flex')}
        {step(page - 1, 'Previous page', ChevronLeft)}
        <span className="px-1 text-sm tabular-nums text-slate-700 md:hidden">{page} / {pages}</span>
        {offered(page, pages).map((n, i) =>
          n === 0 ? (
            <span key={`gap-${i}`} className="hidden w-6 text-center text-slate-500 md:inline">…</span>
          ) : (
            <button key={n} type="button" aria-label={`Page ${n}`} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}
              className={button('outline', cn('hidden min-w-9 px-2 tabular-nums md:inline-flex', n === page && 'border-primary bg-primary-50 font-semibold text-primary hover:bg-primary-50'))}>
              {n}
            </button>
          )
        )}
        {step(page + 1, 'Next page', ChevronRight)}
        {step(page === pages ? 0 : pages, 'Last page', ChevronsRight, 'hidden md:inline-flex')}
      </div>
    </nav>
  )
}
