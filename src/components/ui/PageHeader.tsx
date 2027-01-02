import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { cn } from '@lib/utils'

interface PageHeaderProps {
  title: string
  /** Small mark beside the title. */
  titleAccent?: ReactNode
  subtitle?: string
  /** The page this one was opened from. */
  back?: { to: string; label: string }
  actions?: ReactNode
  className?: string
}

/** The one page title. 20px, 600. Primary action sits on the right of the same row. */
export function PageHeader({ title, titleAccent, subtitle, back, actions, className }: PageHeaderProps) {
  return (
    <div className={cn('relative mb-4 flex flex-wrap items-center justify-between gap-3', className)}>
      {/* Faint emerald mist behind the header only. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-4 -top-6 sm:-inset-x-6 bottom-[-8px] bg-[linear-gradient(180deg,rgba(16,185,129,0.06)_0%,rgba(247,250,249,0)_100%)]"
      />
      <div className="relative min-w-0">
        {back && (
          <Link to={back.to} className="-ml-0.5 inline-flex h-11 items-center gap-1 rounded pr-2 text-sm font-medium text-primary hover:underline md:h-8 print:hidden">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {back.label}
          </Link>
        )}
        <h1 className="flex items-center gap-2 text-xl font-semibold text-slate-900">
          {title}
          {titleAccent}
        </h1>
        {subtitle && <p className="mt-0.5 text-[13px] text-slate-600">{subtitle}</p>}
      </div>
      {actions && <div className="relative flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export default PageHeader
