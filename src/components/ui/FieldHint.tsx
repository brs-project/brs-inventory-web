import type { ReactNode } from 'react'
import { cn } from '@lib/utils'

export interface FieldHintProps {
  /** 'help' explains the field, 'error' says what is wrong with it. */
  tone?: 'help' | 'error'
  className?: string
  children: ReactNode
}

/** The small line of text under a form field. */
export function FieldHint({ tone = 'help', className, children }: FieldHintProps) {
  return <p className={cn('text-[13px]', tone === 'error' ? 'text-red-700' : 'text-slate-600', className)}>{children}</p>
}
