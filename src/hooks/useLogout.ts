import { useCallback } from 'react'
import { useAuth } from './useAuth'
import { usePageTransition } from '@components/transition/TransitionContext'

export function useLogout() {
  const { signOutNoNavigate } = useAuth()
  const { runTransition } = usePageTransition()

  return useCallback(() => {
    // Start curtain animation toward /login, then clear auth state
    runTransition({ to: '/login', variant: 'logout' })
    // Slight delay so curtain begins before the store clears (avoids flash of login redirect)
    setTimeout(signOutNoNavigate, 200)
  }, [runTransition, signOutNoNavigate])
}
