// @vitest-environment jsdom
/**
 * Phase 1 characterization of Dispatch add (/dispatch/add) and Dispatch edit (DispatchEntryForm).
 * Dispatch has NO rate field of any kind today. Bill numbers are keyed by COLUMN, not by label:
 *   dispatch_records.outward_bill_no  and  dispatch_records.purchase_bill_no.
 * Roles that can open both: admin, manager, operator (WEIGHT_ROLES). No network (see src/test/setup.ts).
 */
import { createElement } from 'react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import { ALL_ROLES, IDS, renderApp, seedMasterData, type Role } from '../../test/harness'
import { resetStub, writes, writesTo } from '../../test/supabaseStub'
import { expectNoNetwork } from '../../test/net'
import { FORBIDDEN_KEYS, fieldName, leaks, pageMarkup } from '../../test/fill'

vi.mock('@/services/supabaseClient', async () => (await import('../../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => { resetStub(); seedMasterData() })
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

const WRITERS: Role[] = ['admin', 'manager', 'operator']

async function openAdd(role: Role) {
  const { AddDispatch } = await import('../../pages/dispatch/AddDispatch')
  const out = renderApp(createElement(AddDispatch), role)
  await waitFor(() => expect(screen.getByText('Lorry no.')).toBeTruthy())
  await waitFor(() => expect(out.container.querySelectorAll('[name=partyId] option').length).toBeGreaterThan(1))
  return out
}
const EDIT_INIT = {
  id: '00000000-0000-4000-8000-0000000000f1', dispatch_date: '2026-12-20', quality_id: IDS.grade, lorry_number: 'ZZSEED-L2', bill_weight: 4,
  party_id: IDS.party, bill_number: 'ZZSEED-PB-1', transporter: 'ZZSEED Roadways', dispatch_bill_number: 'ZZSEED-DB-1', status: 'dispatched',
  created_by: 'x', created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z',
}
async function openEdit(role: Role) {
  const { DispatchEntryForm } = await import('../../components/dispatch/DispatchEntryForm')
  const out = renderApp(createElement(DispatchEntryForm, { isEdit: true, initialData: EDIT_INIT as never }), role)
  await waitFor(() => expect(screen.getAllByText(/Update Dispatch/).length).toBeGreaterThan(0))
  return out
}
const keysOf = (o: unknown) => Object.keys(o as object).sort()

describe('Dispatch add: payload by column, per role', () => {
  it.each(WRITERS)('%s: inserts the same dispatch_records row, with no rate key', async (role) => {
    const user = userEvent.setup()
    const { container } = await openAdd(role)
    await user.type(container.querySelector('[name=lorryNo]') as HTMLInputElement, 'zzseed-l1')
    await user.selectOptions(container.querySelector('[name=partyId]') as HTMLSelectElement, IDS.party)
    await user.selectOptions(container.querySelector('[name=qualityGradeId]') as HTMLSelectElement, IDS.grade)
    await user.type(container.querySelector('[name=billWtMt]') as HTMLInputElement, '4')
    await user.selectOptions(container.querySelector('[name=transporterId]') as HTMLSelectElement, IDS.transporter)
    const bill = container.querySelector('[name=outwardBillNo]') as HTMLInputElement
    await user.clear(bill); await user.type(bill, 'ZZSEED-DB-1')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(writesTo('dispatch_records', 'insert')).toHaveLength(1))
    const row = writesTo('dispatch_records', 'insert')[0].payload as Record<string, unknown>
    expect(keysOf(row)).toEqual(['bill_wt_mt', 'dispatch_date', 'lorry_no', 'outward_bill_no', 'party_id', 'purchase_bill_no', 'quality_grade_id', 'status', 'transporter_id'])
    expect(row).toMatchObject({ outward_bill_no: 'ZZSEED-DB-1', lorry_no: 'ZZSEED-L1', bill_wt_mt: 4, party_id: IDS.party, quality_grade_id: IDS.grade, transporter_id: IDS.transporter, status: 'dispatched' })
    // purchase_bill_no is filled with a generated placeholder; the visible "Dispatch bill no." field is outward_bill_no.
    expect(row.purchase_bill_no).toMatch(/^PB-\d{4}$/)
    for (const k of FORBIDDEN_KEYS) expect(keysOf(row)).not.toContain(k)
    expect(keysOf(row).filter((k) => /rate/.test(k))).toEqual([])
  })
})

describe('Dispatch edit: payload by column, per role', () => {
  it.each(WRITERS)('%s: updates dispatch_records; the Purchase ref. field writes purchase_bill_no, Dispatch bill no. writes outward_bill_no', async (role) => {
    const user = userEvent.setup()
    await openEdit(role)
    await user.click(screen.getAllByRole('button', { name: /Update Dispatch/ })[0])
    await waitFor(() => expect(writesTo('dispatch_records', 'update')).toHaveLength(1))
    const row = writesTo('dispatch_records', 'update')[0].payload as Record<string, unknown>
    expect(keysOf(row)).toEqual(['bill_wt_mt', 'dispatch_date', 'lorry_no', 'outward_bill_no', 'party_id', 'purchase_bill_no', 'quality_grade_id', 'status', 'transporter_id'])
    expect(row).toMatchObject({ purchase_bill_no: 'ZZSEED-PB-1', outward_bill_no: 'ZZSEED-DB-1', transporter_id: IDS.transporter, bill_wt_mt: 4 })
    for (const k of FORBIDDEN_KEYS) expect(keysOf(row)).not.toContain(k)
    expect(keysOf(row).filter((k) => /rate/.test(k))).toEqual([])
  })
})

describe('Dispatch: no rate wording or field for any role', () => {
  it.each(ALL_ROLES)('%s: add form has no rate, Actual/Agreed, Pay/Recover or Billed above/below text', async (role) => {
    const { container } = await openAdd(role)
    expect(leaks(pageMarkup(container))).toEqual([])
    expect(pageMarkup(container)).not.toMatch(/\brate\b/i)
    expect(screen.queryByLabelText(/rate/i)).toBeNull()
  })
  it.each(ALL_ROLES)('%s: edit form has no rate, Actual/Agreed, Pay/Recover or Billed above/below text', async (role) => {
    const { container } = await openEdit(role)
    expect(leaks(pageMarkup(container))).toEqual([])
    expect(pageMarkup(container)).not.toMatch(/\brate\b/i)
  })
})

describe('Dispatch: labels, bill-number labels and keyboard order today', () => {
  it('add: controls in DOM order, data-seq rises with the DOM (the optional Inward picker, then Date)', async () => {
    const { container } = await openAdd('admin')
    const names = Array.from(container.querySelectorAll<HTMLElement>('input, select, textarea, button')).filter((e) => e.getAttribute('type') !== 'hidden').map((e) => e.getAttribute('name') || (e.textContent || '').trim())
    expect(names).toEqual(['inwardLorry', 'dispatchDate', 'partyId', 'lorryNo', 'qualityGradeId', 'billWtMt', 'transporterId', 'outwardBillNo', 'Clear', 'Save'])
    const seqs = Array.from(container.querySelectorAll<HTMLElement>('[data-seq]')).map((e) => Number(e.dataset.seq))
    expect(seqs).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(container.querySelectorAll('[tabindex]:not([tabindex="0"]):not([tabindex="-1"])')).toHaveLength(0)
  })
  const ADD_FIELDS = ['Date', 'Buyer', 'Lorry no.', 'Grade', 'Weight on bill (MT)', 'Transporter', 'Dispatch bill no.']
  it.each(WRITERS)('add, %s: Consignment, Weights, Bill and delivery; no Rates section', async (role) => {
    const { container } = await openAdd(role)
    expect(Array.from(container.querySelectorAll('form h2')).map((h) => h.textContent)).toEqual(['Consignment', 'Weights', 'Bill and delivery'])
    expect(Array.from(container.querySelectorAll('form label')).map((l) => l.textContent)).toEqual(['Lorry from Inward', ...ADD_FIELDS])
  })
  it.each(['Enter', 'Tab'])('add: %s visits every field in the visible order, starting from Date', async (key) => {
    const user = userEvent.setup()
    const { container } = await openAdd('operator')
    const seen: string[] = []
    for (let i = 0; i < ADD_FIELDS.length; i++) {
      seen.push(fieldName(document.activeElement as HTMLElement))
      if (i < ADD_FIELDS.length - 1) await user.keyboard(`{${key}}`)
    }
    expect(seen).toEqual(ADD_FIELDS)
    expect((container.querySelector('#dispatch-transporter') as HTMLSelectElement).value).toBe('') // still Own vehicle
  })
  it('add: Enter on the last field tries to save and stops at the first field with a problem', async () => {
    const user = userEvent.setup()
    const { container } = await openAdd('operator')
    await user.type(container.querySelector('[name=outwardBillNo]') as HTMLInputElement, '{Enter}')
    expect(screen.getByText('Pick a buyer.')).toBeTruthy()
    expect(document.activeElement?.getAttribute('name')).toBe('partyId')
    expect(writes).toEqual([])
  })
  it('add: Transporter label is tied to its select; "Dispatch bill no." is the outward_bill_no input', async () => {
    const { container } = await openAdd('admin')
    expect((container.querySelector('label[for=dispatch-transporter]') as HTMLElement).textContent).toBe('Transporter')
    expect(container.querySelector('#dispatch-transporter')?.tagName).toBe('SELECT')
    const billLabel = Array.from(container.querySelectorAll('label')).find((l) => l.textContent === 'Dispatch bill no.')
    expect(billLabel).toBeTruthy()
    expect((container.querySelector('[name=outwardBillNo]') as HTMLInputElement).value).toMatch(/^DB-\d{4}$/)
  })
  it('edit: label order in the DOM; two different bill-number labels, two different columns', async () => {
    const { container } = await openEdit('admin')
    const labels = Array.from(container.querySelectorAll('label')).map((l) => (l.textContent || '').replace(/\s+/g, ' ').trim())
    expect(labels.filter((l) => ['Purchase ref.', 'Dispatch bill no. *'].includes(l))).toEqual(['Purchase ref.', 'Dispatch bill no. *'])
    expect(labels).toEqual(['Date *', 'Party name *', 'Lorry no. *', 'Quality *', 'Bill wt (MT) *', 'Transporter', 'Purchase ref.', 'Dispatch bill no. *', 'Remarks', 'Status'])
    expect(container.querySelectorAll('[tabindex]:not([tabindex="0"]):not([tabindex="-1"])')).toHaveLength(0)
    expect((container.querySelector('label[for=dispatch-transporter]') as HTMLElement).textContent).toContain('Transporter')
  })
  it.each(WRITERS)('edit, %s: Consignment, Weights, Bill and delivery; no Rates section', async (role) => {
    const { container } = await openEdit(role)
    expect(Array.from(container.querySelectorAll('section h2')).map((h) => h.textContent)).toEqual(['Consignment', 'Weights', 'Bill and delivery'])
  })
  it('edit: the weight input may shrink, so the MT tag stays inside its box (jsdom has no layout: the pixels are checked in a browser)', async () => {
    const { container } = await openEdit('operator')
    const tag = Array.from(container.querySelectorAll('section div')).find((d) => d.children.length === 0 && d.textContent === 'MT') as HTMLElement
    expect(tag.className).toContain('shrink-0')
    expect((tag.parentElement as HTMLElement).querySelector('input')?.className).toMatch(/(^| )min-w-0( |$)/)
  })
  it('edit: Tab visits every field in the visible order', async () => {
    const user = userEvent.setup()
    const { container } = await openEdit('operator')
    const order = ['Date *', 'Party name *', 'Lorry no. *', 'Quality *', 'Bill wt (MT) *', 'Transporter', 'Purchase ref.', 'Dispatch bill no. *', 'Remarks', 'Status']
    const seen: string[] = []
    ;(container.querySelector('section button') as HTMLElement).focus()
    for (let i = 0; i < 40 && seen[seen.length - 1] !== 'Status'; i++) {
      const name = fieldName(document.activeElement as HTMLElement)
      if (seen[seen.length - 1] !== name) seen.push(name)
      await user.tab()
    }
    expect(seen).toEqual(order)
  })
})
