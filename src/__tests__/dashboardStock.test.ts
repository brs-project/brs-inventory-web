// @vitest-environment jsdom
/**
 * Yard Stock and Stock by Grade come from one database function, get_stock_summary. They used to be two different sums
 * and could disagree (because a grade below zero was cut off at 0 in one of them).
 */
import { createElement } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ALL_ROLES, IDS, renderApp, seedMasterData } from '../test/harness'
import { fixtures, resetStub, rpcCalls } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'

const h = vi.hoisted(() => ({ stockError: null as null | { code?: string; message: string }, csv: [] as Record<string, string>[] }))
vi.mock('@lib/exportCSV', () => ({ exportToCSV: (rows: Record<string, string>[]) => { h.csv = rows } }))
vi.mock('@/services/supabaseClient', async () => {
  const { stub } = await import('../test/supabaseStub')
  const client = {
    ...stub,
    rpc: (name: string, args?: unknown) => {
      const q = stub.rpc(name, args)
      return name === 'get_stock_summary' && h.stockError ? Promise.resolve({ data: null, error: h.stockError }) : q
    },
  }
  return { default: client, supabase: client }
})

import { Dashboard } from '../pages/dashboard/Dashboard'
import { stockTotal } from '@lib/stockSummary'

vi.setConfig({ testTimeout: 60_000 })

const g = (grade_name: string, closing_mt: number) => ({ grade_id: grade_name, grade_name, closing_mt, avg_cost: null, stock_value: null })
// Made-up figures: seven grades with stock, one empty, one below zero.
const GRADES = [g('Grade A', 300), g('Grade B', 200), g('Grade C', 150), g('Grade D', 90), g('Grade E', 40), g('Grade F', 20), g('Grade G', 15), g('Sponge', 0), g('Short Grade', -55.5)]

const card = (label: string) => screen.getByText(label).closest('.rounded-xl') as HTMLElement
const chart = () => screen.getByText('Stock by Grade').closest('section') as HTMLElement

beforeEach(() => { resetStub(); seedMasterData(); h.stockError = null; h.csv = []; fixtures['rpc:get_stock_summary'] = GRADES })
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

describe('Dashboard stock', () => {
  it.each(ALL_ROLES)('%s: the yard card and the grade total are the same figure', async (role) => {
    renderApp(createElement(Dashboard), role)
    await waitFor(() => expect(card('Yard Stock').textContent).toContain('759.500'))
    expect(within(chart()).getByText('Total Stock').parentElement!.textContent).toContain('759.500 MT')
    expect(rpcCalls.filter((c) => c.name === 'get_stock_summary')).toHaveLength(1)
  })

  it('a grade below zero is shown on its own with a minus sign, never inside Other or cut to 0', async () => {
    renderApp(createElement(Dashboard), 'viewer')
    await waitFor(() => expect(within(chart()).getByText('Short Grade')).toBeTruthy())
    expect(chart().textContent).toContain('−55.500 MT')
    expect(chart().textContent).toContain('15.000 MT') // Other = Grade G alone, not Grade G − 55.5
    expect(within(chart()).queryByText('Sponge')).toBeNull()
    expect(screen.getByText('Some grades are below zero').parentElement!.textContent).toContain('Short Grade (−55.500 MT)')
    expect(screen.queryByText('No grade is below zero')).toBeNull()
  })

  it('the yard total can be negative', async () => {
    fixtures['rpc:get_stock_summary'] = [g('A', 10), g('B', -12.5)]
    renderApp(createElement(Dashboard), 'admin')
    await waitFor(() => expect(card('Yard Stock').textContent).toContain('−2.500'))
  })

  it('stock cannot be read: "Not available", never 0, and Retry works', async () => {
    h.stockError = { code: 'PGRST202', message: 'Could not find the function' }
    renderApp(createElement(Dashboard), 'admin')
    await waitFor(() => expect(card('Yard Stock').textContent).toContain('Not available'))
    expect(card('Yard Stock').textContent).not.toContain('0.000')
    expect(screen.queryByText('No grade is below zero')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: /Export Report/ }))
    expect(h.csv.find((r) => r.metric === 'Yard stock')?.value).toBe('Not available')
    h.stockError = null
    await userEvent.click(within(chart()).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(card('Yard Stock').textContent).toContain('759.500'))
  })

  it('the export carries the same figures, including the negative one', async () => {
    renderApp(createElement(Dashboard), 'admin')
    await waitFor(() => expect(card('Yard Stock').textContent).toContain('759.500'))
    await userEvent.click(screen.getByRole('button', { name: /Export Report/ }))
    expect(h.csv.find((r) => r.metric === 'Yard stock')?.value).toBe('759.500')
    expect(h.csv.find((r) => r.metric === 'Stock: Short Grade')?.value).toBe('-55.500')
  })

  it('adds weights without rounding drift', () => {
    expect(stockTotal([{ closingMt: 0.1 }, { closingMt: 0.2 }])).toBe(0.3)
  })
})

it('the app keeps weights only: no cost or value leaves the stock service, even when the database sends them', async () => {
  fixtures['rpc:get_stock_summary'] = [{ ...g('A', 4), avg_cost: 43, stock_value: 172000 }]
  const { fetchStockSummary } = await import('../services/stockService')
  expect(await fetchStockSummary()).toEqual([{ gradeId: 'A', gradeName: 'A', closingMt: 4 }])
})

describe('Dispatch form', () => {
  it('uses the same source for the "in stock" limit, not the stored figure', async () => {
    fixtures['inventory_stocks'] = [{ quality_grade_id: IDS.grade, current_stock_kg: 500_000 }]
    fixtures['rpc:get_stock_summary'] = [{ ...g('ZZSEED-HMS1', 6), grade_id: IDS.grade }]
    const { AddDispatch } = await import('../pages/dispatch/AddDispatch')
    const { container } = renderApp(createElement(AddDispatch), 'operator')
    await waitFor(() => expect(container.querySelectorAll('[name=qualityGradeId] option').length).toBeGreaterThan(1))
    await userEvent.selectOptions(container.querySelector('[name=qualityGradeId]') as HTMLSelectElement, IDS.grade)
    await userEvent.type(container.querySelector('[name=billWtMt]') as HTMLInputElement, '7')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(container.textContent).toContain('Only 6 MT of this grade is in stock.'))
  })
})
