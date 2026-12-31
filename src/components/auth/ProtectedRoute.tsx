import type { ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { PageNotice } from '@components/common/PageNotice'
import { button } from '@components/ui/styles'
import { useAuthStore } from '@store/authStore'

interface ProtectedRouteProps {
  children?: ReactNode
  allowedRoles?: string[]
}

export function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { user, clearUser, initialized } = useAuthStore()
  const location = useLocation()

  // 0. Wait until the saved session has been checked
  if (!initialized) {
    return <div className="min-h-screen bg-slate-50" aria-busy="true" />
  }

  // 1. If not authenticated, redirect to /login preserving intended destination
  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  // 2. If user account is marked as inactive/disabled
  if (!user.is_active) {
    return (
      <PageNotice
        fullScreen
        title="Your account is switched off"
        actions={
          <button type="button" onClick={() => clearUser()} className={button('main')}>
            Sign out
          </button>
        }
      >
        Ask your admin to switch it back on.
      </PageNotice>
    )
  }

  // 3. Role-based Access Guard
  if (allowedRoles && allowedRoles.length > 0) {
    const userRole = (user.role || '').toLowerCase()
    const hasRole = allowedRoles.some((r) => r.toLowerCase() === userRole)
    if (!hasRole) {
      return (
        <PageNotice
          code="403"
          title="You do not have access to this page"
          actions={
            <Link to="/dashboard" className={button('main')}>
              Go to dashboard
            </Link>
          }
        >
          Ask your admin if you need it.
        </PageNotice>
      )
    }
  }

  // 4. Authenticated, active, and permitted
  return <>{children}</>
}

export default ProtectedRoute
