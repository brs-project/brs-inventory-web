// @vitest-environment jsdom
/** A blank rate or tare is saved as nothing, never as 0, and a stored 0 is never offered as a weight. */
import { createElement } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderApp, seedMasterData } from '../test/harness'
import { fixtures, resetStub, writesTo } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

import { AddGradeRow } from '@components/master/AddGradeRow'
import { GradeModal } from '@components/master/GradeModal'
import { TransportFormModal } from '@components/master/TransportFormModal'
import { createQualityGrade, fetchQualityGrades, updateQualityGrade } from '@/services/gradesService'
import { createTransport, fetchTransports, updateTransport } from '@/services/transportService'
import type { Role } from '../test/harness'
import type { Quality, Transport } from '@types'

beforeEach(() => resetStub())
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('grade default rate', () => {
  const grade = { id: 'g1', quality_code: 'Q1', quality_name: 'ZZSEED', unit_of_measure: 'MT', category: 'Scrap', hsn_code: '7204', is_active: true, created_at: '' }
  async function modal(quality: object | null, act: () => void, role: Role = 'admin') {
    const onSave = vi.fn<(data: unknown) => Promise<void>>(async () => {})
    renderApp(createElement(GradeModal, { open: true, onClose: () => {}, quality: quality as Quality | null, onSave }), role)
    act()
    press(quality ? 'Save changes' : 'Add grade')
    return onSave
  }
  const sent = async (save: ReturnType<typeof vi.fn>) => {
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    return save.mock.calls[0][0] as { default_rate_per_kg?: number | null }
  }

  it('left blank on a new grade, the form sends no rate', async () => {
    expect((await sent(await modal(null, () => type(/Grade name/, 'ZZSEED')))).default_rate_per_kg ?? null).toBeNull()
  })
  it('cleared on a saved grade, the form sends null', async () => {
    expect((await sent(await modal({ ...grade, default_rate_per_kg: 45.5 }, () => type(/Default rate/, '')))).default_rate_per_kg).toBeNull()
  })
  it('not touched, the form leaves the stored rate alone', async () => {
    expect(await sent(await modal({ ...grade, default_rate_per_kg: 0 }, () => type(/Grade name/, 'ZZSEED 2')))).not.toHaveProperty('default_rate_per_kg')
  })
  it('a typed rate is sent', async () => {
    expect((await sent(await modal({ ...grade, default_rate_per_kg: null }, () => type(/Default rate/, '41.25')))).default_rate_per_kg).toBe(41.25)
  })
  it('a typed 0 is refused', async () => {
    const save = await modal({ ...grade, default_rate_per_kg: 45.5 }, () => type(/Default rate/, '0'))
    expect(await screen.findByText('Enter a rate above 0, or leave it empty.')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })

  it('the quick add row sends nothing for a blank, and refuses what is not a rate', async () => {
    const onAdd = vi.fn<(data: unknown) => Promise<void>>(async () => {})
    renderApp(createElement(AddGradeRow, { nextCode: 'Q9', showRate: true, onAdd }), 'admin')
    type('Grade name', 'ZZSEED')
    for (const bad of ['0', 'abc']) {
      type(/Default rate/, bad)
      press('Add grade')
      expect(await screen.findByText('Enter a rate above 0, or leave it empty.')).toBeTruthy()
    }
    expect(onAdd).not.toHaveBeenCalled()
    type(/Default rate/, '')
    press('Add grade')
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
    expect((onAdd.mock.calls[0][0] as { default_rate_per_kg: unknown }).default_rate_per_kg).toBeNull()
  })

  it('a new grade without a rate stores no rate row', async () => {
    const saved = await createQualityGrade({ name: 'ZZSEED', default_rate_per_kg: null })
    expect(writesTo('quality_grade_rates')).toEqual([])
    expect(saved.default_rate_per_kg).toBeNull()
  })
  it('clearing a rate removes its row; leaving it out touches nothing', async () => {
    await updateQualityGrade('g1', { name: 'ZZSEED' })
    expect(writesTo('quality_grade_rates')).toEqual([])
    await updateQualityGrade('g1', { default_rate_per_kg: null })
    expect(writesTo('quality_grade_rates').map((w) => w.op)).toEqual(['delete'])
  })
  it('a grade with no rate row reads as no rate, not 0', async () => {
    fixtures['quality_grades'] = [{ id: 'g1', name: 'A' }, { id: 'g2', name: 'B' }]
    fixtures['quality_grade_rates'] = [{ grade_id: 'g2', default_rate_per_kg: 41.25 }]
    expect((await fetchQualityGrades(true)).map((g) => g.default_rate_per_kg)).toEqual([null, 41.25])
  })
})

describe('lorry tare', () => {
  const lorry = { id: 't1', vehicle_number: 'MH12ZZ0001', transporter_id: null, transporter_name: null, driver_name: null, driver_phone: null, default_freight_rate_per_mt: 410, fixed_trip_charge: 2600, default_route: null, material_type: null, is_active: true }
  async function form(transport: object | null, act: () => void) {
    const onSave = vi.fn<(data: unknown) => Promise<void>>(async () => {})
    renderApp(createElement(TransportFormModal, { open: true, onClose: () => {}, onSave, transport: transport as Transport | null, showCharges: true }), 'admin')
    act()
    press(transport ? 'Update Transport' : 'Save Transport')
    return onSave
  }
  const sent = async (save: ReturnType<typeof vi.fn>) => {
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    return save.mock.calls[0][0] as Record<string, unknown>
  }

  it('left blank on a new lorry, the form sends null. Freight is as before', async () => {
    const out = await sent(await form(null, () => type(/Vehicle Number/, 'MH12ZZ0001')))
    expect(out).toMatchObject({ default_tare_weight_mt: null, default_freight_rate_per_mt: 0, fixed_trip_charge: 0 })
  })
  it('cleared on a saved lorry, the form sends null', async () => {
    expect((await sent(await form({ ...lorry, default_tare_weight_mt: 8.35 }, () => type(/Tare Weight/, '')))).default_tare_weight_mt).toBeNull()
  })
  it('not touched, the form leaves the stored tare alone', async () => {
    expect(await sent(await form({ ...lorry, default_tare_weight_mt: 0 }, () => type(/Driver Name/, 'ZZ')))).not.toHaveProperty('default_tare_weight_mt')
  })
  it('a typed 0 is refused', async () => {
    const save = await form({ ...lorry, default_tare_weight_mt: 8.35 }, () => type(/Tare Weight/, '0'))
    expect(await screen.findByText('Enter a tare above 0, or leave it empty.')).toBeTruthy()
    expect(save).not.toHaveBeenCalled()
  })
  it('a lorry saved without a tare is stored empty, not as the database default of 0', async () => {
    await createTransport({ vehicle_number: 'MH12ZZ0001' })
    await updateTransport('t1', { default_tare_weight_mt: null })
    expect(writesTo('transports').map((w) => (w.payload as { default_tare_weight_mt: unknown }).default_tare_weight_mt)).toEqual([null, null])
  })
  it('an empty tare reads as empty', async () => {
    fixtures['transports'] = [{ id: 't1', vehicle_number: 'MH12ZZ0001', default_tare_weight_mt: null, is_active: true }]
    expect((await fetchTransports())[0].default_tare_weight_mt).toBeNull()
  })
})

describe('Inward add', () => {
  const tare = () => document.getElementById('inward-tare') as HTMLInputElement
  async function pickLorry(transport: unknown, vehicle: unknown) {
    seedMasterData()
    fixtures['transports'] = [{ vehicle_number: 'MH12ZZ0001', default_tare_weight_mt: transport }]
    fixtures['vehicles'] = [{ plate_number: 'MH12ZZ0001', last_known_tare_weight: vehicle }]
    const { InwardWeighbridgeWorkflow } = await import('@components/inventory/inward/InwardWeighbridgeWorkflow')
    renderApp(createElement(InwardWeighbridgeWorkflow), 'operator')
    await new Promise((r) => setTimeout(r, 100))
    fireEvent.change(screen.getByPlaceholderText('MH12AB1234'), { target: { value: 'MH12ZZ0001' } })
    await new Promise((r) => setTimeout(r, 100))
  }
  it.each([[0, 0], ['0.000', '0'], [null, null], [0, null]])('a stored tare of %s and %s fills nothing', async (a, b) => {
    await pickLorry(a, b)
    expect(tare().value).toBe('')
    expect(screen.queryByText(/last visit/)).toBeNull()
  })
  it.each([[8.35, 0, '8.35'], [0, 8200, '8.2'], ['0.000', 8200, '8.2']])('a stored tare of %s and %s fills %s', async (a, b, shown) => {
    await pickLorry(a, b)
    await waitFor(() => expect(tare().value).toBe(shown))
  })
})
