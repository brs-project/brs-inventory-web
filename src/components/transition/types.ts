export type TransitionVariant = 'login-success' | 'logout' | 'guard-redirect' | 'generic'
export type CurtainPhase = 'idle' | 'entering' | 'holding' | 'exiting'

export interface RunTransitionOptions {
  to: string
  variant?: TransitionVariant
  origin?: { x: number; y: number }
}
