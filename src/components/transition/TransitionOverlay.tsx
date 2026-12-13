import { useContext, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { TransitionContext } from './TransitionContext'
import { BrsMark } from '@components/auth/login/BrsMark'

export function TransitionOverlay() {
  const navigate = useNavigate()
  const reduced = useReducedMotion()
  const { state, _registerNavigate, _callNavigate, _onCurtainInComplete, _onCurtainOutComplete, _onRouteReady } =
    useContext(TransitionContext)

  useEffect(() => {
    _registerNavigate(navigate)
  }, [navigate, _registerNavigate])

  // When phase becomes 'holding', fire the navigation
  useEffect(() => {
    if (state.phase === 'holding') {
      _callNavigate(state.to)
      // Fallback: start exiting after 300ms if PageTransition didn't signal ready
      const t = setTimeout(_onRouteReady, 300)
      return () => clearTimeout(t)
    }
  }, [state.phase, state.to, _callNavigate, _onRouteReady])

  const { phase, variant, origin } = state
  const active = phase !== 'idle'
  const ox = origin.x
  const oy = origin.y

  // For reduced-motion: simple opacity fade
  if (reduced) {
    return (
      <AnimatePresence>
        {active && (
          <motion.div
            key="overlay-reduced"
            className="fixed inset-0 z-[200] bg-primary flex items-center justify-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          >
            <BrsMark className="h-16 w-16 text-emerald-300 opacity-80" />
          </motion.div>
        )}
      </AnimatePresence>
    )
  }

  // Login-success: clip-path circle expand from button origin → slide up
  if (variant === 'login-success' || variant === 'guard-redirect') {
    return (
      <AnimatePresence>
        {(phase === 'entering' || phase === 'holding' || phase === 'exiting') && (
          <motion.div
            key="curtain-login"
            className="fixed inset-0 z-[200] flex items-center justify-center"
            style={{
              background: 'linear-gradient(135deg, #03150E 0%, #062217 50%, #0B3D26 100%)',
            }}
            initial={
              phase === 'entering'
                ? { clipPath: `circle(0% at ${ox}px ${oy}px)` }
                : undefined
            }
            animate={
              phase === 'entering'
                ? {
                    clipPath: `circle(200vmax at ${ox}px ${oy}px)`,
                    transition: { duration: 0.4, ease: [0.65, 0, 0.35, 1] },
                  }
                : phase === 'exiting'
                ? {
                    y: '-100%',
                    transition: { duration: 0.32, ease: [0.16, 1, 0.3, 1] },
                  }
                : {}
            }
            onAnimationComplete={() => {
              if (phase === 'entering') _onCurtainInComplete()
              if (phase === 'exiting') _onCurtainOutComplete()
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.7 }}
              animate={
                phase === 'holding' || phase === 'exiting'
                  ? { opacity: 1, scale: 1, transition: { delay: 0.05, duration: 0.2, ease: [0.16, 1, 0.3, 1] } }
                  : { opacity: 0, scale: 0.7 }
              }
            >
              <BrsMark className="h-20 w-20 text-emerald-400" />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    )
  }

  // Logout: emerald wipe from bottom
  if (variant === 'logout') {
    return (
      <AnimatePresence>
        {(phase === 'entering' || phase === 'holding' || phase === 'exiting') && (
          <motion.div
            key="curtain-logout"
            className="fixed inset-0 z-[200] flex items-center justify-center"
            style={{
              background: 'linear-gradient(180deg, #062217 0%, #03150E 100%)',
            }}
            initial={{ y: '100%' }}
            animate={
              phase === 'entering' || phase === 'holding'
                ? {
                    y: '0%',
                    transition: { duration: 0.5, ease: [0.16, 1, 0.3, 1] },
                  }
                : phase === 'exiting'
                ? {
                    opacity: 0,
                    transition: { duration: 0.3, ease: [0.65, 0, 0.35, 1] },
                  }
                : {}
            }
            onAnimationComplete={() => {
              if (phase === 'entering') _onCurtainInComplete()
              if (phase === 'exiting') _onCurtainOutComplete()
            }}
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={
                phase === 'holding' ? { opacity: 1, transition: { duration: 0.2 } } : {}
              }
            >
              <BrsMark className="h-16 w-16 text-emerald-400 opacity-60" />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    )
  }

  // Generic: no overlay, AnimatePresence handles the route exit
  return null
}
