import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Loader2 } from 'lucide-react'
import { useAuth } from '@hooks/useAuth'

const forgotPasswordSchema = z.object({
  email: z.string().min(1, 'Enter your email.').email('Enter a valid email, like name@company.com.'),
})

type ForgotPasswordFormData = z.infer<typeof forgotPasswordSchema>

export function ForgotPassword() {
  const { resetPassword, isLoading } = useAuth()
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordFormData>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  })

  const onSubmit = async (data: ForgotPasswordFormData) => {
    setFailed(false)
    try {
      await resetPassword(data.email)
      setSubmittedEmail(data.email)
    } catch {
      setFailed(true)
    }
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-[360px] rounded-xl border border-slate-200 bg-white shadow-xs p-6">
        <h1 className="text-xl font-semibold text-slate-900">Reset password</h1>

        {!submittedEmail ? (
          <>
            <p className="mt-1 text-sm text-slate-600">Enter your email. We will send you a link to set a new password.</p>
            <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
              <div>
                <label htmlFor="reset-email" className="mb-1 block text-[13px] font-medium text-slate-800">
                  Email
                </label>
                <input
                  id="reset-email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  disabled={isLoading}
                  aria-invalid={!!errors.email}
                  {...register('email')}
                  className={`h-10 w-full rounded-md border bg-white px-3 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:bg-slate-50 ${
                    errors.email ? 'border-red-600' : 'border-slate-300 focus:border-primary'
                  }`}
                />
                {errors.email && <p className="mt-1 text-[13px] text-red-600">{errors.email.message}</p>}
              </div>

              {failed && (
                <p role="alert" className="text-[13px] text-red-600">
                  We could not send the link. Check the email and try again.
                </p>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-60"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Sending
                  </>
                ) : (
                  'Send reset link'
                )}
              </button>
            </form>
          </>
        ) : (
          <div role="status" className="mt-2">
            <p className="text-sm text-slate-700">
              We sent a reset link to <span className="font-medium text-slate-900 break-all">{submittedEmail}</span>. Open it to set a new password.
            </p>
            <button
              type="button"
              onClick={() => setSubmittedEmail(null)}
              className="mt-3 text-[13px] text-slate-600 hover:text-primary hover:underline"
            >
              Use a different email
            </button>
          </div>
        )}

        <p className="mt-5 text-center text-[13px]">
          <Link to="/login" className="text-slate-600 hover:text-primary hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  )
}

export default ForgotPassword
