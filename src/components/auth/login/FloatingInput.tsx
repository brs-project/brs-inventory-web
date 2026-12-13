import { type InputHTMLAttributes, forwardRef } from 'react'
import { cn } from '@lib/utils'

interface Props extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  id: string
  error?: boolean
}

export const FloatingInput = forwardRef<HTMLInputElement, Props>(
  ({ label, id, error, className, ...rest }, ref) => {
    return (
      <div className="relative">
        <input
          ref={ref}
          id={id}
          placeholder=" "
          className={cn(
            'peer h-14 w-full rounded-lg border bg-white/5 px-4 pt-5 pb-2',
            'text-sm text-white placeholder-transparent',
            'transition-colors duration-150',
            error
              ? 'border-red-500/70 focus:border-red-400 focus:ring-1 focus:ring-red-500/40'
              : 'border-emerald-800/50 focus:border-emerald-500/80 focus:ring-1 focus:ring-emerald-500/30',
            'focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed',
            'autofill:bg-emerald-900/20',
            className,
          )}
          {...rest}
        />
        <label
          htmlFor={id}
          className={cn(
            'absolute left-4 top-4 text-sm transition-all duration-150 pointer-events-none',
            'peer-placeholder-shown:top-4 peer-placeholder-shown:text-sm',
            'peer-focus:top-2 peer-focus:text-[11px] peer-focus:font-medium',
            'peer-[:not(:placeholder-shown)]:top-2 peer-[:not(:placeholder-shown)]:text-[11px] peer-[:not(:placeholder-shown)]:font-medium',
            error
              ? 'text-red-400/80 peer-focus:text-red-400'
              : 'text-emerald-400/60 peer-focus:text-emerald-400/90',
          )}
        >
          {label}
        </label>
      </div>
    )
  },
)
FloatingInput.displayName = 'FloatingInput'
