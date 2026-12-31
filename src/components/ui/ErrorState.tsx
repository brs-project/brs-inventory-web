import { cn } from '@lib/utils'
import { button } from './styles'

export interface ErrorStateProps {
  error?: string | Error | null
  onRetry?: () => void
  title?: string
  className?: string
}

/** Inline error banner with Retry. Sits where the data would have been. */
export function ErrorState({ error, onRetry, title = 'Could not load this', className }: ErrorStateProps) {
  const message = typeof error === 'string' ? error : error?.message
  return (
    <div role="alert" className={cn('flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-white px-4 py-3', className)}>
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-900">{title}</p>
        {message && <p className="mt-0.5 text-sm text-slate-600">{message}</p>}
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className={button()}
        >
          Retry
        </button>
      )}
    </div>
  )
}

export default ErrorState
