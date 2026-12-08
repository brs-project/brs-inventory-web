import { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Eye, EyeOff, Loader2, AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@hooks/useAuth'

const loginSchema = z.object({
  email: z
    .string()
    .min(1, 'Email is required')
    .email('Please enter a valid email address'),
  password: z
    .string()
    .min(1, 'Password is required')
    .min(6, 'Password must be at least 6 characters'),
  rememberMe: z.boolean().optional(),
})

type LoginFormData = z.infer<typeof loginSchema>

export function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  const { signIn, isLoading, error, setError } = useAuth()
  const [showPassword, setShowPassword] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
      rememberMe: true,
    },
  })

  // Get destination route if redirected from a protected page
  const from = (location.state as { from?: { pathname?: string } })?.from?.pathname || '/dashboard'

  const onSubmit = async (data: LoginFormData) => {
    try {
      const user = await signIn(data.email, data.password)
      toast.success(`Welcome back, ${user.full_name}!`)
      navigate(from, { replace: true })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to sign in. Please try again.'
      toast.error(msg)
    }
  }

  const inputBase =
    'w-full px-3.5 py-2.5 bg-white border text-sm text-slate-900 rounded-md placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500'
  const inputOk = 'border-slate-300 focus:border-slate-900 focus:ring-slate-900/10'
  const inputBad = 'border-red-500 focus:border-red-600 focus:ring-red-600/15'

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 px-4 py-10 font-sans antialiased text-slate-900">
      <div className="w-full max-w-md">
        <div className="bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden">
          <div className="h-1 bg-red-600" aria-hidden="true" />

          <div className="px-7 pt-7 pb-6 sm:px-9 sm:pt-8">
            <div className="flex items-center gap-2.5 mb-8">
              <span className="h-3 w-3 bg-red-600" aria-hidden="true" />
              <span className="text-sm font-semibold tracking-tight text-slate-900">
                BRS Inventory &amp; Weighbridge
              </span>
            </div>

            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Sign in to Operations
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Use your assigned operator, accounts, or admin credentials
            </p>

            {error && (
              <div
                role="alert"
                className="mt-6 p-3.5 rounded-md bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-3"
              >
                <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <span className="font-semibold block">Authentication Failed</span>
                  <span className="text-xs text-red-600">{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  className="text-red-400 hover:text-red-700 text-xs font-semibold"
                >
                  Dismiss
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="mt-7 space-y-5" noValidate>
              <div>
                <label htmlFor="email" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Work Email
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  disabled={isLoading}
                  placeholder="name@company.com"
                  {...register('email')}
                  className={`${inputBase} ${errors.email ? inputBad : inputOk}`}
                />
                {errors.email && (
                  <p className="mt-1.5 text-xs text-red-600 font-medium">{errors.email.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="password" className="block text-sm font-medium text-slate-800 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    disabled={isLoading}
                    placeholder="Enter your password"
                    {...register('password')}
                    className={`${inputBase} pr-11 ${errors.password ? inputBad : inputOk}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 px-3.5 flex items-center text-slate-400 hover:text-slate-700 transition-colors focus:outline-none focus-visible:text-slate-900"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.password && (
                  <p className="mt-1.5 text-xs text-red-600 font-medium">{errors.password.message}</p>
                )}
              </div>

              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    {...register('rememberMe')}
                    className="w-4 h-4 text-slate-900 border-slate-300 rounded focus:ring-slate-900/20 cursor-pointer"
                  />
                  <span className="text-sm text-slate-600">Remember me</span>
                </label>

                <Link
                  to="/forgot-password"
                  className="text-sm font-medium text-slate-700 hover:text-red-600 hover:underline underline-offset-2 transition-colors"
                >
                  Forgot Password?
                </Link>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 rounded-md bg-slate-900 hover:bg-slate-800 active:bg-black text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Signing in...</span>
                  </>
                ) : (
                  <span>Sign In</span>
                )}
              </button>
            </form>
          </div>

          <div className="px-7 py-3.5 sm:px-9 border-t border-slate-200 bg-slate-50/60">
            <p className="text-xs text-slate-500 text-center">
              Role-based access enforced &bull; Weighbridge, Dispatch &amp; Billing
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Login
