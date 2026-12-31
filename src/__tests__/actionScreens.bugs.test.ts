// @vitest-environment jsdom
/** Audit bugs in actions: B1 sign in, B16 search, B17 Transports CSV, B22 role change, B30 a clear name for the difference. */
import { createElement, Fragment } from 'react'
import { useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { IDS, renderApp, seedMasterData, type Role } from '../test/harness'
import { fixtures, resetStub, stub, writesTo } from '../test/supabaseStub'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.mock('sonner', () => ({ toast: { error: () => {}, success: () => {}, info: () => {}, warning: () => {} } }))
vi.mock('@components/transition/TransitionContext', () => ({ usePageTransition: () => ({ runTransition: () => {} }) }))

import { Login } from '../pages/auth/Login'
import { GlobalSearch } from '../components/layout/GlobalSearch'
import { MasterHub } from '../pages/master/MasterHub'
import { Transports } from '../pages/master/Transports'
import { UserManagement } from '../pages/settings/UserManagement'
import { ViewDispatches } from '../pages/dispatch/ViewDispatches'
import { ViewTransactions } from '../pages/inventory/ViewTransactions'
import * as reportConfigs from '../lib/reportConfigs'

vi.setConfig({ testTimeout: 30_000 })

const page = () => document.body.textContent ?? ''
let at = ''
const Where = () => { const l = useLocation(); at = l.pathname + l.search; return null }
const open = (ui: Parameters<typeof renderApp>[0], role: Role = 'admin', url = '/') => renderApp(createElement(Fragment, null, ui, createElement(Where)), role, url)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const IN = { id: 'zz-in', transaction_date: '2026-12-20', invoice_no: 'WB-20261220-1001', party_id: IDS.party, quality_grade_id: IDS.grade, lorry_number: 'ZZ01AA0001', weight_mt: 12, weight_kg: 12000, transaction_type: 'INWARD', status: 'Completed', bill_to: 'Godown', bill_to_target: 'Bay 2', created_at: '2026-12-20T05:00:00Z', updated_at: null, parties: { id: IDS.party, name: 'ZZSEED Metals Pvt Ltd', code: 'ZZS1' }, quality_grades: { id: IDS.grade, name: 'ZZSEED-HMS1', hsn_code: '7204' } }
const OUT = { id: 'zz-out', dispatch_date: '2026-12-21', quality_grade_id: IDS.grade, party_id: IDS.party, lorry_no: 'ZZ02BB0002', bill_wt_mt: 4, purchase_bill_no: '', outward_bill_no: 'ZZSEED-DB-1', transporter_id: null, status: 'dispatched', created_at: '2026-12-21T05:00:00Z', updated_at: null, parties: IN.parties, quality_grades: IN.quality_grades }

beforeEach(() => {
  resetStub(); seedMasterData(); at = ''
  fixtures['inventory_transactions'] = [IN]
  fixtures['dispatch_records'] = [OUT]
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('B1: sign in', () => {
  const auth = stub.auth as unknown as Record<string, unknown>
  afterEach(() => { delete auth.signInWithPassword })
  const attempt = async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
    open(createElement(Login), 'admin', '/login')
    fireEvent.change(screen.getByLabelText(/Email address/), { target: { value: 'zz@example.test' } })
    fireEvent.change(screen.getByLabelText('Password', { selector: 'input' }), { target: { value: 'wrong-one' } })
    fireEvent.submit(document.querySelector('form') as HTMLFormElement)
  }
  it('the message stays until the next try', async () => {
    auth.signInWithPassword = async () => ({ data: { user: null }, error: { status: 400, name: 'AuthApiError', message: 'Invalid login credentials' } })
    await attempt()
    expect((await screen.findByRole('alert')).textContent).toMatch(/Wrong email or password/)
    await wait(1200)
    expect(screen.queryByRole('alert')?.textContent).toMatch(/Wrong email or password/)
  })
  it('no connection is not called a wrong password', async () => {
    auth.signInWithPassword = async () => ({ data: { user: null }, error: { status: 0, name: 'AuthRetryableFetchError', message: 'Failed to fetch' } })
    await attempt()
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not reach/i)
  })
})

describe('B16: search', () => {
  const find = async (q: string, role: Role = 'viewer') => {
    open(createElement(GlobalSearch, { open: true, onClose: () => {} }), role)
    fireEvent.change(screen.getByPlaceholderText(/Search/), { target: { value: q } })
  }
  it('an inward entry is found by its lorry, shows it, and opens itself', async () => {
    await find('zz01aa')
    const hit = await screen.findByRole('button', { name: /WB-20261220-1001/ })
    expect(hit.textContent).toContain('ZZ01AA0001')
    expect(page()).not.toMatch(/N\/A/)
    fireEvent.click(hit)
    expect(at).toBe('/inventory/list?open=zz-in')
  })
  it('a dispatch is found by lorry or bill no. and opens itself', async () => {
    await find('zz02bb')
    fireEvent.click(await screen.findByRole('button', { name: /ZZSEED-DB-1/ }))
    expect(at).toBe('/dispatch/list?open=zz-out')
  })
  it('a party opens the parties list on that party, with no made-up place', async () => {
    fixtures['parties'] = [{ id: IDS.party, code: 'ZZS1', name: 'ZZSEED Metals Pvt Ltd', types: ['SELLER'], is_active: true, city: null, state: null }]
    await find('zzs1')
    const hit = await screen.findByRole('button', { name: /^ZZS1/ })
    expect(hit.textContent).not.toMatch(/HQ|India/)
    fireEvent.click(hit)
    expect(at).toBe('/master?tab=parties&search=ZZSEED+Metals+Pvt+Ltd')
  })
  it('the lists open the entry in the address, and closing it clears the address', async () => {
    open(createElement(ViewTransactions), 'viewer', '/inventory/list?open=zz-in')
    expect(await screen.findByText('Weighbridge Transaction')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close drawer' }))
    await waitFor(() => expect(at).toBe('/inventory/list'))
    expect(screen.queryByText('Weighbridge Transaction')).toBeNull()
    cleanup()
    open(createElement(ViewDispatches), 'viewer', '/dispatch/list?open=zz-out')
    expect(await screen.findByText('Billed Outward Weight')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }))
    await waitFor(() => expect(at).toBe('/dispatch/list'))
  })
  it('master data opens with the search filled in', async () => {
    open(createElement(MasterHub), 'viewer', '/master?tab=parties&search=ZZSEED+Metals')
    await waitFor(() => expect((screen.getByPlaceholderText(/Search name, code/) as HTMLInputElement).value).toBe('ZZSEED Metals'))
  })
})

describe('B17: Transports CSV', () => {
  it('keeps every line and every # sign', async () => {
    fixtures['transports'] = [1, 2, 3].map((n) => ({ id: `t${n}`, vehicle_number: `ZZ01AA000${n}`, is_active: true, default_route: `Gate #${n}, "North"` }))
    let text = ''
    const parts: BlobPart[][] = []
    vi.stubGlobal('Blob', class { constructor(p: BlobPart[]) { parts.push(p) } })
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:zz', revokeObjectURL: () => {} }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      text = this.href.startsWith('data:') ? decodeURIComponent(this.href.split('#')[0]) : parts.flat().join('')
    })
    open(createElement(Transports), 'admin')
    await waitFor(() => expect(page()).toContain('ZZ01AA0003'))
    fireEvent.click(screen.getByRole('button', { name: /Export/ }))
    click.mockRestore()
    expect(text.trim().split(/\r?\n/)).toHaveLength(4)
    for (const n of [1, 2, 3]) expect(text).toContain(`"Gate #${n}, ""North"""`)
  })
})

describe('B22: changing a role', () => {
  const people = [['u1', 'ZZSEED Ravi', 'operator'], ['u2', 'ZZSEED Asha', 'admin']].map(([id, full_name, role]) => ({ id, full_name, role, email: `${id}@example.test`, phone: null, is_active: true, created_at: '2026-01-01T00:00:00Z' }))
  const change = async () => {
    fixtures['user_profiles'] = people
    open(createElement(UserManagement), 'admin')
    fireEvent.change(await screen.findByLabelText('Role for ZZSEED Ravi'), { target: { value: 'MANAGER' } })
    return screen.findByRole('dialog')
  }
  it('asks first, naming the person and both roles; Cancel changes nothing', async () => {
    const box = await change()
    expect(writesTo('user_profiles')).toEqual([])
    expect(box.textContent).toMatch(/ZZSEED Ravi/)
    expect(box.textContent).toMatch(/OPERATOR.*MANAGER/)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(writesTo('user_profiles')).toEqual([])
    expect((screen.getByLabelText('Role for ZZSEED Ravi') as HTMLSelectElement).value).toBe('OPERATOR')
  })
  it('saves once after a yes', async () => {
    await change()
    fireEvent.click(screen.getByRole('button', { name: 'Change role' }))
    await waitFor(() => expect(writesTo('user_profiles', 'update')).toHaveLength(1))
    expect(writesTo('user_profiles', 'update')[0].payload).toMatchObject({ role: 'manager' })
  })
})

describe('B30: the difference is called what it is', () => {
  it('no file or print calls the rate difference BILL AMT', () => {
    const labels: string[] = []
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (k === 'label' || k === 'header') && typeof x === 'string' ? labels.push(x) : walk(x)
    }
    const bill = { id: 'b', bill_date: '2026-12-20', bill_number: 'B1', party_code: 'ZZS1', lorry_number: 'ZZ01AA0001', quantity_mt: 4, quantity_kg: 4000, bill_rate: 42, actual_rate: 40, rate_difference: -2, rtgs_amount: -8000, billing_type: 'over', payment_status: 'pending', parties: { party_name: 'ZZSEED' }, qualities: { quality_name: 'HMS' } }
    const names = Object.entries(reportConfigs).filter(([n, f]) => typeof f === 'function' && /Bill|RTGS/i.test(n) && /^get/.test(n))
    expect(names.length).toBeGreaterThanOrEqual(5)
    for (const [, f] of names) walk((f as (...a: unknown[]) => unknown)([bill], { total: 1, totalQuantity: 4, totalRtgs: 0, totalRTGS: 0 }, {}, true))
    expect(labels.filter((l) => /BILL AMT/i.test(l))).toEqual([])
    expect(labels.filter((l) => l === 'Difference (₹/kg)')).toHaveLength(names.length)
  })
})
