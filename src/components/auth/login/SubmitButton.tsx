import { useRef, useCallback, type RefObject } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Loader2, Check } from 'lucide-react'

export type ButtonPhase = 'idle' | 'loading' | 'success' | 'error'

interface Props {
  phase: ButtonPhase
  btnRef?: RefObject<HTMLButtonElement | null>
}

export function SubmitButton({ phase, btnRef }: Props) {
  const reduced = useReducedMotion()

  const btnEl = useRef<HTMLButtonElement | null>(null)
  const rafId = useRef<number | null>(null)

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    if (reduced) return
    const el = (btnRef?.current ?? btnEl.current)
    if (!el) return
    if (rafId.current !== null) cancelAnimationFrame(rafId.current)
    rafId.current = requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect()
      const x = ((e.clientX - rect.left) / rect.width) * 100
      const y = ((e.clientY - rect.top) / rect.height) * 100
      el.style.setProperty('--sheen-x', `${x}%`)
      el.style.setProperty('--sheen-y', `${y}%`)
    })
  }, [reduced, btnRef])

  const disabled = phase === 'loading' || phase === 'success'

  return (
    <motion.button
      ref={(el) => {
        btnEl.current = el
        if (btnRef) (btnRef as React.MutableRefObject<HTMLButtonElement | null>).current = el
      }}
      type="submit"
      disabled={disabled}
      onMouseMove={handleMouseMove}
      animate={
        phase === 'error'
          ? { x: [-5, 5, -4, 4, -2, 2, 0], transition: { duration: 0.35 } }
          : {}
      }
      className={[
        'relative h-12 w-full rounded-lg text-sm font-semibold overflow-hidden',
        'transition-all duration-200 select-none',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
        phase === 'success'
          ? 'bg-emerald-500 text-white'
          : phase === 'error'
          ? 'bg-red-600/90 text-white'
          : 'bg-primary text-white hover:bg-primary-700 disabled:opacity-70',
        'cursor-pointer disabled:cursor-not-allowed',
      ].join(' ')}
      style={{
        background:
          phase === 'idle' || phase === 'loading'
            ? undefined
            : undefined,
      }}
    >
      {/* Cursor sheen */}
      {!reduced && (phase === 'idle' || phase === 'loading') && (
        <span
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle 60px at var(--sheen-x, 50%) var(--sheen-y, 50%), rgba(255,255,255,0.08) 0%, transparent 60%)',
          }}
        />
      )}

      {/* Label */}
      <span className="relative z-10 flex items-center justify-center gap-2">
        {phase === 'loading' && (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Signing in…
          </>
        )}
        {phase === 'success' && (
          <motion.span
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 20 }}
          >
            <Check className="h-5 w-5" strokeWidth={2.5} />
          </motion.span>
        )}
        {phase === 'error' && 'Wrong email or password'}
        {phase === 'idle' && 'Sign in'}
      </span>
    </motion.button>
  )
}
