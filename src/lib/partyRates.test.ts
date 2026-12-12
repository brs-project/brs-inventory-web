import { describe, expect, it } from 'vitest'
import { calcRateDiff, daysInclusive, deriveStatus, findOverlap, friendlyRateError, getEditPolicy, rangesOverlap, validateRateForm } from './partyRates'
import type { PartyRateContract } from '../types/partyRates'

const slab = (o: Partial<PartyRateContract>): PartyRateContract => ({
  id: 'a', party_id: 'p1', start_date: '2026-01-01', end_date: '2026-01-31', actual_rate: 40, over_billing_rate: 42,
  rate_diff: -2, is_active: true, remarks: null, created_by: null, created_at: '', updated_by: null, updated_at: '',
  status: 'Active', party_code: 'P1', party_name: 'Firm', party_city: 'Pune', party_gstin: null, ...o,
})

describe('deriveStatus', () => {
  const c = { start_date: '2026-01-10', end_date: '2026-01-20', is_active: true }
  it('covers every state, ends included', () => {
    expect(deriveStatus(c, '2026-01-09')).toBe('Upcoming')
    expect(deriveStatus(c, '2026-01-10')).toBe('Active')
    expect(deriveStatus(c, '2026-01-20')).toBe('Active')
    expect(deriveStatus(c, '2026-01-21')).toBe('Expired')
    expect(deriveStatus({ ...c, is_active: false }, '2026-01-15')).toBe('Inactive')
  })
})

describe('overlap', () => {
  it('treats touching ends as overlapping (inclusive)', () => {
    expect(rangesOverlap('2026-01-01', '2026-01-10', '2026-01-10', '2026-01-20')).toBe(true)
    expect(rangesOverlap('2026-01-01', '2026-01-09', '2026-01-10', '2026-01-20')).toBe(false)
  })
  it('finds a clash for the same firm only', () => {
    const rows = [slab({ id: 'a' }), slab({ id: 'b', party_id: 'p2' })]
    expect(findOverlap(rows, { party_id: 'p1', start_date: '2026-01-31', end_date: '2026-02-10' })?.id).toBe('a')
    expect(findOverlap(rows, { party_id: 'p3', start_date: '2026-01-01', end_date: '2026-01-31' })).toBeUndefined()
  })
  it('skips the slab being edited and switched-off slabs', () => {
    const rows = [slab({ id: 'a' }), slab({ id: 'c', is_active: false, start_date: '2026-02-01', end_date: '2026-02-28' })]
    expect(findOverlap(rows, { party_id: 'p1', start_date: '2026-01-05', end_date: '2026-01-06' }, 'a')).toBeUndefined()
    expect(findOverlap(rows, { party_id: 'p1', start_date: '2026-02-05', end_date: '2026-02-06' })).toBeUndefined()
  })
})

describe('variance and duration', () => {
  it('is Actual minus Over Billing, to 2 decimals', () => {
    expect(calcRateDiff(40, 42)).toBe(-2)
    expect(calcRateDiff(42.5, 40.1)).toBe(2.4)
    expect(calcRateDiff(40, 40)).toBe(0)
  })
  it('counts days inclusively', () => {
    expect(daysInclusive('2026-01-01', '2026-01-30')).toBe(30)
    expect(daysInclusive('2026-01-01', '2026-01-01')).toBe(1)
    expect(daysInclusive('2026-01-02', '2026-01-01')).toBe(0)
    expect(daysInclusive('', '2026-01-01')).toBe(0)
  })
})

describe('validateRateForm', () => {
  const ok = { party_id: 'p', start_date: '2026-01-01', end_date: '2026-01-02', actual_rate: 1, over_billing_rate: 1 }
  it('accepts a good form', () => expect(validateRateForm(ok)).toEqual({}))
  it('rejects empty, zero, negative and NaN rates and a backwards range', () => {
    expect(validateRateForm({ ...ok, actual_rate: null }).actual_rate).toBeDefined()
    expect(validateRateForm({ ...ok, actual_rate: 0 }).actual_rate).toBeDefined()
    expect(validateRateForm({ ...ok, over_billing_rate: -1 }).over_billing_rate).toBeDefined()
    expect(validateRateForm({ ...ok, over_billing_rate: NaN }).over_billing_rate).toBeDefined()
    expect(validateRateForm({ ...ok, end_date: '2025-12-31' }).end_date).toBeDefined()
    expect(validateRateForm({ ...ok, party_id: '' }).party_id).toBeDefined()
  })
})

describe('getEditPolicy', () => {
  const today = '2026-01-15'
  it('upcoming is fully editable', () => {
    expect(getEditPolicy({ start_date: '2026-02-01', end_date: '2026-02-28', is_active: true }, today, null))
      .toEqual({ readOnly: false, lockFirmAndStart: false, minEndDate: null })
  })
  it('expired and switched-off are read-only', () => {
    expect(getEditPolicy({ start_date: '2026-01-01', end_date: '2026-01-10', is_active: true }, today, null).readOnly).toBe(true)
    expect(getEditPolicy({ start_date: '2026-01-01', end_date: '2026-01-31', is_active: false }, today, null).readOnly).toBe(true)
  })
  it('active with bills locks firm and start, and the end cannot pass the latest bill or today', () => {
    const c = { start_date: '2026-01-01', end_date: '2026-01-31', is_active: true }
    expect(getEditPolicy(c, today, { linked_count: 3, latest_bill_date: '2026-01-12' }))
      .toEqual({ readOnly: false, lockFirmAndStart: true, minEndDate: today })
    expect(getEditPolicy(c, today, { linked_count: 0, latest_bill_date: null }).lockFirmAndStart).toBe(false)
  })
})

describe('friendlyRateError', () => {
  it('turns the overlap error into a sentence', () => {
    expect(friendlyRateError({ code: '23P01', message: 'conflicting key value violates exclusion constraint "party_rate_contracts_no_overlap"' }))
      .toMatch(/already has an active rate/)
  })
  it('shows the tagged message from the database', () => {
    expect(friendlyRateError({ message: 'RATE_LOCKED: 2 bill(s) already use this slab.' })).toBe('2 bill(s) already use this slab.')
  })
})
