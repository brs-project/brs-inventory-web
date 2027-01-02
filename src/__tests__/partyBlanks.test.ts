// @vitest-environment jsdom
/** A party's blank phone, contact or city is saved empty. Nothing is made up in its place. */
import { createElement } from 'react'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderApp } from '../test/harness'
import { resetStub, writesTo } from '../test/supabaseStub'
import { expectNoNetwork } from '../test/net'

vi.mock('@/services/supabaseClient', async () => (await import('../test/supabaseStub')).moduleMock)
vi.setConfig({ testTimeout: 60_000 })

import { PartyModal } from '@components/master/PartyModal'
import { PartyFormModal } from '@components/master/PartyFormModal'
import { createParty, mapPartyRowToModel, updateParty, type FrontendPartyInput } from '@/services/partiesService'
import type { Party } from '@types'

beforeEach(() => resetStub())
afterEach(() => cleanup())
afterAll(() => expectNoNetwork(expect as never))

const EMPTY = { phone: '', contact_person: '', city: '' }
const saved = (op: 'insert' | 'update') => writesTo('parties', op)[0].payload as Record<string, unknown>

describe('a new party', () => {
  it.each([
    ['left out', {}],
    ['blank', EMPTY],
    ['only spaces', { phone: '  ', contact_person: ' ', city: '   ' }],
  ])('%s: phone, contact and city are saved empty', async (_name, blanks) => {
    await createParty({ party_code: 'ZZ-1', party_name: 'ZZSEED Metals', types: ['SELLER'], ...blanks })
    expect(saved('insert')).toMatchObject(EMPTY)
  })
  it('what was typed is saved', async () => {
    await createParty({ party_code: 'ZZ-1', party_name: 'ZZSEED Metals', phone: '9800000001', contact_person: ' ZZ Person ', city: 'Jalna' })
    expect(saved('insert')).toMatchObject({ phone: '9800000001', contact_person: 'ZZ Person', city: 'Jalna' })
  })
  it.each([['Masters', PartyModal], ['Inward edit', PartyFormModal]] as const)('the %s form saves the three blanks as empty', async (_name, Form) => {
    renderApp(createElement(Form, { open: true, onClose: () => {}, onSave: async (d) => { await createParty(d as FrontendPartyInput) } }), 'admin')
    fireEvent.change(document.querySelector('[name=party_name]')!, { target: { value: 'ZZSEED Metals' } })
    fireEvent.click(screen.getByRole('button', { name: /^Save Party/ }))
    await waitFor(() => expect(writesTo('parties', 'insert')).toHaveLength(1))
    expect(saved('insert')).toMatchObject(EMPTY)
  })
})

describe('a saved party', () => {
  const row = { id: 'p1', code: 'ZZ-1', name: 'ZZSEED Metals', types: ['SELLER'], gstin: null, state: 'Maharashtra', is_active: true, created_at: '', updated_at: '' }
  it('cleared fields are saved empty', async () => {
    await updateParty('p1', EMPTY)
    expect(saved('update')).toEqual(EMPTY)
  })
  it('an older placeholder is left alone until someone changes it', async () => {
    renderApp(createElement(PartyModal, { open: true, onClose: () => {}, party: { ...mapPartyRowToModel({ ...row, phone: '9999999999', contact_person: 'N/A', city: 'N/A' } as never) } as unknown as Party, onSave: async (d) => { await updateParty('p1', d as FrontendPartyInput) } }), 'admin')
    fireEvent.change(document.querySelector('[name=party_name]')!, { target: { value: 'ZZSEED Metals 2' } })
    fireEvent.click(screen.getByRole('button', { name: /^Update Party/ }))
    await waitFor(() => expect(writesTo('parties', 'update')).toHaveLength(1))
    expect(saved('update')).toMatchObject({ phone: '9999999999', contact_person: 'N/A', city: 'N/A' })
  })
  it('a party without a city has no stray comma in its address', () => {
    expect(mapPartyRowToModel({ ...row, ...EMPTY } as never).address).toBe('Maharashtra')
    expect(mapPartyRowToModel({ ...row, ...EMPTY, city: 'Jalna' } as never).address).toBe('Jalna, Maharashtra')
  })
})
