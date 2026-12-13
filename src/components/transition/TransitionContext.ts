import { createContext, useContext } from 'react'
import type { RunTransitionOptions, CurtainPhase, TransitionVariant } from './types'

export interface TransitionState {
  phase: CurtainPhase
  variant: TransitionVariant
  to: string
  origin: { x: number; y: number }
}

export interface TransitionContextValue {
  state: TransitionState
  runTransition: (opts: RunTransitionOptions) => void
  _onCurtainInComplete: () => void
  _onCurtainOutComplete: () => void
  _onRouteReady: () => void
  _registerNavigate: (fn: (to: string, opts?: { replace?: boolean }) => void) => void
  _callNavigate: (to: string) => void
}

const noop = () => {}

export const TransitionContext = createContext<TransitionContextValue>({
  state: { phase: 'idle', variant: 'generic', to: '', origin: { x: 0, y: 0 } },
  runTransition: noop,
  _onCurtainInComplete: noop,
  _onCurtainOutComplete: noop,
  _onRouteReady: noop,
  _registerNavigate: noop,
  _callNavigate: noop,
})

export function usePageTransition() {
  const ctx = useContext(TransitionContext)
  return {
    runTransition: ctx.runTransition,
    isTransitioning: ctx.state.phase !== 'idle',
  }
}
