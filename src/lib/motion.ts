import type { Variants, Transition } from 'framer-motion'

export const springs = {
  entry: { type: 'spring', stiffness: 120, damping: 16 } as Transition,
  snappy: { type: 'spring', stiffness: 300, damping: 24 } as Transition,
  gentle: { type: 'spring', stiffness: 80, damping: 20 } as Transition,
}

export const easings = {
  out: [0.16, 1, 0.3, 1] as [number, number, number, number],
  inOut: [0.65, 0, 0.35, 1] as [number, number, number, number],
  decelerate: [0, 0, 0.2, 1] as [number, number, number, number],
}

export const dur = {
  xshort: 0.12,
  short: 0.18,
  medium: 0.24,
  long: 0.4,
  letterStagger: 0.025,
  cardStagger: 0.06,
  checkmark: 0.28,
  curtainIn: 0.4,
  curtainOut: 0.32,
  logoutIn: 0.5,
} as const

export const pageVariants: Variants = {
  initial: { opacity: 0, y: 8 },
  enter: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.24, ease: [0.16, 1, 0.3, 1] },
  },
  exit: {
    opacity: 0,
    y: -4,
    transition: { duration: 0.18, ease: [0.65, 0, 0.35, 1] },
  },
}

export const reducedPageVariants: Variants = {
  initial: { opacity: 0 },
  enter: { opacity: 1, transition: { duration: 0.15 } },
  exit: { opacity: 0, transition: { duration: 0.15 } },
}
