// @vitest-environment jsdom
/**
 * Phase 1 characterization of the Inward add form: what each role can SEE, the keyboard order,
 * and the auto-fill / contract lookup. Records today's behaviour. No network (see src/test/setup.ts).
 */
import { createElement } from 'react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { ALL_ROLES, IDS, renderApp, seedMasterData, type Role } from '../../test/harness'
import { fixtures, resetStub, rpcCalls } from '../../test/supabaseStub'
import { expectNoNetwork } from '../../test/net'
import { leaks, openRates, pageMarkup, pickOption } from '../../test/fill'

vi.mock('@/services/supabaseClient', async () => (await import('../../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => { resetStub(); seedMasterData() })
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

async function open(role: Role) {
  const user = userEvent.setup()
  const out = renderApp(createElement((await import('../../pages/inventory/AddTransaction')).AddTransaction), role)
  await waitFor(() => expect(screen.getByText('Lorry no.')).toBeTruthy())
  return { user, ...out }
}
const expandAll = async (user: ReturnType<typeof userEvent.setup>) => {
  await openRates(user)
  const t = screen.queryByText(/Add transporter or challan/)
  if (t) await user.click(t)
}

describe('Inward add: DOM gating by role (gated fields are absent, not hidden)', () => {
  const NON_ADMIN: Role[] = ['manager', 'accountant', 'auditor', 'operator', 'viewer']

  it.each(NON_ADMIN)('%s: nothing about Actual/Agreed rate, Pay, Recover or Billed above/below anywhere in the markup', async (role) => {
    const { user, container } = await open(role)
    await expandAll(user)
    expect(leaks(pageMarkup(container))).toEqual([])
    expect(screen.queryByLabelText(/agreed|actual/i)).toBeNull()
    expect(screen.queryByText(/agreed|actual rate/i)).toBeNull()
  })

  it.each(['operator', 'viewer'] as Role[])('%s: no Invoice/Bill rate, no Basic rate, and no rates expander at all', async (role) => {
    const { user, container } = await open(role)
    await expandAll(user)
    const html = pageMarkup(container)
    expect(html).not.toMatch(/invoice rate/i)
    expect(html).not.toMatch(/bill rate/i)
    expect(html).not.toMatch(/basic rate/i)
    expect(screen.queryByText('Add rates (optional)')).toBeNull()
    expect(screen.queryByLabelText(/rate/i)).toBeNull()
  })

  it('admin sees Bill rate (current wording), Basic rate and Agreed rate', async () => {
    const { user } = await open('admin')
    await openRates(user)
    expect(screen.getByLabelText(/^Bill rate/)).toBeTruthy()
    expect(screen.getByText('Basic rate (₹/kg)')).toBeTruthy()
    expect(screen.getByText('Agreed rate (₹/kg)')).toBeTruthy()
  })

  it.each(['manager', 'accountant'] as Role[])('%s: Bill rate field present, Agreed rate absent', async (role) => {
    const { user } = await open(role)
    await openRates(user)
    expect(screen.getByLabelText(/^Bill rate/)).toBeTruthy()
    expect(screen.queryByText('Agreed rate (₹/kg)')).toBeNull()
  })

  it('auditor: no Bill rate field', async () => {
    await open('auditor')
    expect(screen.queryByLabelText(/^Bill rate/)).toBeNull()
  })

  it('Basic rate, as it is today (OTHER - owner decision pending): visible to every money role, never to operator or viewer', async () => {
    const seen: Record<string, boolean> = {}
    for (const role of ALL_ROLES) {
      const { user, unmount } = await open(role)
      await openRates(user)
      seen[role] = !!screen.queryByText('Basic rate (₹/kg)')
      unmount()
    }
    expect(seen).toEqual({ admin: true, manager: true, accountant: true, auditor: true, operator: false, viewer: false })
  })
})

const EXPECTED_ADMIN_ORDER: string[] = [
  'All inward entries',
  'Lorry no.',
  'Supplier',
  'Grade',
  'Date',
  'Gross weight (MT)',
  'Tare weight (MT)',
  'Deduction (kg)',
  'Type of bill [NC]',
  'Type of bill [C]',
  'Bill to [Ship to]',
  'Bill to [Godown]',
  'Godown bay',
  'Bill rate (₹/kg)',
  'Hide transporter & challan details',
  'Transporter',
  'Challan No.',
  'Hide rates',
  'Basic rate (₹/kg)',
  'Agreed rate (₹/kg)',
  'Clear',
  'Save and print slip',
  'Save',
]
// Note: Transporter and Challan No. carry no data-seq, so Enter skips them (Bill rate 11 -> Basic rate 12).

describe('Inward add: keyboard order', () => {
  const focusables = (c: HTMLElement) =>
    Array.from(c.querySelectorAll<HTMLElement>('input, select, textarea, button, a[href], [tabindex]')).filter(
      (e) => !(e as HTMLInputElement).disabled && e.getAttribute('type') !== 'hidden' && e.getAttribute('tabindex') !== '-1',
    )
  const describeEl = (e: HTMLElement) => {
    const field = e.closest('.space-y-1\\.5')
    const name = field?.querySelector('label, span[id]')?.textContent?.trim()
    return name ? `${name}${e.getAttribute('type') === 'radio' ? ` [${(e as HTMLInputElement).value}]` : ''}` : (e.textContent || '').trim().slice(0, 40) || e.tagName
  }

  it.each(['admin', 'manager', 'operator'] as Role[])('%s: no positive tabindex anywhere', async (role) => {
    const { user, container } = await open(role)
    await expandAll(user)
    const positive = Array.from(container.querySelectorAll('[tabindex]')).filter((e) => Number(e.getAttribute('tabindex')) > 0)
    expect(positive).toEqual([])
  })

  const seqOf = async (role: Role) => {
    const { user, container } = await open(role)
    await expandAll(user)
    return Array.from(container.querySelectorAll<HTMLElement>('[data-seq]')).map((e) => Number(e.dataset.seq))
  }

  it.each(['admin', 'manager', 'operator'] as Role[])('%s: CURRENT data-seq order in the DOM (Date is seq 7 but third in the DOM)', async (role) => {
    const seqs = await seqOf(role)
    const expected = { admin: [1, 2, 3, 7, 4, 5, 6, 8, 9, 10, 11, 12, 13], manager: [1, 2, 3, 7, 4, 5, 6, 8, 9, 10, 11, 12], operator: [1, 2, 3, 7, 4, 5, 6, 8, 9, 10] }[role as 'admin']
    expect(seqs).toEqual(expected)
    expect(new Set(seqs).size).toBe(seqs.length)
  })

  // Spec: Tab order equals Enter order. Today Tab visits Date (DOM third) before Gross, while Enter goes Grade -> Gross and reaches Date last.
  it.fails('SPEC GAP: data-seq rises in DOM order, so Enter and Tab agree', async () => {
    const seqs = await seqOf('admin')
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b))
  })

  it('admin: DOM order of focusable controls (jsdom has no layout, so visual order is checked in Phase 5)', async () => {
    const { user, container } = await open('admin')
    await expandAll(user)
    expect(focusables(container).map(describeEl)).toEqual(EXPECTED_ADMIN_ORDER)
  })
})

describe('Inward add: auto-fill and contract lookup, any fill order', () => {
  const CONTRACT = '00000000-0000-4000-8000-0000000000d1'
  const lastInward = {
    id: '00000000-0000-4000-8000-0000000000e1', transaction_date: '2026-12-01', transaction_type: 'INWARD', status: 'Completed',
    party_id: IDS.party, quality_grade_id: IDS.grade, lorry_number: 'ZZSEED-OLD', weight_mt: 3, bill_type: 'NC', bill_to: 'Godown',
    bill_to_target: 'Main Yard', transporter_id: IDS.transporter, invoice_no: 'ZZSEED-SLIP', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
  }
  const orders: Array<Array<'supplier' | 'grade' | 'date'>> = [
    ['supplier', 'grade', 'date'], ['supplier', 'date', 'grade'], ['grade', 'supplier', 'date'],
    ['grade', 'date', 'supplier'], ['date', 'supplier', 'grade'], ['date', 'grade', 'supplier'],
  ]

  async function fillInOrder(role: Role, order: typeof orders[number]) {
    fixtures['rpc:get_party_rate'] = [{ contract_id: CONTRACT, actual_rate: 44, over_billing_rate: 46 }]
    fixtures['inventory_transactions'] = [lastInward]
    const { user, container } = await open(role)
    for (const step of order) {
      if (step === 'supplier') await pickOption(user, 'Search supplier', /ZZSEED Metals/)
      if (step === 'grade') await pickOption(user, 'Search grade', /ZZSEED-HMS1/)
      if (step === 'date') fireEvent.change(container.querySelector('[data-seq="7"]') as HTMLInputElement, { target: { value: '2026-12-20' } })
    }
    return { user, container }
  }
  const lookups = () => rpcCalls.filter((c) => c.name === 'get_party_rate')

  it('admin: every fill order ends with the same contract lookup and the same suggestion', async () => {
    const finals: string[] = []
    for (const order of orders) {
      resetStub(); seedMasterData()
      const { user, container } = await fillInOrder('admin', order)
      await waitFor(() => expect(lookups().length).toBeGreaterThan(0), { timeout: 4000 })
      await openRates(user)
      await waitFor(() => expect((screen.getByText('Agreed rate (₹/kg)').closest('.space-y-1\\.5') as HTMLElement).querySelector('input')!.value).toBe('44'), { timeout: 4000 })
      // The party's last-entry suggestion arrives after a 300 ms debounce: wait for it in every order.
      await waitFor(() => expect((container.querySelector('input[name=billType][value=NC]') as HTMLInputElement).checked).toBe(true), { timeout: 4000 })
      const last = lookups()[lookups().length - 1].args
      const billType = Array.from(container.querySelectorAll<HTMLInputElement>('input[name=billType]')).map((i) => `${i.value}:${i.checked}`).join(',')
      finals.push(JSON.stringify({ last, billType }))
      cleanup()
    }
    expect(new Set(finals).size).toBe(1)
    expect(JSON.parse(finals[0]).last).toEqual({ p_party_id: IDS.party, p_txn_date: '2026-12-20', p_grade_id: IDS.grade })
  })

  it('manager: the same fills never call the contract lookup and show nothing about it', async () => {
    for (const order of orders) {
      resetStub(); seedMasterData()
      const { user, container } = await fillInOrder('manager', order)
      await openRates(user)
      await new Promise((r) => setTimeout(r, 450)) // past the 300 ms auto-fill debounce
      expect(lookups()).toHaveLength(0)
      expect(leaks(pageMarkup(container))).toEqual([])
      expect(pageMarkup(container)).not.toMatch(/contract|rate contract/i)
      cleanup()
    }
  }, 60_000)
})
