import { useState, type InputHTMLAttributes, forwardRef } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { FloatingInput } from './FloatingInput'
import { CapsLockHint } from './CapsLockHint'

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string
  id?: string
  error?: boolean
  describedBy?: string
}

export const PasswordInput = forwardRef<HTMLInputElement, Props>(
  ({ label = 'Password', id = 'password', error, onKeyUp, describedBy, ...rest }, ref) => {
    const [show, setShow] = useState(false)
    const [caps, setCaps] = useState(false)

    const handleKeyUp = (e: React.KeyboardEvent<HTMLInputElement>) => {
      setCaps(e.getModifierState?.('CapsLock') ?? false)
      onKeyUp?.(e)
    }

    return (
      <div>
        <div className="relative">
          <FloatingInput
            ref={ref}
            id={id}
            label={label}
            type={show ? 'text' : 'password'}
            autoComplete="current-password"
            error={error}
            describedBy={describedBy}
            onKeyUp={handleKeyUp}
            className="pr-12"
            {...rest}
          />
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShow(s => !s)}
            aria-pressed={show}
            aria-label={show ? 'Hide password' : 'Show password'}
            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-emerald-500/60 hover:text-emerald-400 transition-colors"
          >
            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <CapsLockHint visible={caps} />
      </div>
    )
  },
)
PasswordInput.displayName = 'PasswordInput'
