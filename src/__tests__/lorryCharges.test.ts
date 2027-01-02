// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TransportFormModal } from '@components/master/TransportFormModal'
import { Transports } from '@/pages/master/Transports'
import { fleetExport } from '@lib/fleetExport'
import { canSeeMoney } from '@lib/permissions'

const who = { role: 'admin' }
vi.mock('@hooks/useAuth', () => ({ useAuth: () => ({ user: who }) }))

// The real table, but it also hands its columns to the test, because rows only load in a browser.
type Column = { id?: string; cell?: (c: { row: { original: unknown } }) => ReactNode }
const table: { columns: Column[] } = { columns: [] }
vi.mock('@components/master/MasterDataTable', async (original) => {
  const real = await original<typeof import('@components/master/MasterDataTable')>()
  return { ...real, MasterDataTable: (props: Parameters<typeof real.MasterDataTable>[0]) => ((table.columns = props.columns as Column[]), createElement(real.MasterDataTable, props)) }
})

const sent: { table: string; op: string; row: Record<string, unknown> }[] = []
const stored: Record<string, Record<string, unknown>[]> = {}
vi.mock('@/services/supabaseClient', () => {
  const from = (table: string) => {
    let one = false
    const q: Record<string, unknown> = {}
    const same = () => q
    Object.assign(q, { select: same, order: same, eq: same, single: () => ((one = true), q),
      then: (done: (r: unknown) => unknown) => Promise.resolve({ data: one ? stored[table]?.[0] : (stored[table] ?? []), error: null }).then(done) })
    for (const op of ['insert', 'update', 'upsert']) q[op] = (row: Record<string, unknown>) => (sent.push({ table, op, row }), q)
    return q
  }
  return { supabase: { from } }
})

/** The windows open on top of the page, so they are read from there. */
const windowHtml = (el: ReturnType<typeof createElement>) => {
  render(el)
  const out = document.body.innerHTML
  cleanup()
  return out
}

const lorry = { id: 't1', vehicle_number: 'MH12AB1001', is_active: true, default_tare_weight_mt: 8.35 }
beforeEach(() => {
  sent.length = 0
  stored.transports = [lorry]
  stored.transport_rates = []
})

describe('lorry trip charge', () => {
  it('is read from the private table', async () => {
    const { fetchTransports } = await import('@/services/transportService')
    stored.transport_rates = [{ transport_id: 't1', default_freight_rate_per_mt: 410, fixed_trip_charge: 2600 }]
    expect((await fetchTransports())[0]).toMatchObject({ default_freight_rate_per_mt: 410, fixed_trip_charge: 2600 })
  })

  it('is saved only in the private table, on add and on edit', async () => {
    const { createTransport, updateTransport } = await import('@/services/transportService')
    await createTransport({ vehicle_number: 'MH12AB1001', default_freight_rate_per_mt: 410, fixed_trip_charge: 2600 })
    await updateTransport('t1', { fixed_trip_charge: 2700 })
    expect(sent.filter((s) => s.table === 'transports').every((s) => !('fixed_trip_charge' in s.row))).toBe(true)
    expect(sent.filter((s) => s.table === 'transport_rates' && 'fixed_trip_charge' in s.row).map((s) => s.row.fixed_trip_charge)).toEqual([2600, 2700])
  })

  it('adding a lorry without charges, as a role that may not see them, asks for none to be saved', async () => {
    const { createTransport } = await import('@/services/transportService')
    await createTransport({ vehicle_number: 'MH12AB1001' })
    expect(sent.map((s) => s.table)).toEqual(['transports'])
  })

  it.each([[true, 'shows'], [false, 'hides']] as const)('the lorry form with showCharges=%s %s both charges, on add and on view', async (showCharges, _) => {
    const saved = { ...lorry, transporter_id: null, transporter_name: null, driver_name: null, driver_phone: null, default_freight_rate_per_mt: 410, fixed_trip_charge: 2600, default_route: null, material_type: null }
    const html = (transport: typeof saved | null, readOnly: boolean) =>
      windowHtml(createElement(TransportFormModal, { open: true, onClose: () => {}, onSave: async () => {}, transport, readOnly, showCharges }))
    expect(/Freight Rate|Fixed Trip Charge/.test(html(null, false))).toBe(showCharges)
    expect(/Freight\/MT|Trip Charge|2600|410/.test(html(saved, true))).toBe(showCharges)
    expect(html(null, false)).toContain('Tare')
  })

  it('switching a lorry on or off sends no charge', async () => {
    const { toggleTransportStatus } = await import('@/services/transportService')
    await toggleTransportStatus('t1', false)
    expect(sent.map((s) => s.table)).toEqual(['transports'])
  })
})

describe('lorry list export', () => {
  const row = { ...lorry, transporter_id: null, transporter_name: 'Own', driver_name: null, driver_phone: null, default_freight_rate_per_mt: 410, fixed_trip_charge: 2600, default_route: null, material_type: 'Scrap' }

  it.each(['operator', 'viewer'])('has no freight or trip charge for %s', (role) => {
    const [headers, ...rows] = fleetExport([row], canSeeMoney(role))
    expect(headers.join()).not.toMatch(/freight|charge|rate/i)
    expect(rows[0].join('|')).not.toMatch(/2600|410/)
    expect(rows[0]).toHaveLength(headers.length)
  })

  it.each(['admin', 'manager', 'accountant', 'auditor'])('keeps both for %s', (role) => {
    const [headers, ...rows] = fleetExport([row], canSeeMoney(role))
    expect(rows[0][headers.indexOf('Freight Rate (INR/MT)')]).toBe('410.00')
    expect(rows[0][headers.indexOf('Fixed Trip Charge (INR)')]).toBe('2600.00')
    expect(rows[0]).toHaveLength(headers.length)
  })
})

describe('Add Transport button', () => {
  it.each([['admin', true], ['manager', true], ['accountant', false], ['auditor', false], ['operator', false], ['viewer', false]] as const)('%s: %s', async (role, shown) => {
    who.role = role
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Transports)))
    expect(html).toContain('Export CSV')
    expect(html.includes('Add Transport')).toBe(shown)
  })
})

describe('switching a lorry on or off', () => {
  it.each([['admin', true], ['manager', true], ['accountant', false], ['auditor', false], ['operator', false], ['viewer', false]] as const)('%s: %s', async (role, shown) => {
    who.role = role
    renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Transports)))
    // The row's buttons are in its menu: open it and read what it offers.
    const actions = (is_active: boolean) => {
      render(createElement('div', null, table.columns.find((c) => c.id === 'actions')?.cell?.({ row: { original: { ...lorry, is_active } } })))
      fireEvent.click(screen.getByRole('button', { name: /^Actions for/ }))
      const names = screen.getAllByRole('menuitem').map((i) => i.textContent)
      cleanup()
      return names
    }
    expect(actions(true).length).toBeGreaterThan(0)   // the lorry can still be opened
    expect(actions(true).includes('Mark inactive')).toBe(shown)
    expect(actions(false).includes('Mark active')).toBe(shown)
  })
})
