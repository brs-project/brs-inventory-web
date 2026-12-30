/**
 * Sidebar polish: default open/closed state, active-group auto-open, saved-state migration,
 * and rate wording in every string the sidebar can show. The role table itself stays in sidebarNav.test.ts.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { NAV_GROUPS, activeGroupId, firstOpenGroup, flyoutLabel, groupToggleLabel, isFlyoutGroup, navTexts, visibleNavGroups } from '@lib/navConfig'

const ROLES = ['admin', 'manager', 'accountant', 'auditor', 'operator', 'viewer'] as const
const NON_ADMIN = ROLES.filter((r) => r !== 'admin')
const RATE_WORDS = /rate|variance|contract|actual|agreed|sauda|recover|payable|margin|pay\b/i

describe('which group is open first', () => {
  const admin = visibleNavGroups('admin')
  it('none, until one is opened by hand or holds the page', () => {
    expect(firstOpenGroup(admin, null, null)).toBeNull()
  })
  it('the one opened by hand before', () => {
    expect(firstOpenGroup(admin, null, 'masters')).toBe('masters')
  })
  it('the one that holds the page, even when another was opened by hand', () => {
    const id = activeGroupId(admin, '/master', '?tab=grades')
    expect(id).toBe('masters')
    expect(firstOpenGroup(admin, id, 'reports')).toBe('masters')
  })
  it('a page in an always open group leaves the choice alone', () => {
    const id = activeGroupId(admin, '/inventory', '?tab=dispatch')
    expect(id).toBe('operations')
    expect(firstOpenGroup(admin, id, 'reports')).toBe('reports')
  })
  it('values from older versions, unknown or damaged ones open nothing', () => {
    for (const raw of ['', 'not json', '[]', '{"v":2,"groups":{"masters":true}}', '{"masters":true}', 'nope']) expect(firstOpenGroup(admin, null, raw), raw).toBeNull()
  })
})

describe('rate wording', () => {
  for (const role of NON_ADMIN) {
    it(`${role}: no rate wording in any label, group title, tooltip, flyout title or aria-label`, () => {
      expect(navTexts(role).filter((t) => RATE_WORDS.test(t))).toEqual([])
    })
  }
  it('flyout and group labels exist for every group a role sees and are built from titles only', () => {
    for (const g of NAV_GROUPS.filter((g) => g.title)) {
      expect(groupToggleLabel(g)).toBe(`${g.title} group`)
      expect(flyoutLabel(g)).toBe(`${g.title} menu`)
    }
  })
  it('the rail uses a flyout only for folding groups with several items', () => {
    expect(NAV_GROUPS.filter(isFlyoutGroup).map((g) => g.id)).toEqual(['rates', 'reports', 'masters', 'admin'])
    expect(visibleNavGroups('manager').filter(isFlyoutGroup).map((g) => g.id)).toEqual(['masters'])
    expect(visibleNavGroups('operator').filter(isFlyoutGroup).map((g) => g.id)).toEqual(['masters'])
  })
})

// The real component, rendered on the server, with the sign-in hooks replaced.
const auth = vi.hoisted(() => ({ role: 'admin', name: 'Asha Rao (Admin)' }))
vi.mock('@hooks/useAuth', () => ({ useAuth: () => ({ user: { role: auth.role, full_name: auth.name } }) }))
vi.mock('@hooks/useLogout', () => ({ useLogout: () => () => undefined }))

let Sidebar: typeof import('../components/layout/Sidebar').Sidebar
beforeAll(async () => {
  Sidebar = (await import('../components/layout/Sidebar')).Sidebar // first load pulls in the motion library and icons
}, 60_000)

async function render(role: string, path: string, name = 'Asha Rao') {
  auth.role = role
  auth.name = name
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(Sidebar)))
}
const states = (html: string) =>
  Object.fromEntries([...html.matchAll(/aria-expanded="(true|false)"[^>]*>(?:<span[^>]*>)?(Operations|Rates|Reports|Masters|Admin)/g)].map((m) => [m[2], m[1]]))

describe('rendered sidebar', () => {
  it('Admin on the Dashboard: every folding group closed, Operations has no button and its items show', async () => {
    const html = await render('admin', '/dashboard')
    expect(states(html)).toEqual({ Rates: 'false', Reports: 'false', Masters: 'false', Admin: 'false' })
    for (const item of ['Inward', 'Dispatch', 'Bills']) expect(html).toContain(`>${item}<`)
  })
  it('the group holding the page is open on first paint', async () => {
    expect((states(await render('admin', '/master?tab=grades'))).Masters).toBe('true')
    expect((states(await render('admin', '/settings/users'))).Admin).toBe('true')
  })
  it('marks the current page and shows the role once, without it inside the name', async () => {
    const html = await render('admin', '/dashboard', 'Asha Rao (Admin)')
    expect(html).toContain('aria-current="page"')
    expect(html.match(/Admin<\/span>/g)?.length ?? 0).toBeGreaterThanOrEqual(1)
    expect(html).not.toContain('Asha Rao (Admin)')
    expect(html).toContain('Asha Rao')
  })
  for (const role of NON_ADMIN) {
    it(`${role}: the rendered markup has no rate wording and no Rate Contracts or Rate Variance`, async () => {
      const html = await render(role, '/dashboard')
      const text = html.replace(/<[^>]+>/g, ' ')
      const attrs = [...html.matchAll(/(?:aria-label|title)="([^"]*)"/g)].map((m) => m[1])
      expect([text, ...attrs].filter((t) => RATE_WORDS.test(t))).toEqual([])
    })
  }
})
