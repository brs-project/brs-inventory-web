// @vitest-environment jsdom
/** Nothing a person did not enter: a blank HSN is not saved as 7204, and a grade's default rate is not an agreed rate. */
import { createElement } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { IDS, renderApp, seedMasterData } from '../test/harness'
import { fixtures, resetStub, rpcCalls, writesTo } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

import { AddGradeRow } from '@components/master/AddGradeRow'
import { GradeModal } from '@components/master/GradeModal'
import { BillEntryForm } from '@components/billing/BillEntryForm'
import { createQualityGrade, mapGradeRowToModel } from '@/services/gradesService'
import type { BillEntry, Quality } from '@types'

beforeEach(() => { resetStub(); seedMasterData(); localStorage.clear() })
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('a grade with a blank HSN', () => {
  it.each(['', '   '])('the quick add row refuses "%s", and saves what is typed', async (blank) => {
    const onAdd = vi.fn<(data: unknown) => Promise<void>>(async () => {})
    renderApp(createElement(AddGradeRow, { nextCode: 'Q9', showRate: true, onAdd }), 'admin')
    type('Grade name', 'ZZSEED')
    type('HSN', blank)
    press('Add grade')
    expect(await screen.findByText('Enter the HSN code.')).toBeTruthy()
    expect(screen.getByLabelText('HSN').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByLabelText('Grade name').getAttribute('aria-invalid')).toBe('false')
    expect(onAdd).not.toHaveBeenCalled()
    type('HSN', ' 7205 ')
    press('Add grade')
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
    expect(onAdd.mock.calls[0][0]).toMatchObject({ hsn_code: '7205' })
  })
  it('the save itself never fills in 7204', async () => {
    await createQualityGrade({ name: 'ZZSEED', hsn_code: '' })
    expect(writesTo('quality_grades', 'insert')[0].payload).toMatchObject({ hsn_code: '' })
  })
  it('a stored blank reads as blank, and the edit form asks for it', async () => {
    const grade = mapGradeRowToModel({ id: 'g9', name: 'ZZSEED', hsn_code: '', is_active: true })
    expect(grade.hsn_code).toBe('')
    const onSave = vi.fn(async () => {})
    renderApp(createElement(GradeModal, { open: true, onClose: () => {}, quality: grade as unknown as Quality, onSave }), 'admin')
    press('Save changes')
    expect(await screen.findByText('HSN code is required')).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()
  })
})

describe('agreed rate on a bill', () => {
  const contract = { contract_id: 'c1', actual_rate: 41, over_billing_rate: 39 }
  const agreed = () => (screen.getByLabelText('Agreed rate (₹/kg)') as HTMLInputElement).value
  const choose = async (shown: RegExp, option: RegExp) => {
    fireEvent.click((await screen.findAllByText(shown))[0])
    fireEvent.click((await screen.findAllByText(option)).pop()!)
  }
  const open = (initialData?: BillEntry) => {
    fixtures['quality_grade_rates'] = [{ grade_id: IDS.grade, default_rate_per_kg: 45.5 }]
    fixtures['parties'] = [{ ...(fixtures['parties'][0] as object) }, { ...(fixtures['parties'][0] as object), id: 'p2', code: 'ZZ-2', name: 'ZZSEED Other' }]
    renderApp(createElement(BillEntryForm, { initialData, onSubmit: async () => {}, isAdmin: true }), 'admin')
  }
  const settled = (n: number) => waitFor(() => expect(rpcCalls.filter((c) => c.name === 'get_party_rate').length).toBeGreaterThanOrEqual(n))

  it('no contract: choosing a grade leaves it blank', async () => {
    open()
    await choose(/^Select grade$/, /^ZZSEED-HMS1$/)
    expect(agreed()).toBe('')
    await choose(/^Search by code or name$/, /ZZSEED Metals/)
    await screen.findByText('No rate contract found for this date.')
    expect(agreed()).toBe('')
  })
  it('a contract still fills it', async () => {
    fixtures['rpc:get_party_rate'] = [contract]
    open()
    await choose(/^Select grade$/, /^ZZSEED-HMS1$/)
    await choose(/^Search by code or name$/, /ZZSEED Metals/)
    await waitFor(() => expect(agreed()).toBe('41'))
  })
  it('changing to a firm with no contract takes the first firm\'s rate away', async () => {
    fixtures['rpc:get_party_rate'] = [contract]
    open()
    await choose(/^Search by code or name$/, /ZZSEED Metals/)
    await waitFor(() => expect(agreed()).toBe('41'))
    fixtures['rpc:get_party_rate'] = []
    await choose(/ZZSEED Metals/, /ZZSEED Other/)
    await screen.findByText('No rate contract found for this date.')
    expect(agreed()).toBe('')
  })
  it('a typed rate is kept', async () => {
    open()
    type('Agreed rate (₹/kg)', '43.25')
    await choose(/^Select grade$/, /^ZZSEED-HMS1$/)
    await choose(/^Search by code or name$/, /ZZSEED Metals/)
    await screen.findByText('No rate contract found for this date.')
    expect(agreed()).toBe('43.25')
  })
  const invoice = () => (screen.getByLabelText('Invoice rate (₹/kg)') as HTMLInputElement).value
  const other = { contract_id: 'c2', actual_rate: 36, over_billing_rate: 33 }
  const noContract = () => screen.findByText('No rate contract found for this date.')
  /** Picks the first firm (contract 39), then the second with the given contract. */
  const change = async (next: object[]) => {
    fixtures['rpc:get_party_rate'] = [contract]
    await choose(/^Search by code or name$/, /ZZSEED Metals/)
    await waitFor(() => expect(agreed()).toBe('41'))
    fixtures['rpc:get_party_rate'] = next
    await choose(/ZZSEED Metals/, /ZZSEED Other/)
  }
  it('invoice rate: changing to a firm with no contract takes the first firm\'s rate away', async () => {
    open()
    await change([])
    await noContract()
    expect(invoice()).toBe('')
  })
  it('invoice rate: changing to a firm with a contract fills that one', async () => {
    open()
    await change([other])
    await waitFor(() => expect(invoice()).toBe('33'))
    expect(agreed()).toBe('36')
  })
  it('the first firm\'s rates are gone at once, not only when the next lookup answers', async () => {
    open()
    await change([other])
    expect([invoice(), agreed()]).not.toContain('39')
    expect([invoice(), agreed()]).not.toContain('41')
  })
  it.each([['38.5', 'another rate'], ['39', 'the same rate as the contract']])('invoice rate: a typed %s (%s) is kept', async (rate) => {
    open()
    type('Invoice rate (₹/kg)', rate)
    await change([])
    await noContract()
    expect(invoice()).toBe(rate)
  })
  it('a contract rate typed over, even with the same number, is kept', async () => {
    open()
    fixtures['rpc:get_party_rate'] = [contract]
    await choose(/^Search by code or name$/, /ZZSEED Metals/)
    await waitFor(() => expect(invoice()).toBe('39'))
    type('Invoice rate (₹/kg)', '40')
    type('Invoice rate (₹/kg)', '39')
    fixtures['rpc:get_party_rate'] = [other]
    await choose(/ZZSEED Metals/, /ZZSEED Other/)
    await waitFor(() => expect(agreed()).toBe('36'))
    expect(invoice()).toBe('39')
  })
  it('picking the same firm again keeps its rates', async () => {
    open()
    fixtures['rpc:get_party_rate'] = [contract]
    await choose(/^Search by code or name$/, /ZZSEED Metals/)
    await waitFor(() => expect(invoice()).toBe('39'))
    await choose(/ZZSEED Metals/, /ZZSEED Metals/)
    expect([invoice(), agreed()]).toEqual(['39', '41'])
  })
  it('a restored draft still knows which rate came from the contract', async () => {
    const draft = { bill_date: '2026-12-01', party_id: IDS.party, party_code: 'ZZS1', bill_rate: 39, actual_rate: 43.25 }
    localStorage.setItem('brs_bill_entry_draft_v2', JSON.stringify({ ...draft, contract_fill: { actual: null, bill: 39 } }))
    open()
    fireEvent.click(await screen.findByRole('button', { name: /^Restore/ }))
    await noContract()
    expect([invoice(), agreed()]).toEqual(['', '43.25'])
  })
  it('an existing bill keeps its rate, contract or not', async () => {
    open({ id: 'b1', bill_date: '2026-12-01', bill_number: 'ZZ-1', party_id: IDS.party, party_code: 'ZZ-1', quality_id: IDS.grade, quantity_mt: 10, bill_rate: 38, actual_rate: 45.5 } as unknown as BillEntry)
    await settled(1)
    await screen.findByText('No rate contract found for this date.')
    expect(agreed()).toBe('45.5')
  })
})
