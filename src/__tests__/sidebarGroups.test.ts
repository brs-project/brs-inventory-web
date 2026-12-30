// @vitest-environment jsdom
/**
 * Sidebar groups that fold: Rates, Reports, Masters and Admin, one open at a time.
 * The real component, clicked and used from the keyboard, on the desktop and in the mobile menu.
 */
import { createElement, useEffect } from 'react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NAV_GROUPS, OPEN_GROUP_KEY, visibleNavGroups } from '@lib/navConfig'

const auth = vi.hoisted(() => ({ role: 'admin' }))
vi.mock('@hooks/useAuth', () => ({ useAuth: () => ({ user: { role: auth.role, full_name: 'Asha Rao' } }) }))
vi.mock('@hooks/useLogout', () => ({ useLogout: () => () => undefined }))

let Sidebar: typeof import('../components/layout/Sidebar').Sidebar
let MobileNav: typeof import('../components/layout/MobileNav').MobileNav
beforeAll(async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  Sidebar = (await import('../components/layout/Sidebar')).Sidebar
  MobileNav = (await import('../components/layout/MobileNav')).MobileNav
}, 60_000)
beforeEach(() => localStorage.clear())
afterEach(cleanup)

let go: (to: string) => void = () => undefined
const Go = () => {
  const navigate = useNavigate()
  useEffect(() => {
    go = navigate
  }, [navigate])
  return null
}
const PLACES = ['desktop', 'mobile menu'] as const
type Place = (typeof PLACES)[number]
function show(role: string, path: string, place: Place = 'desktop') {
  auth.role = role
  const menu = place === 'desktop' ? createElement(Sidebar) : createElement(MobileNav, { isOpen: true, onClose: () => undefined })
  return render(createElement(MemoryRouter, { initialEntries: [path] }, createElement(Go), menu))
}
const FOLDING = ['Rates', 'Reports', 'Masters', 'Admin']
const nav = () => screen.getByRole('navigation', { name: 'Main' })
const heading = (title: string) => within(nav()).getByRole('button', { name: new RegExp(`^${title}`) })
const openOnes = () => within(nav()).getAllByRole('button').filter((b) => b.getAttribute('aria-expanded') === 'true').map((b) => b.textContent!.replace(/,.*/, ''))
const link = (name: string) => within(nav()).queryByRole('link', { name })

describe('the menu', () => {
  it('Rates sits directly above Reports and holds Rate Contracts and Rate Variance, at their old addresses', () => {
    expect(NAV_GROUPS.map((g) => g.title ?? 'Dashboard')).toEqual(['Dashboard', 'Operations', 'Rates', 'Reports', 'Masters', 'Admin'])
    expect(NAV_GROUPS.find((g) => g.id === 'rates')!.items.map((i) => [i.label, i.to, i.adminOnly])).toEqual([
      ['Rate Contracts', '/master/party-rates', true],
      ['Rate Variance', '/reports/rate-diff-qty', true],
    ])
    for (const id of ['masters', 'reports']) expect(NAV_GROUPS.find((g) => g.id === id)!.items.some((i) => /Rate|Contract/.test(i.label))).toBe(false)
  })
  it.each(['manager', 'accountant', 'auditor', 'operator', 'viewer'])('%s has no Rates group', (role) => {
    expect(visibleNavGroups(role).some((g) => g.id === 'rates')).toBe(false)
    show(role, '/dashboard')
    expect(nav().textContent).not.toMatch(/rate|contract|variance/i)
  })
  it.each([['manager', ['Reports', 'Masters', 'Admin']], ['accountant', ['Masters']], ['auditor', ['Reports', 'Masters']], ['operator', ['Masters']], ['viewer', ['Masters']]])('%s sees no heading for an empty group', (role, titles) => {
    show(role, '/dashboard')
    expect(within(nav()).getAllByRole('button').map((b) => b.textContent)).toEqual(titles)
  })
})

describe.each(PLACES)('folding, %s', (place) => {
  it('on the Dashboard every group starts closed, and Dashboard and Operations are always there', () => {
    show('admin', '/dashboard', place)
    expect(within(nav()).getAllByRole('button').map((b) => b.textContent)).toEqual(FOLDING)
    expect(openOnes()).toEqual([])
    for (const name of ['Dashboard', 'Inward', 'Dispatch', 'Bills']) expect(link(name), name).toBeTruthy()
  })
  it('opening one closes the other, and the fixed items stay', async () => {
    show('admin', '/dashboard', place)
    for (const title of FOLDING) {
      fireEvent.click(heading(title))
      expect(openOnes()).toEqual([title])
      for (const name of ['Dashboard', 'Inward', 'Dispatch', 'Bills']) expect(link(name), name).toBeTruthy()
    }
    await waitFor(() => expect(link('Rate Contracts')).toBeNull())
    expect(link('Users')).toBeTruthy()
    fireEvent.click(heading('Admin'))
    expect(openOnes()).toEqual([])
  })
  it.each([
    ['/master/party-rates', 'Rates', 'Rate Contracts'],
    ['/reports/rate-diff-qty', 'Rates', 'Rate Variance'],
    ['/reports/sauda', 'Reports', 'Reports'],
    ['/reports/supplier-ledger', 'Reports', 'Supplier Ledger'],
    ['/master?tab=grades', 'Masters', 'Quality Grades'],
    ['/settings/users', 'Admin', 'Users'],
  ])('%s opens %s by itself and marks %s', (path, title, item) => {
    show('admin', path, place)
    expect(openOnes()).toEqual([title])
    expect(link(item)!.getAttribute('aria-current')).toBe('page')
    expect(nav().querySelectorAll('[aria-current=page]')).toHaveLength(1)
  })
  it('works from the keyboard: real buttons, arrows open and close, Enter and Space are the browser\'s own', () => {
    show('admin', '/dashboard', place)
    const h = heading('Rates')
    expect([h.tagName, h.getAttribute('type'), h.tabIndex, h.getAttribute('aria-expanded')]).toEqual(['BUTTON', 'button', 0, 'false'])
    h.focus()
    fireEvent.keyDown(h, { key: 'ArrowRight' })
    expect(openOnes()).toEqual(['Rates'])
    expect(document.getElementById(h.getAttribute('aria-controls')!)!.textContent).toContain('Rate Contracts')
    fireEvent.keyDown(h, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(link('Rate Contracts'))
    h.focus()
    fireEvent.keyDown(h, { key: 'ArrowLeft' })
    expect(openOnes()).toEqual([])
  })
})

describe('moving between pages', () => {
  it('the group of the new page opens and the other one closes', () => {
    show('admin', '/master?tab=parties')
    act(() => go('/reports/rate-diff-qty'))
    expect(openOnes()).toEqual(['Rates'])
  })
  it('it opens again for the next page of the same group, even after another group was opened by hand', () => {
    show('admin', '/reports/sauda')
    fireEvent.click(heading('Masters'))
    expect(openOnes()).toEqual(['Masters'])
    act(() => go('/reports/supplier-ledger'))
    expect(openOnes()).toEqual(['Reports'])
  })
  it('a group closed by hand on its own page says it holds the page', () => {
    show('admin', '/reports/sauda')
    fireEvent.click(heading('Reports'))
    expect(openOnes()).toEqual([])
    expect(heading('Reports').textContent).toContain('contains the current page')
  })
})

describe('remembered group', () => {
  it('the group opened by hand is open again on the Dashboard; an automatic open is not remembered', () => {
    show('admin', '/settings/users')
    expect(localStorage.getItem(OPEN_GROUP_KEY)).toBeNull()
    fireEvent.click(heading('Masters'))
    cleanup()
    show('admin', '/dashboard')
    expect(openOnes()).toEqual(['Masters'])
    fireEvent.click(heading('Masters'))
    cleanup()
    show('admin', '/dashboard')
    expect(openOnes()).toEqual([])
  })
  it('the page being viewed wins over the remembered group, and values saved by older versions do nothing', () => {
    localStorage.setItem(OPEN_GROUP_KEY, 'masters')
    localStorage.setItem('brs.sidebar.groups.v2', JSON.stringify({ v: 2, groups: { operations: false, reports: true, admin: true } }))
    show('admin', '/master/party-rates')
    expect(openOnes()).toEqual(['Rates'])
    expect(link('Inward')).toBeTruthy()
    expect(localStorage.getItem('brs.sidebar.groups.v2')).toBeNull()
  })
  it('a group the role cannot see is never opened', () => {
    localStorage.setItem(OPEN_GROUP_KEY, 'rates')
    show('operator', '/dashboard')
    expect(openOnes()).toEqual([])
  })
})
