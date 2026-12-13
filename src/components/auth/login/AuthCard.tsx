import { type ReactNode } from 'react'
import { motion, useTransform, type MotionValue } from 'framer-motion'
import { BrsMark } from './BrsMark'
import { easings, dur } from '@lib/motion'

interface Props {
  children: ReactNode
  sessionExpired?: boolean
  /** Normalized cursor position from useParallax (-1…1). Pass for desktop tilt. */
  px?: MotionValue<number>
  py?: MotionValue<number>
}

export function AuthCard({ children, sessionExpired, px, py }: Props) {
  // Tilt at most ±2° from cursor position. Falls back to no-tilt when props are absent.
  // useTransform must be called unconditionally; we achieve this via a child component.

  return (
    <div
      className="flex flex-col h-full items-center justify-center px-6 py-10 lg:px-16 overflow-y-auto"
      style={{ background: 'linear-gradient(160deg, #0A1A12 0%, #060F0A 100%)' }}
    >
      <motion.div
        className="w-full max-w-[400px]"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: dur.long, ease: easings.out, delay: 0.15 }}
      >
        {/* Inner wrapper — applies tilt only when motion values are present */}
        {px && py
          ? <TiltWrapper px={px} py={py}>{cardContent({ children, sessionExpired })}</TiltWrapper>
          : cardContent({ children, sessionExpired })
        }
      </motion.div>
    </div>
  )
}

function TiltWrapper({
  children,
  px,
  py,
}: {
  children: ReactNode
  px: MotionValue<number>
  py: MotionValue<number>
}) {
  const rotateY = useTransform(px, [-1, 1], [-2, 2])
  const rotateX = useTransform(py, [-1, 1], [1, -1])

  return (
    <motion.div
      style={{
        rotateX,
        rotateY,
        perspective: 1200,
        transformStyle: 'preserve-3d',
        willChange: 'transform',
      }}
    >
      {children}
    </motion.div>
  )
}

function cardContent({
  children,
  sessionExpired,
}: {
  children: ReactNode
  sessionExpired?: boolean
}) {
  return (
    <>
      {/* Mobile brand mark — hidden on lg */}
      <motion.div
        className="flex lg:hidden items-center gap-3 mb-8"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: dur.medium, delay: 0.05 }}
      >
        <BrsMark className="h-7 w-7 text-emerald-400" />
        <span className="text-white font-semibold tracking-wide text-sm">BRS Inventory</span>
      </motion.div>

      {sessionExpired && (
        <motion.div
          role="status"
          aria-live="polite"
          className="mb-5 rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-300/90"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: dur.short }}
        >
          Your session ended. Sign in again to continue.
        </motion.div>
      )}

      {children}
    </>
  )
}
