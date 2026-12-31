// @vitest-environment jsdom
/**
 * Opens the real app at every report address, as every role. rateIsolation.test.ts checks a written-down copy of the
 * route list, so it cannot notice a guard that goes missing from App.tsx. This can.
 */
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { ALL_ROLES, seedMasterData, signInAs, type Role } from '../test/harness'
import { useAuthStore } from '@store/authStore'
import { fixtures, resetStub, rpcCalls, writes } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)

import App from '../App'

vi.setConfig({ testTimeout: 60_000 })
// The test browser has no layout, so it lacks this.
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

const ADMIN: Role[] = ['admin']
/** Every page under /reports, and who may open it. A new report must be added here on purpose. */
const REPORTS: Record<string, Role[]> = {
  '/reports/sauda': ADMIN,
  '/reports/item-wise-sauda': ADMIN,
  '/reports/rate-diff-qty': ADMIN,
  '/reports/rate-difference': ADMIN,
  '/reports/supplier-ledger': ADMIN,
  '/reports/transport-payments': ADMIN,
  '/reports/stock-reconciliation': ['admin', 'manager', 'auditor'],
}
const PAGES: Record<string, Role[]> = { ...REPORTS, '/master/party-rates': ADMIN }
/** Functions whose answer has an agreed rate, an amount from one, freight or a contract. */
const MONEY = /director|supplier|transport|variance|sauda|party_rate|rate_difference|settlements_admin|payees|reconciliation/

function openApp(role: Role, path: string) {
  window.history.pushState({}, '', path)
  signInAs(role)
  useAuthStore.setState((s) => ({ user: s.user && { ...s.user, is_active: true } }))
  render(createElement(App))
}

beforeEach(() => {
  resetStub()
  seedMasterData()
  // The real function answers with one object, not a list. The app keeps it, so the next test opens the page with it.
  fixtures['rpc:get_stock_reconciliation'] = { as_at: '2026-01-01', rows: [], totals: {} } as unknown as unknown[]
})
afterEach(() => { cleanup(); expect(writes).toEqual([]) })
afterAll(() => expectNoNetwork(expect))

describe('Money pages in the real app', () => {
  it('the list above is every report route in App.tsx', () => {
    const app = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8')
    expect([...app.matchAll(/path="(\/reports\/[^"]+)"/g)].map((m) => m[1]).sort()).toEqual(Object.keys(REPORTS).sort())
  })
  // All refusals come first: the app keeps one cache, and a page opened earlier could hide a request.
  for (const role of ALL_ROLES) {
    for (const path of Object.keys(PAGES).filter((p) => !PAGES[p].includes(role))) {
      it(`${role} is turned away from ${path}, and no money is asked for`, async () => {
        openApp(role, path)
        expect(await screen.findByText('You do not have access to this page', {}, { timeout: 10_000 })).toBeTruthy()
        expect(rpcCalls.map((c) => c.name).filter((n) => MONEY.test(n))).toEqual([])
      })
    }
  }
  for (const role of ALL_ROLES) {
    for (const path of Object.keys(PAGES).filter((p) => PAGES[p].includes(role))) {
      it(`${role} can open ${path}`, async () => {
        openApp(role, path)
        await waitFor(() => expect(document.querySelector('main h1')).toBeTruthy(), { timeout: 10_000 })
        expect(screen.queryByText('You do not have access to this page')).toBeNull()
      })
    }
  }
  // Typing /reports: the first report the role may open. A role with no report is still turned away.
  const LANDING: Record<Role, string | null> = {
    admin: '/reports/sauda', manager: '/reports/stock-reconciliation', auditor: '/reports/stock-reconciliation',
    accountant: null, operator: null, viewer: null,
  }
  for (const role of ALL_ROLES) {
    it(`${role} typing /reports ${LANDING[role] ? `lands on ${LANDING[role]}` : 'is turned away'}`, async () => {
      openApp(role, '/reports')
      if (LANDING[role]) {
        await waitFor(() => expect(document.querySelector('main h1')).toBeTruthy(), { timeout: 10_000 })
        expect(screen.queryByText('You do not have access to this page')).toBeNull()
        expect(window.location.pathname).toBe(LANDING[role])
      } else {
        expect(await screen.findByText('You do not have access to this page', {}, { timeout: 10_000 })).toBeTruthy()
        expect(rpcCalls.map((c) => c.name).filter((n) => MONEY.test(n))).toEqual([])
      }
    })
  }
})
