import React from 'react'
import { FolderOpen, Plus } from 'lucide-react'
import { cn } from '@lib/utils'
import { button } from './styles'

export interface EmptyStateProps {
  icon?: React.ReactNode
  title: string
  description: string
  actionLabel?: string
  onAction?: () => void
  className?: string
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center p-8 sm:p-10 text-center bg-white rounded-xl border border-slate-200 space-y-3',
        className
      )}
    >
      <div className="h-12 w-12 rounded-xl bg-primary-50 text-primary flex items-center justify-center">
        {icon || <FolderOpen className="h-6 w-6" />}
      </div>

      <div className="max-w-md space-y-1.5">
        <h3 className="text-base font-semibold text-slate-900">
          {title}
        </h3>
        <p className="text-sm text-slate-600">
          {description}
        </p>
      </div>

      {actionLabel && onAction && (
        <div className="pt-2">
          <button
            type="button"
            onClick={onAction}
            className={button('main')}
          >
            <Plus className="h-4 w-4" />
            <span>{actionLabel}</span>
          </button>
        </div>
      )}
    </div>
  )
}

export default EmptyState
