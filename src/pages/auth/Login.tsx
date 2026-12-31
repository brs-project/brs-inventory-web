import { useState, useRef, useCallback, useId } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { useAuth } from '@hooks/useAuth'
import { errorText } from '@lib/errorText'
import { useAuthStore } from '@store/authStore'
import { usePageTransition } from '@components/transition/TransitionContext'
import { useParallax } from '@hooks/useParallax'
import { BrandPanel } from '@components/auth/login/BrandPanel'
import { FloatingInput } from '@components/auth/login/FloatingInput'
import { PasswordInput } from '@components/auth/login/PasswordInput'
import { SubmitButton, type ButtonPhase } from '@components/auth/login/SubmitButton'
import { AuthCard } from '@components/auth/login/AuthCard'

const EMAIL_KEY = 'brs_remembered_email'

function getRemembered(): string {
  try { return localStorage.getItem(EMAIL_KEY) ?? '' } catch { return '' }
}
function setRemembered(email: string) {
  try { localStorage.setItem(EMAIL_KEY, email) } catch { /* ignore */ }
}
function clearRemembered() {
  try { localStorage.removeItem(EMAIL_KEY) } catch { /* ignore */ }
}

export function Login() {
  const location = useLocation()
  const sessionExpired = useAuthStore(s => s.sessionExpired)
  const { signIn, setError } = useAuth()
  const { runTransition } = usePageTransition()
  const { px, py } = useParallax()

  const [email, setEmail] = useState(() => getRemembered())
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(() => !!getRemembered())
  const [phase, setPhase] = useState<ButtonPhase>('idle')
  const [fieldError, setFieldError] = useState<string | null>(null)

  const btnRef = useRef<HTMLButtonElement | null>(null)
  const submittingRef = useRef(false)

  const errorId = useId()

  const from = (location.state as { from?: { pathname?: string } })?.from?.pathname

  const onSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      if (submittingRef.current) return
      setError(null)

      if (!email.trim() || !password) {
        setFieldError('Enter your email and password.')
        setPhase('error')
        setTimeout(() => setPhase('idle'), 500)
        return
      }
      setFieldError(null)
      submittingRef.current = true
      setPhase('loading')

      try {
        const user = await signIn(email.trim(), password)

        if (rememberMe) {
          setRemembered(email.trim())
        } else {
          clearRemembered()
        }

        setPhase('success')

        const home =
          (user.role || '').toLowerCase() === 'operator'
            ? '/inventory?tab=inward'
            : '/dashboard'
        const dest = from && from !== '/login' ? from : home

        // Brief checkmark display, then run curtain transition
        await new Promise(r => setTimeout(r, 280))

        const btnEl = btnRef.current
        const origin = btnEl
          ? {
              x: btnEl.getBoundingClientRect().left + btnEl.getBoundingClientRect().width / 2,
              y: btnEl.getBoundingClientRect().top + btnEl.getBoundingClientRect().height / 2,
            }
          : { x: window.innerWidth / 2, y: window.innerHeight / 2 }

        runTransition({ to: dest, variant: 'login-success', origin })
      } catch (err) {
        // Stays until the next try.
        setFieldError(errorText(err, 'Could not sign in. Try again.'))
        setPhase('error')
        setTimeout(() => {
          setPhase('idle')
          submittingRef.current = false
        }, 500)
      }
    },
    [email, password, rememberMe, from, signIn, setError, runTransition],
  )

  const hasError = !!fieldError

  return (
    <div className="flex h-screen w-full overflow-hidden">
      {/* Left: brand panel (desktop only) */}
      <div className="hidden lg:block w-[46%] shrink-0 h-full">
        <BrandPanel />
      </div>

      {/* Right: auth panel */}
      <div className="flex-1 h-full">
        <AuthCard sessionExpired={sessionExpired} px={px} py={py}>
          {/* Heading */}
          <div className="mb-7">
            <h1 className="text-white text-2xl font-semibold tracking-tight">Welcome back.</h1>
            <p className="text-emerald-200/80 text-sm mt-1.5 leading-snug max-w-[320px]">
              Enter your credentials to access the weighbridge &amp; billing system.
            </p>
          </div>

          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <FloatingInput
              id="email"
              label="Email address"
              type="email"
              autoComplete="username email"
              autoFocus
              value={email}
              onChange={e => setEmail(e.target.value)}
              disabled={phase === 'loading' || phase === 'success'}
              error={hasError}
              describedBy={hasError ? errorId : undefined}
            />

            <PasswordInput
              id="password"
              label="Password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              disabled={phase === 'loading' || phase === 'success'}
              error={hasError}
              describedBy={hasError ? errorId : undefined}
            />

            {/* Error banner */}
            <AnimatePresence mode="wait">
              {hasError && (
                <motion.p
                  id={errorId}
                  key="err"
                  role="alert"
                  aria-live="assertive"
                  className="text-[13px] text-red-300"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.14 }}
                >
                  {fieldError}
                </motion.p>
              )}
            </AnimatePresence>

            {/* Remember me + Forgot password — same row */}
            <div className="flex items-center justify-between pt-1">
              <label className="flex min-h-11 items-center gap-2 cursor-pointer select-none">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={rememberMe}
                  onClick={() => setRememberMe(r => !r)}
                  className={[
                    'h-5 w-5 rounded border flex-shrink-0 flex items-center justify-center transition-all duration-150',
                    rememberMe
                      ? 'bg-emerald-500 border-emerald-500'
                      : 'border-emerald-400/70 bg-transparent hover:border-emerald-500/50',
                  ].join(' ')}
                >
                  {rememberMe && (
                    <svg
                      viewBox="0 0 10 8"
                      className="h-2.5 w-2.5 text-white"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      aria-hidden="true"
                    >
                      <path d="M1 4l3 3 5-6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </button>
                <span className="text-[13px] text-emerald-200/80">Remember my email</span>
              </label>

              <Link
                to="/forgot-password"
                className="inline-flex min-h-11 items-center text-[13px] text-emerald-200/80 hover:text-white transition-colors duration-150 hover:underline"
              >
                Forgot password?
              </Link>
            </div>

            <div className="pt-1">
              <SubmitButton phase={phase} btnRef={btnRef} />
            </div>
          </form>

          <p className="mt-5 text-center text-[13px] text-emerald-200/80">
            Having trouble?{' '}
            <span className="text-emerald-200/80">Contact your administrator.</span>
          </p>
        </AuthCard>
      </div>
    </div>
  )
}

export default Login
