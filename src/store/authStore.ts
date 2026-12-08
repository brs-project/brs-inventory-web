import { create } from 'zustand'
import type { UserProfile } from '@/types'

export interface AuthState {
  user: UserProfile | null
  isLoading: boolean
  /** False until the saved session has been checked on page load. */
  initialized: boolean
  /** True when the server ended the session while the person was signed in. */
  sessionExpired: boolean
  setSessionExpired: (v: boolean) => void
  setInitialized: (v: boolean) => void
  setUser: (user: UserProfile | null) => void
  setIsLoading: (isLoading: boolean) => void
  clearUser: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isLoading: false,
  initialized: false,
  sessionExpired: false,
  setSessionExpired: (sessionExpired) => set({ sessionExpired }),
  setInitialized: (initialized) => set({ initialized }),
  setUser: (user) => set({ user, isLoading: false }),
  setIsLoading: (isLoading) => set({ isLoading }),
  clearUser: () => set({ user: null, isLoading: false }),
}))
