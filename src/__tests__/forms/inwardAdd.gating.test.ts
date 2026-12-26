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
import { fixtures, resetStub, rpcCalls, writes } from '../../test/supabaseStub'
import { expectNoNetwork } from '../../test/net'
import { fieldName, inputUnder, leaks, openRates, pageMarkup, pickOption } from '../../test/fill'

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
/** The Basic rate expander is the only one on the form. */
const expandAll = openRates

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
  'Date',
  'Supplier',
  'Lorry no.',
  'Grade',
  'Gross weight (MT)',
  'Tare weight (MT)',
  'Deduction (kg)',
  'Bill rate (₹/kg)',
  'Agreed rate (₹/kg)',
  'Hide rates',
  'Basic rate (₹/kg)',
  'Type of bill [NC]',
  'Type of bill [C]',
  'Bill to [Ship to]',
  'Bill to [Godown]',
  'Godown bay',
  'Transporter',
  'Challan No.',
  'Clear',
  'Save and print slip',
  'Save',
]

/** The visible order of the fields for each role, top to bottom. `open` = the Basic rate expander is open. */
const fieldsFor = (role: Role, open = false) => [
  'Date', 'Supplier', 'Lorry no.', 'Grade',
  'Gross weight (MT)', 'Tare weight (MT)', 'Deduction (kg)',
  ...(role === 'operator' ? [] : ['Bill rate (₹/kg)']),
  ...(role === 'admin' ? ['Agreed rate (₹/kg)'] : []),
  ...(role !== 'operator' && open ? ['Basic rate (₹/kg)'] : []),
  'Type of bill', 'Bill to', 'Godown bay', 'Transporter', 'Challan No.',
]
const FORM_ROLES: Role[] = ['admin', 'manager', 'operator']

describe('Inward add: sections', () => {
  const headings = (c: HTMLElement) => Array.from(c.querySelectorAll('form h2')).map((h) => h.textContent)

  it.each(['admin', 'manager', 'accountant', 'auditor'] as Role[])('%s: Consignment, Weights, Rates, Bill and delivery', async (role) => {
    const { container } = await open(role)
    expect(headings(container)).toEqual(['Consignment', 'Weights', 'Rates', 'Bill and delivery'])
  })
  it.each(['operator', 'viewer'] as Role[])('%s: no Rates section, because the role has no rate field', async (role) => {
    const { container } = await open(role)
    expect(headings(container)).toEqual(['Consignment', 'Weights', 'Bill and delivery'])
  })
  it('Transporter and Challan no. show without opening anything; Basic rate stays behind its expander', async () => {
    const { container } = await open('admin')
    expect(container.querySelector('#inward-transporter')).toBeTruthy()
    expect(container.querySelector('#inward-challan-no')).toBeTruthy()
    expect(screen.queryByText(/transporter or challan|transporter & challan/)).toBeNull()
    expect(screen.queryByText('Basic rate (₹/kg)')).toBeNull()
    expect(screen.getByText('Add rates (optional)')).toBeTruthy()
  })
})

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

  const steps = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[data-seq]'))

  it.each(FORM_ROLES)('%s: data-seq rises 1, 2, 3 ... in DOM order, so Enter and Tab agree (Date included)', async (role) => {
    const { user, container } = await open(role)
    for (const expanded of [false, true]) {
      if (expanded) await expandAll(user)
      expect(steps(container).map(fieldName)).toEqual(fieldsFor(role, expanded))
      expect(steps(container).map((e) => Number(e.dataset.seq))).toEqual(steps(container).map((_, i) => i + 1))
    }
  })

  /** Presses Enter from the first field to the last. A required list is passed by choosing its first option; Transporter by Enter alone. */
  async function walkWithEnter(user: ReturnType<typeof userEvent.setup>, container: HTMLElement) {
    const seen: string[] = []
    ;(steps(container)[0] as HTMLInputElement).focus()
    for (let i = 0; i < 20; i++) {
      const at = document.activeElement as HTMLElement
      seen.push(fieldName(at))
      if (seen[seen.length - 1] === 'Challan No.') break
      if (at.getAttribute('aria-haspopup') === 'listbox' && at.id !== 'inward-transporter') {
        await user.keyboard('{Enter}')
        await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT')) // the search box takes focus after 50 ms
      }
      await user.keyboard('{Enter}')
    }
    return seen
  }

  it.each(FORM_ROLES)('%s: Enter visits every field in the visible order, Transporter and Challan no. included', async (role) => {
    const { user, container } = await open(role)
    expect(await walkWithEnter(user, container)).toEqual(fieldsFor(role))
    expect(container.querySelector('#inward-transporter')?.textContent).toBe('Search transporter') // passed, not picked
  })

  it('admin with the Basic rate open: Enter visits it after Agreed rate', async () => {
    const { user, container } = await open('admin')
    await expandAll(user)
    expect(await walkWithEnter(user, container)).toEqual(fieldsFor('admin', true))
  })

  it.each(FORM_ROLES)('%s: Tab visits the fields in the same order', async (role) => {
    const { user, container } = await open(role)
    const order = fieldsFor(role)
    const seen: string[] = []
    ;(steps(container)[0] as HTMLInputElement).focus()
    for (let i = 0; i < 30 && seen[seen.length - 1] !== 'Challan No.'; i++) {
      const name = fieldName(document.activeElement as HTMLElement)
      if (order.includes(name) && seen[seen.length - 1] !== name) seen.push(name)
      await user.tab()
    }
    expect(seen).toEqual(order)
  })

  it('the form opens on its first field, and Clear returns there', async () => {
    const { user, container } = await open('manager')
    expect(fieldName(document.activeElement as HTMLElement)).toBe('Date')
    await user.click(inputUnder(container, 'Challan No.'))
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(fieldName(document.activeElement as HTMLElement)).toBe('Date')
  })

  it('Enter on Challan no., the last field, tries to save and stops at the first field with a problem', async () => {
    const { user, container } = await open('operator')
    await user.type(inputUnder(container, 'Challan No.'), 'C1{Enter}')
    expect(screen.getByText('Enter the lorry number.')).toBeTruthy()
    expect(fieldName(document.activeElement as HTMLElement)).toBe('Supplier')
    expect(writes).toEqual([])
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
      if (step === 'date') fireEvent.change(inputUnder(container, 'Date'), { target: { value: '2026-12-20' } })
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
