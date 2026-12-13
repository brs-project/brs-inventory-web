import { AnimatePresence, motion } from 'framer-motion'

export function CapsLockHint({ visible }: { visible: boolean }) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.p
          key="caps"
          role="status"
          className="text-[11px] text-amber-400/80 flex items-center gap-1.5 mt-1"
          initial={{ opacity: 0, y: -4, height: 0 }}
          animate={{ opacity: 1, y: 0, height: 'auto' }}
          exit={{ opacity: 0, y: -4, height: 0 }}
          transition={{ duration: 0.15 }}
        >
          <span aria-hidden="true">⇪</span>
          Caps Lock is on
        </motion.p>
      )}
    </AnimatePresence>
  )
}
