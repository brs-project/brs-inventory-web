import { useContext, useEffect, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { TransitionContext } from './TransitionContext'
import { pageVariants, reducedPageVariants } from '@lib/motion'

interface Props {
  children: ReactNode
}

export function PageTransition({ children }: Props) {
  const { _onRouteReady } = useContext(TransitionContext)
  const reduced = useReducedMotion()

  // Signal to overlay that the new route has mounted
  useEffect(() => {
    _onRouteReady()
  }, [_onRouteReady])

  return (
    <motion.div
      variants={reduced ? reducedPageVariants : pageVariants}
      initial="initial"
      animate="enter"
      exit="exit"
      style={{ willChange: 'opacity, transform' }}
    >
      {children}
    </motion.div>
  )
}
