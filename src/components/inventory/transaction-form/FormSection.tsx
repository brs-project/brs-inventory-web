import React from 'react'
import { card } from '@components/ui/styles'
import { cn } from '@lib/utils'

export interface FormSectionProps {
  title: string
  subtitle?: string
  children: React.ReactNode
  className?: string
  /** 'card' is a box of its own (Inward edit). 'plain' is a ruled heading, for a form that already sits in one card. */
  variant?: 'card' | 'plain'
}

export function FormSection({
  title,
  subtitle,
  children,
  className,
  variant = 'card',
}: FormSectionProps) {
  if (variant === 'plain') {
    return (
      <section className={cn('space-y-4', className)}>
        <div className="border-b border-slate-100 pb-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-700">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[13px] text-slate-600">{subtitle}</p>}
        </div>
        {children}
      </section>
    )
  }

  return (
    <div
      className={cn(
        card,
        className
      )}
    >
      <div className="border-b border-slate-200 px-4 py-3">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {subtitle && <p className="text-[13px] text-slate-600">{subtitle}</p>}
      </div>

      <div className="p-4 space-y-4">{children}</div>
    </div>
  )
}

export default FormSection
