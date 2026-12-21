/**
 * Sidebar polish: default open/closed state, active-group auto-open, saved-state migration,
 * and rate wording in every string the sidebar can show. The role table itself stays in sidebarNav.test.ts.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  GROUPS_KEY_V2,
  LEGACY_GROUPS_KEY,
  NAV_GROUPS,
  activeGroupId,
  defaultOpenGroups,
  flyoutLabel,
  groupToggleLabel,
  isFlyoutGroup,
  navTexts,
  readChoices,
  resolveOpenGroups,
  serializeChoices,
  visibleNavGroups,
  withActiveOpen,
} from '@lib/navConfig'

const ROLES = ['admin', 'manager', 'accountant', 'auditor', 'operator', 'viewer'] as const
const NON_ADMIN = ROLES.filter((r) => r !== 'admin')
const RATE_WORDS = /rate|variance|contract|actual|agreed|sauda|recover|payable|margin|pay\b/i

describe('defaults', () => {
  it('Operations and Reports start open; Masters and Admin start closed', () => {
    expect(resolveOpenGroups({})).toEqual({ main: true, operations: true, reports: true, masters: false, admin: false })
  })
  it('a hand-made choice wins over the default', () => {
    expect(resolveOpenGroups({ operations: false, masters: true })).toMatchObject({ operations: false, masters: true, reports: true, admin: false })
  })
})

describe('active group opens', () => {
  const admin = visibleNavGroups('admin')
  it('opens a closed group that holds the current page', () => {
    const id = activeGroupId(admin, '/master', '?tab=grades')
    expect(id).toBe('masters')
    expect(withActiveOpen(resolveOpenGroups({}), id).masters).toBe(true)
  })
  it('opens it even when the person had closed it before', () => {
    const id = activeGroupId(admin, '/inventory', '?tab=dispatch')
    expect(withActiveOpen(resolveOpenGroups({ operations: false }), id).operations).toBe(true)
  })
  it('does not change anything when no group holds the page, or the group is already open', () => {
    const open = resolveOpenGroups({})
    expect(withActiveOpen(open, null)).toBe(open)
    expect(withActiveOpen(open, 'operations')).toBe(open)
  })
  it('an automatic open is not a saved choice', () => {
    const choices = readChoices(null)
    withActiveOpen(resolveOpenGroups(choices), 'masters')
    expect(choices).toEqual({})
  })
})

describe('saved state migration', () => {
  it('ignores the version 1 value, which could not tell choices from defaults', () => {
    const v1 = JSON.stringify({ main: true, operations: false, reports: true, masters: true, admin: false })
    expect(LEGACY_GROUPS_KEY).not.toBe(GROUPS_KEY_V2)
    expect(readChoices(v1)).toEqual({})
    expect(resolveOpenGroups(readChoices(v1))).toEqual(defaultOpenGroups())
  })
  it('round-trips version 2 and drops unknown or non-boolean entries', () => {
    expect(readChoices(serializeChoices({ operations: false, masters: true }))).toEqual({ operations: false, masters: true })
    expect(readChoices(JSON.stringify({ v: 2, groups: { masters: true, nope: true, admin: 'yes' } }))).toEqual({ masters: true })
  })
  it('damaged or empty values give no choices', () => {
    for (const raw of [null, '', 'not json', '[]', '{"v":3,"groups":{"masters":true}}', '{"v":2}']) expect(readChoices(raw)).toEqual({})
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
  it('the rail uses a flyout only for titled groups with several items', () => {
    expect(NAV_GROUPS.filter(isFlyoutGroup).map((g) => g.id)).toEqual(['operations', 'reports', 'masters', 'admin'])
    expect(visibleNavGroups('manager').filter(isFlyoutGroup).map((g) => g.id)).toEqual(['operations', 'masters'])
    expect(visibleNavGroups('operator').filter(isFlyoutGroup).map((g) => g.id)).toEqual(['operations', 'masters'])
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
  Object.fromEntries([...html.matchAll(/aria-expanded="(true|false)"[^>]*>(?:<span[^>]*>)?(Operations|Reports|Masters|Admin)/g)].map((m) => [m[2], m[1]]))

describe('rendered sidebar', () => {
  it('Admin on the Dashboard: Operations and Reports open, Masters and Admin closed', async () => {
    expect(states(await render('admin', '/dashboard'))).toEqual({ Operations: 'true', Reports: 'true', Masters: 'false', Admin: 'false' })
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
    it(`${role}: the rendered markup has no rate wording and no Party Rates or Rate Variance`, async () => {
      const html = await render(role, '/dashboard')
      const text = html.replace(/<[^>]+>/g, ' ')
      const attrs = [...html.matchAll(/(?:aria-label|title)="([^"]*)"/g)].map((m) => m[1])
      expect([text, ...attrs].filter((t) => RATE_WORDS.test(t))).toEqual([])
    })
  }
})
