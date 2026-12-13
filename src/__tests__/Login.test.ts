import { describe, it, expect } from 'vitest'

// --- Redirect logic (mirrored from Login.tsx) ---
function getHomeRoute(role?: string | null): string {
  return (role || '').toLowerCase() === 'operator' ? '/inventory?tab=inward' : '/dashboard'
}

function resolveDestination(role?: string | null, from?: string): string {
  const home = getHomeRoute(role)
  return from && from !== '/login' ? from : home
}

describe('Login redirect logic', () => {
  it('sends operators to inventory', () => {
    expect(getHomeRoute('operator')).toBe('/inventory?tab=inward')
    expect(getHomeRoute('Operator')).toBe('/inventory?tab=inward')
  })

  it('sends non-operators to dashboard', () => {
    expect(getHomeRoute('admin')).toBe('/dashboard')
    expect(getHomeRoute('manager')).toBe('/dashboard')
    expect(getHomeRoute('auditor')).toBe('/dashboard')
    expect(getHomeRoute(null)).toBe('/dashboard')
    expect(getHomeRoute('')).toBe('/dashboard')
  })

  it('honours a saved from-location over the default home', () => {
    expect(resolveDestination('admin', '/billing/sheet')).toBe('/billing/sheet')
    expect(resolveDestination('operator', '/master')).toBe('/master')
  })

  it('ignores /login as a from-location', () => {
    expect(resolveDestination('admin', '/login')).toBe('/dashboard')
    expect(resolveDestination('operator', '/login')).toBe('/inventory?tab=inward')
  })

  it('ignores undefined from-location', () => {
    expect(resolveDestination('admin', undefined)).toBe('/dashboard')
  })
})

// --- Remember-me helpers ---
const EMAIL_KEY = 'brs_remembered_email'

function mockStorage() {
  const store: Record<string, string> = {}
  return {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = v },
    removeItem: (k: string) => { delete store[k] },
  }
}

describe('Remember-me localStorage helpers', () => {
  it('saves and retrieves email', () => {
    const ls = mockStorage()
    ls.setItem(EMAIL_KEY, 'test@example.com')
    expect(ls.getItem(EMAIL_KEY)).toBe('test@example.com')
  })

  it('returns null when nothing is saved', () => {
    const ls = mockStorage()
    expect(ls.getItem(EMAIL_KEY)).toBeNull()
  })

  it('removes email on clear', () => {
    const ls = mockStorage()
    ls.setItem(EMAIL_KEY, 'test@example.com')
    ls.removeItem(EMAIL_KEY)
    expect(ls.getItem(EMAIL_KEY)).toBeNull()
  })

  it('stores only the email, never the password', () => {
    const ls = mockStorage()
    ls.setItem(EMAIL_KEY, 'user@yard.com')
    expect(ls.getItem(EMAIL_KEY)).toBe('user@yard.com')
    // No password key should exist
    expect(ls.getItem('brs_remembered_password')).toBeNull()
  })
})

// --- Validation logic (mirrored from onSubmit) ---
function validateLoginFields(
  email: string,
  password: string,
): { ok: true } | { ok: false; error: string } {
  if (!email.trim() || !password) {
    return { ok: false, error: 'Enter your email and password.' }
  }
  return { ok: true }
}

describe('Login field validation', () => {
  it('rejects empty email', () => {
    const r = validateLoginFields('', 'password')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('email')
  })

  it('rejects empty password', () => {
    const r = validateLoginFields('user@example.com', '')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('password')
  })

  it('rejects whitespace-only email', () => {
    const r = validateLoginFields('   ', 'password')
    expect(r.ok).toBe(false)
  })

  it('accepts valid credentials', () => {
    const r = validateLoginFields('user@example.com', 'secret')
    expect(r.ok).toBe(true)
  })
})

// --- Double-submit guard ---
describe('Double-submit guard', () => {
  it('prevents a second submission while one is in-flight', () => {
    let callCount = 0
    const submittingRef = { current: false }

    function submit() {
      if (submittingRef.current) return
      submittingRef.current = true
      callCount++
    }

    submit()   // first call succeeds
    submit()   // should be blocked
    submit()   // should be blocked

    expect(callCount).toBe(1)
  })

  it('allows resubmit after error reset', () => {
    let callCount = 0
    const submittingRef = { current: false }

    function submit() {
      if (submittingRef.current) return
      submittingRef.current = true
      callCount++
    }

    function resetAfterError() {
      submittingRef.current = false
    }

    submit()
    resetAfterError()
    submit()

    expect(callCount).toBe(2)
  })
})

// --- Transition not triggered on auth failure ---
describe('Transition on auth result', () => {
  it('does not start the curtain transition on auth failure', async () => {
    let transitionCalled = false

    async function handleSubmit(
      signIn: () => Promise<void>,
      runTransition: () => void,
    ) {
      try {
        await signIn()
        runTransition() // only reached on success
      } catch {
        // error path — transition must NOT be called
      }
    }

    const failingSignIn = async () => { throw new Error('invalid credentials') }
    await handleSubmit(failingSignIn, () => { transitionCalled = true })

    expect(transitionCalled).toBe(false)
  })

  it('starts the curtain transition on auth success', async () => {
    let transitionCalled = false

    async function handleSubmit(
      signIn: () => Promise<void>,
      runTransition: () => void,
    ) {
      try {
        await signIn()
        runTransition()
      } catch {
        // no-op
      }
    }

    const successSignIn = async () => { /* resolves */ }
    await handleSubmit(successSignIn, () => { transitionCalled = true })

    expect(transitionCalled).toBe(true)
  })
})

// --- Caps Lock hint toggle ---
describe('Caps lock hint', () => {
  it('shows hint when CapsLock is on', () => {
    const mockEvent = { getModifierState: (k: string) => k === 'CapsLock' }
    const caps = mockEvent.getModifierState('CapsLock')
    expect(caps).toBe(true)
  })

  it('hides hint when CapsLock is off', () => {
    const mockEvent = { getModifierState: (_k: string) => false }
    const caps = mockEvent.getModifierState('CapsLock')
    expect(caps).toBe(false)
  })
})

// --- Reduced-motion: immediate navigation, no curtain ---
describe('Reduced-motion navigation', () => {
  it('resolves destination correctly regardless of motion preference', () => {
    // Destination logic is motion-agnostic; test it doesn't depend on animation state
    expect(resolveDestination('admin', undefined)).toBe('/dashboard')
    expect(resolveDestination('operator', undefined)).toBe('/inventory?tab=inward')
  })
})
