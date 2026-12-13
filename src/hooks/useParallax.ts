import { useEffect, useRef } from 'react'
import { useMotionValue, useReducedMotion } from 'framer-motion'

/**
 * Writes --px / --py normalized cursor position (-1…1) to :root as CSS vars.
 * Also returns them as MotionValues for JS-driven transforms (card tilt, etc.).
 * Disabled automatically on:
 *  - prefers-reduced-motion: reduce
 *  - coarse pointer (touch devices)
 */
export function useParallax() {
  const reduced = useReducedMotion()
  const px = useMotionValue(0)
  const py = useMotionValue(0)
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    // Reset CSS vars to neutral on unmount or when disabled
    function clear() {
      document.documentElement.style.removeProperty('--px')
      document.documentElement.style.removeProperty('--py')
      px.set(0)
      py.set(0)
    }

    if (reduced) { clear(); return }

    const coarse = window.matchMedia('(pointer: coarse)')
    if (coarse.matches) { clear(); return }

    function onMove(e: PointerEvent) {
      if (!e.isPrimary) return
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
      rafRef.current = requestAnimationFrame(() => {
        const nx = parseFloat(((e.clientX / window.innerWidth) * 2 - 1).toFixed(4))
        const ny = parseFloat(((e.clientY / window.innerHeight) * 2 - 1).toFixed(4))
        document.documentElement.style.setProperty('--px', String(nx))
        document.documentElement.style.setProperty('--py', String(ny))
        px.set(nx)
        py.set(ny)
      })
    }

    function onCoarseChange() {
      if (coarse.matches) {
        window.removeEventListener('pointermove', onMove)
        clear()
      } else {
        window.addEventListener('pointermove', onMove, { passive: true })
      }
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    coarse.addEventListener('change', onCoarseChange)

    return () => {
      window.removeEventListener('pointermove', onMove)
      coarse.removeEventListener('change', onCoarseChange)
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
      clear()
    }
  }, [reduced, px, py])

  return { px, py }
}
