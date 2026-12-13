import { useRef, useCallback, type RefObject } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Check } from 'lucide-react'

export type ButtonPhase = 'idle' | 'loading' | 'success' | 'error'

interface Props {
  phase: ButtonPhase
  btnRef?: RefObject<HTMLButtonElement | null>
}

/** Dual-ring emerald gauge — outer track + spinning arc + inner counter-rotating arc */
function LoadGauge() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5"
      aria-hidden="true"
      style={{ overflow: 'visible' }}
    >
      <style>{`
        @keyframes gauge-cw  { from { transform: rotate(0deg);   } to { transform: rotate(360deg);  } }
        @keyframes gauge-ccw { from { transform: rotate(0deg);   } to { transform: rotate(-360deg); } }
      `}</style>
      {/* Static outer track */}
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.22" strokeWidth="2" fill="none" />
      {/* Outer spinning arc */}
      <circle
        cx="12" cy="12" r="9"
        stroke="currentColor" strokeWidth="2.5" fill="none"
        strokeDasharray="20 36.5" strokeLinecap="round"
        style={{ animation: 'gauge-cw 0.9s linear infinite', transformOrigin: '12px 12px' }}
      />
      {/* Inner counter-rotating arc (smaller, dimmer) */}
      <circle
        cx="12" cy="12" r="5"
        stroke="currentColor" strokeOpacity="0.5" strokeWidth="1.5" fill="none"
        strokeDasharray="8 23.5" strokeLinecap="round"
        style={{ animation: 'gauge-ccw 0.6s linear infinite', transformOrigin: '12px 12px' }}
      />
    </svg>
  )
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
      aria-busy={phase === 'loading'}
      aria-label={
        phase === 'loading' ? 'Signing in…'
        : phase === 'success' ? 'Signed in'
        : phase === 'error'   ? 'Sign-in failed'
        : 'Sign in'
      }
      onMouseMove={handleMouseMove}
      animate={
        !reduced && phase === 'error'
          ? { x: [-5, 5, -4, 4, -2, 2, 0], transition: { duration: 0.35 } }
          : {}
      }
      className={[
        'relative h-12 w-full rounded-lg text-sm font-semibold overflow-hidden',
        'transition-colors duration-200 select-none cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
        'disabled:cursor-not-allowed disabled:opacity-80',
        phase === 'success'
          ? 'bg-emerald-500 text-white'
          : phase === 'error'
          ? 'bg-red-600/90 text-white'
          : 'bg-primary text-white hover:bg-primary-700',
      ].join(' ')}
    >
      {/* Cursor sheen on idle/loading */}
      {!reduced && (phase === 'idle' || phase === 'loading') && (
        <span
          className="absolute inset-0 pointer-events-none"
          aria-hidden="true"
          style={{
            background:
              'radial-gradient(circle 60px at var(--sheen-x, 50%) var(--sheen-y, 50%), rgba(255,255,255,0.08) 0%, transparent 60%)',
          }}
        />
      )}

      {/* Label */}
      <span className="relative z-10 flex items-center justify-center gap-2.5">
        {phase === 'loading' && (
          <>
            <LoadGauge />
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
        {phase === 'idle'  && 'Sign in'}
      </span>
    </motion.button>
  )
}
