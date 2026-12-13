import { type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { BrsMark } from './BrsMark'
import { easings, dur } from '@lib/motion'

interface Props {
  children: ReactNode
  sessionExpired?: boolean
}

export function AuthCard({ children, sessionExpired }: Props) {
  return (
    <div className="flex flex-col h-full items-center justify-center px-6 py-10 lg:px-16 overflow-y-auto"
      style={{ background: 'linear-gradient(160deg, #0A1A12 0%, #060F0A 100%)' }}
    >
      <motion.div
        className="w-full max-w-[380px]"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: dur.long, ease: easings.out, delay: 0.15 }}
      >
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
            className="mb-5 rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-300/90"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: dur.short }}
          >
            Your session ended. Sign in again to continue.
          </motion.div>
        )}

        {children}
      </motion.div>
    </div>
  )
}
