import { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { useAuth } from '@hooks/useAuth'
import { useAuthStore } from '@store/authStore'

export function Login() {
  const navigate = useNavigate()
  const sessionExpired = useAuthStore((s) => s.sessionExpired)
  const location = useLocation()
  const { signIn, isLoading, error, setError } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [capsOn, setCapsOn] = useState(false)
  const [fieldError, setFieldError] = useState<string | null>(null)

  const from = (location.state as { from?: { pathname?: string } })?.from?.pathname

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!email.trim() || !password) {
      setFieldError('Enter your email and password.')
      return
    }
    setFieldError(null)
    try {
      const user = await signIn(email.trim(), password)
      const home = (user.role || '').toLowerCase() === 'operator' ? '/inventory?tab=inward' : '/dashboard'
      navigate(from && from !== '/login' ? from : home, { replace: true })
    } catch {
      // The auth store keeps the message; it is shown under the form.
    }
  }

  const message = fieldError || (error ? 'Wrong email or password.' : null)
  const inputCls =
    'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-primary focus:outline-none disabled:bg-slate-50'

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-[360px] rounded-xl border border-slate-200 bg-white shadow-xs p-6">
        <h1 className="mb-6 text-xl font-semibold text-slate-900">BRS Inventory</h1>

        {sessionExpired && (
          <p role="status" className="mb-4 text-sm text-slate-700">
            Your session ended. Sign in again to continue.
          </p>
        )}

        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="email" className="mb-1 block text-[13px] font-medium text-slate-800">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              autoFocus
              disabled={isLoading}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputCls}
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-1 block text-[13px] font-medium text-slate-800">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                disabled={isLoading}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyUp={(e) => setCapsOn(e.getModifierState?.('CapsLock') ?? false)}
                className={`${inputCls} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-500 hover:text-slate-800"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {capsOn && <p className="mt-1 text-xs text-slate-500">Caps Lock is on.</p>}
          </div>

          {message && (
            <p role="alert" className="text-[13px] text-red-600">
              {message}
            </p>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-60"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Signing in
              </>
            ) : (
              'Sign in'
            )}
          </button>
        </form>

        <p className="mt-4 text-center text-[13px]">
          <Link to="/forgot-password" className="text-slate-600 hover:text-primary hover:underline">
            Forgot password
          </Link>
        </p>
      </div>
    </div>
  )
}

export default Login
