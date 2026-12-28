// @vitest-environment jsdom
/**
 * Phase 1 characterization of the Inward add form: what each role can SEE, the keyboard order,
 * and the auto-fill. Agreed rate and Challan no. are not on this form for any role. No network (see src/test/setup.ts).
 */
import { createElement } from 'react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { ALL_ROLES, IDS, renderApp, seedMasterData, type Role } from '../../test/harness'
import { fixtures, resetStub, rpcCalls, writes } from '../../test/supabaseStub'
import { expectNoNetwork } from '../../test/net'
import { fieldName, inputUnder, leaks, pageMarkup, pickOption } from '../../test/fill'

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

describe('Inward add: DOM gating by role (gated fields are absent, not hidden)', () => {
  it.each(ALL_ROLES)('%s: nothing about Actual/Agreed rate, Pay, Recover or Billed above/below anywhere in the markup', async (role) => {
    const { container } = await open(role)
    expect(leaks(pageMarkup(container))).toEqual([])
    expect(screen.queryByLabelText(/agreed|actual/i)).toBeNull()
    expect(screen.queryByText(/agreed|actual rate/i)).toBeNull()
  })

  it.each(ALL_ROLES)('%s: no Challan no. field', async (role) => {
    const { container } = await open(role)
    expect(pageMarkup(container)).not.toMatch(/challan/i)
  })

  it.each(['operator', 'viewer'] as Role[])('%s: no rate of any kind', async (role) => {
    const { container } = await open(role)
    const html = pageMarkup(container)
    expect(html).not.toMatch(/invoice rate/i)
    expect(html).not.toMatch(/bill rate/i)
    expect(screen.queryByLabelText(/rate/i)).toBeNull()
  })

  it.each(['admin', 'manager', 'accountant'] as Role[])('%s: Bill rate field present', async (role) => {
    await open(role)
    expect(screen.getByLabelText(/^Bill rate/)).toBeTruthy()
  })

  it('auditor: no Bill rate field', async () => {
    await open('auditor')
    expect(screen.queryByLabelText(/^Bill rate/)).toBeNull()
  })

  it.each(ALL_ROLES)('%s: no Basic rate and no rates expander', async (role) => {
    const { container } = await open(role)
    expect(pageMarkup(container)).not.toMatch(/basic rate|add rates|hide rates/i)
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
  'Type of bill [NC]',
  'Type of bill [C]',
  'Bill to [Ship to]',
  'Bill to [Godown]',
  'Godown bay',
  'Transporter',
  'Clear',
  'Save and print slip',
  'Save',
]

/** The visible order of the fields for each role, top to bottom. */
const fieldsFor = (role: Role) => [
  'Date', 'Supplier', 'Lorry no.', 'Grade',
  'Gross weight (MT)', 'Tare weight (MT)', 'Deduction (kg)',
  ...(role === 'operator' ? [] : ['Bill rate (₹/kg)']),
  'Type of bill', 'Bill to', 'Godown bay', 'Transporter',
]
const FORM_ROLES: Role[] = ['admin', 'manager', 'operator']

describe('Inward add: sections', () => {
  const headings = (c: HTMLElement) => Array.from(c.querySelectorAll('form h2')).map((h) => h.textContent)

  it.each(['admin', 'manager', 'accountant'] as Role[])('%s: Consignment, Weights, Rates, Bill and delivery', async (role) => {
    const { container } = await open(role)
    expect(headings(container)).toEqual(['Consignment', 'Weights', 'Rates', 'Bill and delivery'])
  })
  it.each(['auditor', 'operator', 'viewer'] as Role[])('%s: no Rates section, because the role has no rate field', async (role) => {
    const { container } = await open(role)
    expect(headings(container)).toEqual(['Consignment', 'Weights', 'Bill and delivery'])
  })
  it('Transporter shows without opening anything', async () => {
    const { container } = await open('admin')
    expect(container.querySelector('#inward-transporter')).toBeTruthy()
    expect(screen.queryByText(/transporter or challan|transporter & challan/)).toBeNull()
  })
  it.each(['admin', 'manager', 'accountant'] as Role[])('%s: the Rates section holds Bill rate and nothing else', async (role) => {
    const { container } = await open(role)
    const rates = Array.from(container.querySelectorAll('form h2')).find((h) => h.textContent === 'Rates')!.closest('section, fieldset')!
    expect(Array.from(rates.querySelectorAll('input, select, button')).map(fieldName)).toEqual(['Bill rate (₹/kg)'])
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
    const { container } = await open(role)
    const positive = Array.from(container.querySelectorAll('[tabindex]')).filter((e) => Number(e.getAttribute('tabindex')) > 0)
    expect(positive).toEqual([])
  })

  const steps = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[data-seq]'))

  it.each(FORM_ROLES)('%s: data-seq rises 1, 2, 3 ... in DOM order, so Enter and Tab agree (Date included)', async (role) => {
    const { container } = await open(role)
    expect(steps(container).map(fieldName)).toEqual(fieldsFor(role))
    expect(steps(container).map((e) => Number(e.dataset.seq))).toEqual(steps(container).map((_, i) => i + 1))
  })

  /** Presses Enter from the first field to the Save button. A required list is passed by choosing its first option; Transporter by Enter alone. */
  async function walkWithEnter(user: ReturnType<typeof userEvent.setup>, container: HTMLElement) {
    const seen: string[] = []
    ;(steps(container)[0] as HTMLInputElement).focus()
    for (let i = 0; i < 20; i++) {
      const at = document.activeElement as HTMLElement
      seen.push(fieldName(at))
      if (seen[seen.length - 1] === 'Save') break
      if (at.getAttribute('aria-haspopup') === 'listbox' && at.id !== 'inward-transporter') {
        await user.keyboard('{Enter}')
        await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT')) // the search box takes focus after 50 ms
      }
      await user.keyboard('{Enter}')
    }
    return seen
  }

  it.each(FORM_ROLES)('%s: Enter visits every field in the visible order, then the Save button', async (role) => {
    const { user, container } = await open(role)
    expect(await walkWithEnter(user, container)).toEqual([...fieldsFor(role), 'Save'])
    expect(container.querySelector('#inward-transporter')?.textContent).toBe('Search transporter') // passed, not picked
    expect(writes).toEqual([])
  })

  it.each(FORM_ROLES)('%s: Tab visits the fields in the same order', async (role) => {
    const { user, container } = await open(role)
    const order = fieldsFor(role)
    const seen: string[] = []
    ;(steps(container)[0] as HTMLInputElement).focus()
    for (let i = 0; i < 30 && seen[seen.length - 1] !== 'Transporter'; i++) {
      const name = fieldName(document.activeElement as HTMLElement)
      if (order.includes(name) && seen[seen.length - 1] !== name) seen.push(name)
      await user.tab()
    }
    expect(seen).toEqual(order)
  })

  it('the form opens on its first field, and Clear returns there', async () => {
    const { user, container } = await open('manager')
    expect(fieldName(document.activeElement as HTMLElement)).toBe('Date')
    await user.click(inputUnder(container, 'Gross weight (MT)'))
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(fieldName(document.activeElement as HTMLElement)).toBe('Date')
  })

  // Transporter is the last field. Choosing one must never save by itself, so Enter lands on the Save button.
  it.each([
    ['Enter with the list closed', '{Enter}', false, 'Search transporter'],
    ['Enter in the open list with nothing chosen', '{Enter}', true, 'Search transporter'],
    ['Enter on a searched option', 'roadways{Enter}', true, 'ZZSEED Roadways'],
  ] as const)('Transporter, the last field: %s goes to Save and saves nothing', async (_name, keys, openFirst, shown) => {
    const { user, container } = await open('operator')
    const list = container.querySelector('#inward-transporter') as HTMLButtonElement
    list.focus()
    if (openFirst) {
      await user.keyboard(' ')
      await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'))
    }
    await user.keyboard(keys)
    expect(fieldName(document.activeElement as HTMLElement)).toBe('Save')
    expect(list.textContent).toContain(shown)
    expect(screen.queryByText('Enter the lorry number.')).toBeNull() // no save was tried
    expect(writes).toEqual([])
  })

  it('Enter on Save then tries to save and stops at the first field with a problem', async () => {
    const { user, container } = await open('operator')
    ;(container.querySelector('#inward-transporter') as HTMLButtonElement).focus()
    await user.keyboard('{Enter}{Enter}')
    expect(screen.getByText('Enter the lorry number.')).toBeTruthy()
    expect(fieldName(document.activeElement as HTMLElement)).toBe('Supplier')
    expect(writes).toEqual([])
  })

  it('admin: DOM order of focusable controls (jsdom has no layout, so visual order is checked in Phase 5)', async () => {
    const { container } = await open('admin')
    expect(focusables(container).map(describeEl)).toEqual(EXPECTED_ADMIN_ORDER)
  })
})

describe('Inward add: auto-fill, any fill order', () => {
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

  it('admin: every fill order ends with the same suggestion', async () => {
    for (const order of orders) {
      resetStub(); seedMasterData()
      const { container } = await fillInOrder('admin', order)
      // The party's last-entry suggestion arrives after a 300 ms debounce: wait for it in every order.
      await waitFor(() => expect((container.querySelector('input[name=billType][value=NC]') as HTMLInputElement).checked).toBe(true), { timeout: 4000 })
      cleanup()
    }
  })

  it.each(['admin', 'manager'] as Role[])('%s: the same fills never call the contract lookup and show nothing about it', async (role) => {
    for (const order of orders) {
      resetStub(); seedMasterData()
      const { container } = await fillInOrder(role, order)
      await new Promise((r) => setTimeout(r, 450)) // past the 300 ms auto-fill debounce
      expect(lookups()).toHaveLength(0)
      expect(leaks(pageMarkup(container))).toEqual([])
      expect(pageMarkup(container)).not.toMatch(/contract|rate contract/i)
      cleanup()
    }
  }, 60_000)
})
