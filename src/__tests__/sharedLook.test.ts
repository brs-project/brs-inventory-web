// @vitest-environment jsdom
/** The shared look on its first two screens, the Inward list and Add inward: what a person can do, not how it is painted. */
import { createElement } from 'react'
import { Route, Routes } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getISTTodayDateString } from '@lib/dateUtils'
import { IDS, renderApp, seedMasterData } from '../test/harness'
import { fixtures, resetStub, writes } from '../test/supabaseStub'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.mock('sonner', () => ({ toast: { error: () => {}, success: () => {}, info: () => {}, warning: () => {} } }))

import type { InventoryTransaction } from '@types'
import { getTransactionCSVData, getTransactionsExcelConfig, getTransactionsPDFConfig } from '@lib/reportConfigs'
import { CardTable } from '../components/ui/CardTable'
import { AddTransaction } from '../pages/inventory/AddTransaction'
import { ViewTransactions } from '../pages/inventory/ViewTransactions'

vi.setConfig({ testTimeout: 30_000 })

const inward = (n: number, status: string) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`, transaction_date: getISTTodayDateString(), invoice_no: `ZZIN-${n}`, party_id: IDS.party, quality_grade_id: IDS.grade,
  lorry_number: `ZZ01AA000${n}`, transporter_id: null, transporters: null, weight_mt: 5, weight_kg: 5000, transaction_type: 'INWARD', status, bill_to: 'Godown', bill_to_target: 'Bay 2',
  parties: { id: IDS.party, name: 'ZZSEED Metals Pvt Ltd', code: 'ZZS1', city: 'Pune' }, quality_grades: { id: IDS.grade, name: 'ZZSEED-HMS1', hsn_code: '7204' },
  created_at: '2026-01-02T05:00:00Z', updated_at: '2026-01-02T05:00:00Z',
})
const list = async () => {
  const r = renderApp(createElement(Routes, null, createElement(Route, { path: '*', element: createElement(ViewTransactions) })), 'admin', '/inventory/list')
  await waitFor(() => expect(screen.getByRole('table').querySelectorAll('tbody tr')).toHaveLength(3))
  return r
}
const openAdjust = async () => {
  fireEvent.click(within(screen.getByRole('table')).getAllByRole('button', { name: /^More actions/ })[0])
  fireEvent.click(await screen.findByRole('menuitem', { name: /Adjust/ }))
  return screen.findByRole('dialog', { name: /Adjust stock/ })
}

beforeEach(() => {
  resetStub()
  seedMasterData()
  fixtures['inventory_transactions'] = [inward(1, 'Completed'), inward(2, 'Draft'), inward(3, 'Cancelled')]
})
afterEach(cleanup)

describe('Inward list', () => {
  it('the phone cards use the same status words as the table, and show no figure that is not stored', async () => {
    const { container } = await list()
    expect(screen.getAllByText('Received')).toHaveLength(2)
    expect(screen.getAllByText('Cancelled')).toHaveLength(2)
    expect(container.textContent).not.toMatch(/Void|✓ Done|Godown|Variance/i)
  })

  it('has no Stock column: it only repeated the weight', async () => {
    const { container } = await list()
    expect(container.textContent).not.toMatch(/Stock/)
    const row = inward(1, 'Completed')
    const txn = { id: row.id, transaction_date: row.transaction_date, status: 'completed', inward_weight: 5, net_stock: 5 } as unknown as InventoryTransaction
    const files = [getTransactionCSVData([txn]).headers.map((h) => h.label), getTransactionsExcelConfig([txn]).headers.map((h) => h.label), getTransactionsPDFConfig([txn]).columns.map((c) => c.header)]
    for (const names of files) expect(names.join()).not.toMatch(/Stock/)
  })

  it('the details panel uses the same status words as the list', async () => {
    await list()
    const user = userEvent.setup()
    for (const word of ['Received', 'Draft', 'Cancelled']) {
      const row = within(screen.getByRole('table')).getByText(word).closest('tr') as HTMLElement
      await user.click(within(row).getByTitle('View details'))
      expect(within(await screen.findByRole('dialog')).getByText(word)).toBeTruthy()
      await user.keyboard('{Escape}')
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
  })

  it('columns are sorted from the keyboard, and say how', async () => {
    await list()
    const user = userEvent.setup()
    const table = screen.getByRole('table')
    expect(within(table).getByRole('columnheader', { name: /Date/ }).getAttribute('aria-sort')).toBe('descending')
    within(table).getByRole('button', { name: 'Bill no.' }).focus()
    await user.keyboard('{Enter}')
    expect(table.querySelector('tbody tr')?.textContent).toContain('ZZIN-1')
    await user.keyboard('{Enter}')
    expect(table.querySelector('tbody tr')?.textContent).toContain('ZZIN-3')
  })

  it('Escape closes the delete question and deletes nothing', async () => {
    await list()
    const user = userEvent.setup()
    await user.click(within(screen.getByRole('table')).getAllByTitle('Delete transaction')[0])
    expect(await screen.findByRole('button', { name: /Yes, Delete/ })).toBeTruthy()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('button', { name: /Yes, Delete/ })).toBeNull())
    expect(writes).toEqual([])
  })
})

describe('Adjust stock', () => {
  it('Escape closes it when nothing was typed', async () => {
    await list()
    await openAdjust()
    await userEvent.setup().keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('Escape asks first when something was typed, and keeps it on Keep editing', async () => {
    await list()
    const user = userEvent.setup()
    await openAdjust()
    await user.type(screen.getByLabelText(/^Quantity/), '0.25')
    await user.keyboard('{Escape}')
    await user.click(await screen.findByRole('button', { name: 'Keep editing' }))
    expect((screen.getByLabelText(/^Quantity/) as HTMLInputElement).value).toBe('0.25')
    await user.keyboard('{Escape}')
    await user.click(await screen.findByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(writes).toEqual([])
  })
})

describe('Add inward', () => {
  it('every field has a label linked to it, and an empty weight shows no zero', async () => {
    const { container } = renderApp(createElement(AddTransaction), 'admin')
    await screen.findByRole('button', { name: 'Save' })
    for (const name of ['Date', 'Supplier', 'Lorry no.', 'Grade', 'Gross weight (MT)', 'Tare weight (MT)', 'Deduction (kg)', 'Bill rate (₹/kg)', 'Godown bay', 'Transporter'])
      expect(screen.getByLabelText(name).matches('input,button'), name).toBe(true)
    expect(container.querySelectorAll('input[placeholder^="0"]')).toHaveLength(0)
    expect(container.textContent).not.toContain('0.000')
  })
})

describe('a report table on a phone', () => {
  it('names each cell after its heading, also in a total row that joins columns', () => {
    const cell = (text: string, colSpan = 1) => createElement('td', { key: text, colSpan }, text)
    render(createElement(CardTable, null,
      createElement('thead', null, createElement('tr', null, ['Grade', 'Deals', 'Weight (MT)'].map((h) => createElement('th', { key: h }, h)))),
      createElement('tbody', null, createElement('tr', null, cell('HMS'), cell('4'), cell('12.350'))),
      createElement('tfoot', null, createElement('tr', null, cell('Total', 2), cell('99.000')))))
    expect(screen.getByText('HMS').dataset.card).toBe('title')
    expect(screen.getByText('12.350').dataset.label).toBe('Weight (MT)')
    expect(screen.getByText('99.000').dataset.label).toBe('Weight (MT)')
  })
})
