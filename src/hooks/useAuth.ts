import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '@store/authStore'
import type { UserProfile } from '@types'
import { signInWithEmail, sendPasswordReset, signOutEverywhere } from '@/services/authService'

export function useAuth() {
  const navigate = useNavigate()
  const { user, setUser, clearUser, isLoading: storeLoading, setIsLoading: setStoreLoading } = useAuthStore()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  /** Signs in with Supabase and loads the person's role. */
  const signIn = async (email: string, password: string): Promise<UserProfile> => {
    setLoading(true)
    setStoreLoading(true)
    setError(null)
    try {
      const profile = await signInWithEmail(email, password)
      setUser(profile)
      return profile
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not sign in. Try again.'
      setError(msg)
      throw err
    } finally {
      setLoading(false)
      setStoreLoading(false)
    }
  }

  /** Emails a password reset link. */
  const resetPassword = async (email: string): Promise<boolean> => {
    setLoading(true)
    setError(null)
    try {
      await sendPasswordReset(email)
      return true
    } finally {
      setLoading(false)
    }
  }

  /** Sign out and go to the login page. */
  const signOut = () => {
    void signOutEverywhere()
    clearUser()
    navigate('/login', { replace: true })
  }

  /** Sign out without navigating — for use with the transition system. */
  const signOutNoNavigate = () => {
    void signOutEverywhere()
    clearUser()
  }

  /**
   * Get current authenticated user
   */
  const getCurrentUser = (): UserProfile | null => {
    return user
  }

  return {
    user,
    isLoading: loading || storeLoading,
    error,
    setError,
    signIn,
    resetPassword,
    signOut,
    signOutNoNavigate,
    getCurrentUser,
  }
}
