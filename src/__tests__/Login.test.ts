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
})
