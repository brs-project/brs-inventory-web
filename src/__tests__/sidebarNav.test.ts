/**
 * Sidebar navigation: who sees what. BASELINE below is the table the sidebar had before the regrouping,
 * copied from the old Sidebar.tsx rules, plus the items added since. The sidebar must show every role exactly these items.
 */
import { describe, expect, it } from 'vitest'
import {
  NAV_GROUPS,
  activeGroupId,
  defaultOpenGroups,
  displayName,
  isNavItemActive,
  readOpenGroups,
  visibleNavGroups,
} from '@lib/navConfig'

const ROLES = ['admin', 'manager', 'accountant', 'auditor', 'operator', 'viewer'] as const
const ALL = [...ROLES]

const BASELINE: Record<string, readonly string[]> = {
  Dashboard: ALL,
  Inward: ALL,
  Dispatch: ALL,
  Billing: ['admin', 'manager', 'accountant', 'auditor'],
  'All bills': ['admin', 'manager', 'accountant', 'auditor'], // added 2026-12-29: the page had no link
  Parties: ALL,
  Transporters: ALL,
  'Quality Grades': ALL,
  'Party Rates': ['admin'],
  Reports: ['admin'],
  'Rate Variance': ['admin'],
  'Supplier Ledger': ['admin'], // Batch B
  'Transport Payments': ['admin'], // Batch B
  'Stock Reconciliation': ['admin', 'manager', 'auditor'], // Batch C: weights only, cost columns for Admin
  Users: ['admin'],
  Settings: ['admin', 'manager'],
}

const labelsFor = (role: string) => visibleNavGroups(role).flatMap((g) => g.items.map((i) => i.label))

describe('sidebar: visible items per role match the table from before the regrouping', () => {
  for (const role of ROLES) {
    it(`${role}`, () => {
      const expected = Object.entries(BASELINE)
        .filter(([, roles]) => roles.includes(role))
        .map(([label]) => label)
        .sort()
      expect(labelsFor(role).sort()).toEqual(expected)
    })
  }

  it('no item was added or dropped', () => {
    expect(NAV_GROUPS.flatMap((g) => g.items.map((i) => i.label)).sort()).toEqual(Object.keys(BASELINE).sort())
  })

  it('the printed table', () => {
    const rows = Object.keys(BASELINE).map((label) => `${label.padEnd(16)} ${ROLES.map((r) => (labelsFor(r).includes(label) ? 'Y' : '-').padEnd(11)).join('')}`)
    // eslint-disable-next-line no-console
    console.log(`${'Item'.padEnd(16)} ${ROLES.map((r) => r.padEnd(11)).join('')}\n${rows.join('\n')}`)
    expect(rows).toHaveLength(Object.keys(BASELINE).length)
  })
})

describe('sidebar: groups', () => {
  it('uses the requested order and titles', () => {
    expect(NAV_GROUPS.map((g) => g.title ?? 'Dashboard')).toEqual(['Dashboard', 'Operations', 'Reports', 'Masters', 'Admin'])
  })
  it('a group with no visible item is not rendered', () => {
    expect(visibleNavGroups('operator').map((g) => g.title ?? 'Dashboard')).toEqual(['Dashboard', 'Operations', 'Masters'])
    expect(visibleNavGroups('viewer').some((g) => g.id === 'reports' || g.id === 'admin')).toBe(false)
    expect(visibleNavGroups('accountant').some((g) => g.id === 'reports' || g.id === 'admin')).toBe(false)
    expect(visibleNavGroups('manager').map((g) => g.id)).toEqual(['main', 'operations', 'reports', 'masters', 'admin'])   // Batch C: Reports holds Stock Reconciliation
    expect(visibleNavGroups('auditor').find((g) => g.id === 'reports')!.items.map((i) => i.label)).toEqual(['Stock Reconciliation'])
  })
  it('Masters and Admin are closed by default; the rest are open', () => {
    expect(defaultOpenGroups()).toEqual({ main: true, operations: true, reports: true, masters: false, admin: false })
  })
  it('the group holding the current page is the one that opens', () => {
    const groups = visibleNavGroups('admin')
    expect(activeGroupId(groups, '/master', '?tab=grades')).toBe('masters')
    expect(activeGroupId(groups, '/master/party-rates', '')).toBe('masters')
    expect(activeGroupId(groups, '/settings/users', '')).toBe('admin')
    expect(activeGroupId(groups, '/reports/rate-diff-qty', '')).toBe('reports')
    expect(activeGroupId(groups, '/inventory', '?tab=bills')).toBe('operations')
    expect(activeGroupId(groups, '/nowhere', '')).toBeNull()
  })
})

describe('sidebar: reports', () => {
  it('each report marks only itself', () => {
    const items = NAV_GROUPS.find((g) => g.id === 'reports')!.items
    const active = (path: string) => items.filter((i) => isNavItemActive(i, path, '')).map((i) => i.label)
    expect(active('/reports/sauda')).toEqual(['Reports'])
    expect(active('/reports/rate-diff-qty')).toEqual(['Rate Variance'])
    expect(active('/reports/supplier-ledger')).toEqual(['Supplier Ledger'])
    expect(active('/reports/transport-payments')).toEqual(['Transport Payments'])
    expect(active('/reports/stock-reconciliation')).toEqual(['Stock Reconciliation'])
  })
})

describe('sidebar: All bills', () => {
  const operations = NAV_GROUPS.find((g) => g.id === 'operations')!.items
  const active = (path: string, search = '') => operations.filter((i) => isNavItemActive(i, path, search)).map((i) => i.label)
  it('opens the bills page and comes straight after Billing', () => {
    expect(operations.map((i) => [i.label, i.to]).slice(-2)).toEqual([['Billing', '/inventory?tab=bills'], ['All bills', '/billing/list']])
  })
  it('is marked only on its own page', () => {
    expect(active('/billing/list')).toEqual(['All bills'])
    expect(active('/inventory', '?tab=bills')).toEqual(['Billing'])
    expect(active('/billing/add')).toEqual([])
  })
})

describe('sidebar: wording', () => {
  const RATE_WORDS = /rate|variance|contract|actual|agreed|sauda|recover|payable/i
  const RESTRICTED = ['Party Rates', 'Rate Variance', 'Supplier Ledger', 'Transport Payments']

  for (const role of ['manager', 'accountant', 'auditor', 'operator', 'viewer']) {
    it(`${role}: no Party Rates or Rate Variance, and no rate wording in any label, group title or tooltip`, () => {
      const groups = visibleNavGroups(role)
      const text = groups.flatMap((g) => [g.title ?? '', ...g.items.map((i) => i.label)])
      for (const r of RESTRICTED) expect(text).not.toContain(r)
      expect(text.filter((t) => RATE_WORDS.test(t))).toEqual([])
    })
  }

  it('Admin does see both', () => {
    expect(labelsFor('admin')).toEqual(expect.arrayContaining(['Party Rates', 'Rate Variance']))
  })
})

describe('sidebar: footer name', () => {
  it('does not repeat the role inside the name', () => {
    expect(displayName('Asha Rao (Admin)', 'admin')).toBe('Asha Rao')
    expect(displayName('Asha Rao - manager', 'manager')).toBe('Asha Rao')
    expect(displayName('Asha Rao', 'admin')).toBe('Asha Rao')
    expect(displayName('', 'admin')).toBe('Account')
    expect(displayName('Admin', 'admin')).toBe('Admin')
  })
})

describe('sidebar: remembered state', () => {
  it('reads saved groups, ignores unknown or damaged values', () => {
    expect(readOpenGroups('{"masters":true,"admin":false,"junk":true,"reports":"yes"}')).toEqual({
      main: true, operations: true, reports: true, masters: true, admin: false,
    })
    expect(readOpenGroups('not json')).toEqual(defaultOpenGroups())
    expect(readOpenGroups(null)).toEqual(defaultOpenGroups())
  })
})
