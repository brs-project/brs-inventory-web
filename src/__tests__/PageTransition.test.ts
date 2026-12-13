import { describe, it, expect } from 'vitest'
import { dur, easings, springs, pageVariants, reducedPageVariants } from '../lib/motion'

describe('motion constants', () => {
  it('dur values are positive and ordered', () => {
    expect(dur.xshort).toBeLessThan(dur.short)
    expect(dur.short).toBeLessThan(dur.medium)
    expect(dur.medium).toBeLessThan(dur.long)
    expect(dur.curtainIn).toBeGreaterThan(dur.medium)
    expect(dur.curtainOut).toBeGreaterThan(dur.short)
  })

  it('easing arrays have 4 elements in [0,1] range', () => {
    for (const easing of Object.values(easings)) {
      expect(easing).toHaveLength(4)
      for (const v of easing) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(1)
      }
    }
  })

  it('springs have type spring and positive stiffness/damping', () => {
    for (const s of Object.values(springs)) {
      expect(s.type).toBe('spring')
      expect((s as { stiffness: number }).stiffness).toBeGreaterThan(0)
      expect((s as { damping: number }).damping).toBeGreaterThan(0)
    }
  })
})

describe('pageVariants', () => {
  it('has initial, enter and exit states', () => {
    expect(pageVariants).toHaveProperty('initial')
    expect(pageVariants).toHaveProperty('enter')
    expect(pageVariants).toHaveProperty('exit')
  })

  it('initial state is hidden (opacity 0)', () => {
    expect((pageVariants.initial as { opacity: number }).opacity).toBe(0)
  })

  it('enter state has opacity 1', () => {
    expect((pageVariants.enter as { opacity: number }).opacity).toBe(1)
  })
})

describe('reducedPageVariants', () => {
  it('initial state is opacity 0', () => {
    expect((reducedPageVariants.initial as { opacity: number }).opacity).toBe(0)
  })

  it('enter state is opacity 1', () => {
    expect((reducedPageVariants.enter as { opacity: number }).opacity).toBe(1)
  })

  it('has no y transform (no motion for reduced)', () => {
    expect((reducedPageVariants.initial as Record<string, unknown>).y).toBeUndefined()
  })
})

// --- Transition state machine logic ---
type Phase = 'idle' | 'entering' | 'holding' | 'exiting'

function reducePhase(phase: Phase, event: 'curtainInComplete' | 'routeReady' | 'curtainOutComplete'): Phase {
  if (event === 'curtainInComplete' && phase === 'entering') return 'holding'
  if (event === 'routeReady' && phase === 'holding') return 'exiting'
  if (event === 'curtainOutComplete' && phase === 'exiting') return 'idle'
  return phase
}

describe('transition phase state machine', () => {
  it('entering → holding on curtainInComplete', () => {
    expect(reducePhase('entering', 'curtainInComplete')).toBe('holding')
  })

  it('holding → exiting on routeReady', () => {
    expect(reducePhase('holding', 'routeReady')).toBe('exiting')
  })

  it('exiting → idle on curtainOutComplete', () => {
    expect(reducePhase('exiting', 'curtainOutComplete')).toBe('idle')
  })

  it('ignores out-of-sequence events', () => {
    expect(reducePhase('idle', 'curtainInComplete')).toBe('idle')
    expect(reducePhase('idle', 'routeReady')).toBe('idle')
    expect(reducePhase('entering', 'routeReady')).toBe('entering')
  })
})
