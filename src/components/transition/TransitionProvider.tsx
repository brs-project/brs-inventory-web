import { useState, useCallback, useRef, type ReactNode } from 'react'
import { TransitionContext, type TransitionState } from './TransitionContext'
import type { RunTransitionOptions } from './types'

export function TransitionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<TransitionState>({
    phase: 'idle',
    variant: 'generic',
    to: '',
    origin: { x: 0, y: 0 },
  })
  const navigateFnRef = useRef<((to: string, opts?: { replace?: boolean }) => void) | null>(null)

  const runTransition = useCallback((opts: RunTransitionOptions) => {
    const { to, variant = 'generic', origin } = opts
    const o = origin ?? {
      x: typeof window !== 'undefined' ? window.innerWidth / 2 : 0,
      y: typeof window !== 'undefined' ? window.innerHeight / 2 : 0,
    }
    setState({ phase: 'entering', variant, to, origin: o })
  }, [])

  const _onCurtainInComplete = useCallback(() => {
    setState(s => ({ ...s, phase: 'holding' }))
  }, [])

  const _onCurtainOutComplete = useCallback(() => {
    setState(s => ({ ...s, phase: 'idle' }))
  }, [])

  const _onRouteReady = useCallback(() => {
    setState(s => (s.phase === 'holding' ? { ...s, phase: 'exiting' } : s))
  }, [])

  const _registerNavigate = useCallback(
    (fn: (to: string, opts?: { replace?: boolean }) => void) => {
      navigateFnRef.current = fn
    },
    [],
  )

  const _callNavigate = useCallback((to: string) => {
    navigateFnRef.current?.(to, { replace: true })
  }, [])

  return (
    <TransitionContext.Provider
      value={{
        state,
        runTransition,
        _onCurtainInComplete,
        _onCurtainOutComplete,
        _onRouteReady,
        _registerNavigate,
        _callNavigate,
      }}
    >
      {children}
    </TransitionContext.Provider>
  )
}
