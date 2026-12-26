/**
 * Phase 2 Rate Isolation Regression Tests
 *
 * Covers:
 * 1. Route guard access check predicate (mirrors ProtectedRoute.tsx)
 * 2. Admin-only route configs — the five protected paths must block non-admin
 * 3. Sidebar nav item access flags — Party Rates, Reports, Rate Variance are adminOnly
 * 4. Export column isolation — non-admin exports must never carry rate fields
 * 5. BillEntryForm submit logic — non-admin sends no actual_rate; billingService reads and writes are rate-free
 */

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  prepareBillExportRows,
  getBillExcelConfig,
  getBillPDFConfig,
  getBillCSVData,
  getPendingRTGSExcelConfig,
  getPendingRTGSPDFConfig,
} from '@lib/reportConfigs'
import type { BillEntry } from '@types'
import {
  INWARD_AUTOFILL_COLUMNS,
  DISPATCH_AUTOFILL_COLUMNS,
  INWARD_SKIPPED_STATUSES,
  DISPATCH_SKIPPED_STATUSES,
  columnsAreFinancialFree,
  computeAutofillPatch,
  toDispatchSuggestion,
  toInwardSuggestion,
} from '@lib/partyAutofill'

// ---------------------------------------------------------------------------
// 1. Route guard predicate (mirrors ProtectedRoute.tsx lines 43-45)
// ---------------------------------------------------------------------------

function isAllowed(allowedRoles: string[], userRole: string | null | undefined): boolean {
  if (!allowedRoles || allowedRoles.length === 0) return true
  const norm = (userRole || '').toLowerCase()
  return allowedRoles.some((r) => r.toLowerCase() === norm)
}

const ADMIN_ONLY_ROUTES: Record<string, string[]> = {
  '/master/party-rates': ['admin'],
  '/reports/rate-diff-qty': ['admin'],
  '/reports/rate-difference': ['admin'],
  '/reports/sauda': ['admin'],
  '/reports/item-wise-sauda': ['admin'],
}

const NON_ADMIN_ROLES = ['manager', 'accountant', 'auditor', 'operator', 'viewer']

describe('Route guard — admin-only paths', () => {
  it('grants admin access to all five admin-only routes', () => {
    for (const [path, roles] of Object.entries(ADMIN_ONLY_ROUTES)) {
      expect(isAllowed(roles, 'admin'), path).toBe(true)
    }
  })

  it('blocks every non-admin role from all five admin-only routes', () => {
    for (const [path, roles] of Object.entries(ADMIN_ONLY_ROUTES)) {
      for (const role of NON_ADMIN_ROLES) {
        expect(isAllowed(roles, role), `${role} @ ${path}`).toBe(false)
      }
    }
  })

  it('is case-insensitive on the user role', () => {
    expect(isAllowed(['admin'], 'Admin')).toBe(true)
    expect(isAllowed(['admin'], 'ADMIN')).toBe(true)
    expect(isAllowed(['admin'], 'Manager')).toBe(false)
  })

  it('handles null / undefined role', () => {
    expect(isAllowed(['admin'], null)).toBe(false)
    expect(isAllowed(['admin'], undefined)).toBe(false)
    expect(isAllowed(['admin'], '')).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// 2. Sidebar nav item access flags (mirrors Sidebar.tsx NAV_GROUPS config)
// ---------------------------------------------------------------------------

interface NavItem {
  label: string
  adminOnly?: boolean
  moneyOnly?: boolean
}

// These are the Phase 2-modified items. moneyOnly was replaced by adminOnly.
const CHANGED_NAV_ITEMS: NavItem[] = [
  { label: 'Party Rates', adminOnly: true },
  { label: 'Reports', adminOnly: true },
  { label: 'Rate Variance', adminOnly: true },
]

function sidebarVisible(item: NavItem, role: string): boolean {
  if (item.adminOnly) return role === 'admin'
  return true
}

describe('Sidebar nav — admin-only items', () => {
  it('shows Party Rates, Reports, and Rate Variance only to admin', () => {
    for (const item of CHANGED_NAV_ITEMS) {
      expect(sidebarVisible(item, 'admin'), item.label).toBe(true)
    }
  })

  it('hides those items from every non-admin role', () => {
    for (const item of CHANGED_NAV_ITEMS) {
      for (const role of NON_ADMIN_ROLES) {
        expect(sidebarVisible(item, role), `${role} sees ${item.label}`).toBe(false)
      }
    }
  })

  it('none of the three items still have moneyOnly set', () => {
    for (const item of CHANGED_NAV_ITEMS) {
      expect(item.moneyOnly, item.label).toBeFalsy()
    }
  })
})

// ---------------------------------------------------------------------------
// 3. Export column isolation — test fixtures
// ---------------------------------------------------------------------------

const makeBill = (overrides: Partial<BillEntry> = {}): BillEntry => ({
  id: 'b1',
  bill_date: '2026-12-01',
  party_id: 'p1',
  party_code: 'C-001',
  quality_id: 'q1',
  lorry_number: 'MH12AB1234',
  quantity_mt: 10,
  quantity_kg: 10000,
  bill_rate: 38,
  actual_rate: 40,
  rate_difference: 2,
  rtgs_amount: 20000,
  payment_status: 'pending',
  billing_type: 'under',
  created_by: 'user1',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  parties: { id: 'p1', party_code: 'C-001', party_name: 'Test Firm', party_city: 'Pune', is_active: true } as any,
  qualities: { id: 'q1', quality_name: 'HMS', quality_code: 'HMS', category: 'Scrap', is_active: true } as any,
  ...overrides,
})

// ---------------------------------------------------------------------------
// 4a. prepareBillExportRows — rate fields excluded for non-admin
// ---------------------------------------------------------------------------

describe('prepareBillExportRows', () => {
  const bill = makeBill()

  it('non-admin rows do NOT contain actual_rate, rate_difference, or rtgs_amount', () => {
    const rows = prepareBillExportRows([bill], false)
    expect(rows).toHaveLength(1)
    const row = rows[0] as Record<string, unknown>
    expect('actual_rate' in row).toBe(false)
    expect('rate_difference' in row).toBe(false)
    expect('rtgs_amount' in row).toBe(false)
  })

  it('admin rows DO contain all three rate fields', () => {
    const rows = prepareBillExportRows([bill], true)
    const row = rows[0] as Record<string, unknown>
    expect(row.actual_rate).toBe(40)
    expect(row.rate_difference).toBe(2)
    expect(row.rtgs_amount).toBe(20000)
  })

  it('both admin and non-admin rows always include bill_rate', () => {
    expect((prepareBillExportRows([bill], false)[0] as any).bill_rate).toBe(38)
    expect((prepareBillExportRows([bill], true)[0] as any).bill_rate).toBe(38)
  })
})

// ---------------------------------------------------------------------------
// 4b. getBillExcelConfig — rate headers, summary and totalsRow excluded
// ---------------------------------------------------------------------------

describe('getBillExcelConfig', () => {
  const bill = makeBill()
  const rateKeys = ['actual_rate', 'rate_difference', 'rtgs_amount']

  it('non-admin config has no rate headers', () => {
    const cfg = getBillExcelConfig([bill], undefined, undefined, false)
    const headerKeys = cfg.headers.map((h) => h.key)
    for (const k of rateKeys) {
      expect(headerKeys).not.toContain(k)
    }
  })

  it('admin config includes all three rate headers', () => {
    const cfg = getBillExcelConfig([bill], undefined, undefined, true)
    const headerKeys = cfg.headers.map((h) => h.key)
    for (const k of rateKeys) {
      expect(headerKeys).toContain(k)
    }
  })

  it('non-admin totalsRow has no rtgs_amount', () => {
    const cfg = getBillExcelConfig([bill], undefined, undefined, false)
    expect('rtgs_amount' in (cfg.totalsRow ?? {})).toBe(false)
  })

  it('admin totalsRow includes rtgs_amount', () => {
    const cfg = getBillExcelConfig([bill], undefined, undefined, true)
    expect('rtgs_amount' in (cfg.totalsRow ?? {})).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// 4c. getBillPDFConfig — rate columns excluded
// ---------------------------------------------------------------------------

describe('getBillPDFConfig', () => {
  const bill = makeBill()
  const rateDataKeys = ['actual_rate', 'rate_difference', 'rtgs_amount']

  it('non-admin config has no rate columns', () => {
    const cfg = getBillPDFConfig([bill], undefined, undefined, false)
    const dataKeys = cfg.columns.map((c) => c.dataKey)
    for (const k of rateDataKeys) {
      expect(dataKeys).not.toContain(k)
    }
  })

  it('admin config includes all three rate columns', () => {
    const cfg = getBillPDFConfig([bill], undefined, undefined, true)
    const dataKeys = cfg.columns.map((c) => c.dataKey)
    for (const k of rateDataKeys) {
      expect(dataKeys).toContain(k)
    }
  })
})

// ---------------------------------------------------------------------------
// 4d. getBillCSVData — rate headers excluded
// ---------------------------------------------------------------------------

describe('getBillCSVData', () => {
  const bill = makeBill()
  const rateKeys = ['actual_rate', 'rate_difference', 'rtgs_amount']

  it('non-admin CSV has no rate header keys', () => {
    const { headers } = getBillCSVData([bill], false)
    const keys = headers.map((h) => h.key)
    for (const k of rateKeys) {
      expect(keys).not.toContain(k)
    }
  })

  it('admin CSV includes all three rate header keys', () => {
    const { headers } = getBillCSVData([bill], true)
    const keys = headers.map((h) => h.key)
    for (const k of rateKeys) {
      expect(keys).toContain(k)
    }
  })
})

// ---------------------------------------------------------------------------
// 4e. getPendingRTGSExcelConfig — rate headers excluded
// ---------------------------------------------------------------------------

describe('getPendingRTGSExcelConfig', () => {
  const bill = makeBill({ payment_status: 'pending' })
  const rateKeys = ['actual_rate', 'rate_difference', 'rtgs_amount']

  it('non-admin config has no rate headers', () => {
    const cfg = getPendingRTGSExcelConfig([bill], false)
    const keys = cfg.headers.map((h) => h.key)
    for (const k of rateKeys) {
      expect(keys).not.toContain(k)
    }
  })

  it('admin config includes all three rate headers', () => {
    const cfg = getPendingRTGSExcelConfig([bill], true)
    const keys = cfg.headers.map((h) => h.key)
    for (const k of rateKeys) {
      expect(keys).toContain(k)
    }
  })
})

// ---------------------------------------------------------------------------
// 4f. getPendingRTGSPDFConfig — rate columns excluded
//     (this config uses rate_difference + rtgs_amount only, not actual_rate)
// ---------------------------------------------------------------------------

describe('getPendingRTGSPDFConfig', () => {
  const bill = makeBill({ payment_status: 'pending' })
  const rateDataKeys = ['rate_difference', 'rtgs_amount']

  it('non-admin config has no rate columns', () => {
    const cfg = getPendingRTGSPDFConfig([bill], false)
    const keys = cfg.columns.map((c) => c.dataKey)
    for (const k of rateDataKeys) {
      expect(keys).not.toContain(k)
    }
  })

  it('admin config includes rate_difference and rtgs_amount columns', () => {
    const cfg = getPendingRTGSPDFConfig([bill], true)
    const keys = cfg.columns.map((c) => c.dataKey)
    for (const k of rateDataKeys) {
      expect(keys).toContain(k)
    }
  })
})

// ---------------------------------------------------------------------------
// 5. BillEntryForm submit logic — non-admin sends actual_rate = bill_rate
// ---------------------------------------------------------------------------

interface FormValues {
  bill_rate: number
  actual_rate: number
}

/** Mirrors the onSubmit transformation in BillEntryForm.tsx: only Admin sends an agreed rate. */
function buildSubmitPayload(values: FormValues, isAdmin: boolean) {
  return { ...values, actual_rate: isAdmin ? values.actual_rate : undefined }
}

describe('BillEntryForm submit — rate isolation', () => {
  it('non-admin submit sends no actual_rate at all (the database links the contract rate)', () => {
    const payload = buildSubmitPayload({ bill_rate: 38, actual_rate: 42 }, false)
    expect(payload.actual_rate).toBeUndefined()
    expect(payload.bill_rate).toBe(38)
  })

  it('admin submit preserves the actual_rate value as entered', () => {
    const payload = buildSubmitPayload({ bill_rate: 38, actual_rate: 42 }, true)
    expect(payload.actual_rate).toBe(42)
  })
})

describe('billingService — rate-free reads and writes for non-admin', () => {
  const src = readFileSync(resolve(__dirname, '../services/billingService.ts'), 'utf8')

  it('the non-admin column list never names a rate or amount derived from the agreed rate', () => {
    const list = /const RATE_FREE_COLUMNS =\s*'([^']+)'/.exec(src)?.[1] ?? ''
    expect(list.length).toBeGreaterThan(0)
    for (const bad of ['actual_rate', 'rate_diff', 'rtgs_amount', 'billing_type', 'contract', 'rate_source']) {
      expect(list).not.toContain(bad)
    }
    expect(list).toContain('bill_rate')
  })

  it('no write path asks for every column with select(*) outside the Admin helper', () => {
    expect(src.match(/\.select\('\*/g) ?? []).toHaveLength(0)
  })

  it('billing roles settle through the settle_bill RPC, never by reading actual_rate', () => {
    expect(src).toContain("callRpc('settle_bill'")
  })
})

// ---------------------------------------------------------------------------
// 6. Party auto-fill: physical fields only, never overwrites typing
// ---------------------------------------------------------------------------

describe('party auto-fill queries', () => {
  it('request no rate, amount or contract column', () => {
    expect(columnsAreFinancialFree(INWARD_AUTOFILL_COLUMNS)).toBe(true)
    expect(columnsAreFinancialFree(DISPATCH_AUTOFILL_COLUMNS)).toBe(true)
    expect(INWARD_AUTOFILL_COLUMNS).not.toContain('*')
    expect(DISPATCH_AUTOFILL_COLUMNS).not.toContain('*')
  })

  it('the guard itself catches money columns', () => {
    expect(columnsAreFinancialFree('quality_grade_id, actual_rate')).toBe(false)
    expect(columnsAreFinancialFree('contract_id')).toBe(false)
  })

  it('skip drafts and cancelled rows', () => {
    expect(INWARD_SKIPPED_STATUSES).toContain('Draft')
    expect(DISPATCH_SKIPPED_STATUSES).toEqual(expect.arrayContaining(['draft', 'cancelled']))
  })
})

describe('toInwardSuggestion', () => {
  it('leaves a NULL bill type unset', () => {
    const s = toInwardSuggestion({ quality_grade_id: 'g1', bill_type: null, bill_to: 'Godown', bill_to_target: 'Bay 1', transporter_id: 't1' })
    expect('billType' in s).toBe(false)
    expect(s.qualityGradeId).toBe('g1')
    expect(s.targetYardLot).toBe('Bay 1')
    expect(s.transporterId).toBe('t1')
  })
  it('keeps NC and C', () => {
    expect(toInwardSuggestion({ quality_grade_id: null, bill_type: 'NC', bill_to: null, bill_to_target: null, transporter_id: null }).billType).toBe('NC')
    expect(toInwardSuggestion({ quality_grade_id: null, bill_type: 'C', bill_to: null, bill_to_target: null, transporter_id: null }).billType).toBe('C')
  })
  it('does not carry a ship-to address into the godown bay', () => {
    const s = toInwardSuggestion({ quality_grade_id: null, bill_type: null, bill_to: 'Ship to', bill_to_target: '12 Some Road, Pune', transporter_id: null })
    expect(s.targetYardLot).toBeUndefined()
    expect(s.billTo).toBe('Ship to')
  })
  it('returns nothing for a party with no history', () => {
    expect(toInwardSuggestion(null)).toEqual({})
    expect(toDispatchSuggestion(undefined)).toEqual({})
  })
  it('dispatch carries grade and transporter only', () => {
    expect(toDispatchSuggestion({ quality_grade_id: 'g1', transporter_id: 't1' })).toEqual({ qualityGradeId: 'g1', transporterId: 't1' })
  })
})

describe('computeAutofillPatch', () => {
  type F = { grade: string; billType: string; transporter: string }
  const defaults: Partial<F> = { grade: '', billType: 'C', transporter: '' }

  it('fills fields still at their starting value', () => {
    const patch = computeAutofillPatch<F>({ grade: '', billType: 'C', transporter: '' }, { grade: 'g1', billType: 'NC', transporter: 'T' }, new Set(), {}, defaults)
    expect(patch).toEqual({ grade: 'g1', billType: 'NC', transporter: 'T' })
  })
  it('never overwrites a field the user touched', () => {
    const patch = computeAutofillPatch<F>({ grade: 'typed', billType: 'C', transporter: '' }, { grade: 'g1', transporter: 'T' }, new Set<keyof F>(['grade']), {}, defaults)
    expect(patch).toEqual({ transporter: 'T' })
  })
  it('never overwrites a non-default value it did not put there (for example a vehicle-set transporter)', () => {
    const patch = computeAutofillPatch<F>({ grade: '', billType: 'C', transporter: 'From lorry' }, { transporter: 'T' }, new Set(), {}, defaults)
    expect(patch).toEqual({})
  })
  it('updates a value an earlier auto-fill set when the party changes', () => {
    const patch = computeAutofillPatch<F>({ grade: 'g1', billType: 'C', transporter: '' }, { grade: 'g2' }, new Set(), { grade: 'g1' }, defaults)
    expect(patch).toEqual({ grade: 'g2' })
  })
  it('pre-fills nothing when there is no suggestion', () => {
    expect(computeAutofillPatch<F>({ grade: '', billType: 'C', transporter: '' }, {}, new Set(), {}, defaults)).toEqual({})
  })
})

// ── 7. Inward Bill rate: billing tier only, never the admin-only rate fields ─────────────────────

describe('Inward Bill rate — role gate, unit, isolation', () => {
  const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8')
  const quickForm = src('components/inventory/inward/InwardQuickForm.tsx')
  const workflow = src('components/inventory/inward/InwardWeighbridgeWorkflow.tsx')
  const service = src('services/inventoryService.ts')
  const adminOnlyKeys = ['actual_rate', 'rate_diff', 'rtgs_amount', 'contract_id', 'rate_source']

  it('Operator, Viewer and Auditor payloads carry no bill rate, even when a value was typed', async () => {
    const { inwardBillRatePayload } = await import('../lib/billRate')
    for (const role of ['operator', 'viewer', 'auditor', undefined, null, '']) {
      expect(inwardBillRatePayload(role, 42, '₹/kg')).toBeNull()
    }
  })

  it('Admin and Manager payloads carry the bill rate in ₹ per kg', async () => {
    const { inwardBillRatePayload } = await import('../lib/billRate')
    expect(inwardBillRatePayload('manager', 42.5, '₹/kg')).toBe(42.5)
    expect(inwardBillRatePayload('Admin', 42.5, '₹/kg')).toBe(42.5)
    expect(inwardBillRatePayload('manager', '', '₹/kg')).toBeNull()
  })

  it('follows the rate unit from Settings: ₹/MT input is stored per kg', async () => {
    const { billRateToPerKg, billRateLabel } = await import('../lib/billRate')
    expect(billRateToPerKg(42500, '₹/MT')).toBe(42.5)
    expect(billRateToPerKg(42.5, '₹/kg')).toBe(42.5)
    expect(billRateToPerKg(-1, '₹/kg')).toBeNull()
    expect(billRateToPerKg('', '₹/MT')).toBeNull()
    expect(billRateLabel('₹/MT')).toBe('Bill rate (₹/MT)')
  })

  it('the Inward form never names an admin-only rate field', () => {
    for (const k of adminOnlyKeys) expect(quickForm).not.toContain(k)
  })

  it('the Inward save flow names no admin-only field except the Admin-gated contract lookup', () => {
    for (const k of ['rate_diff', 'rtgs_amount', 'contract_id', 'rate_source']) expect(workflow).not.toContain(k)
    // actual_rate appears only as the contract result, read behind the Admin gate.
    expect(workflow.match(/actual_rate/g)).toHaveLength(1)
    expect(workflow).toContain('showAgreedRate ? formData.partyId')
    expect(workflow).not.toMatch(/actual_rate\s*:/)
  })

  it('the Bill rate field is gated on the billing permission and sent through the role-checked helper', () => {
    expect(workflow).toContain('canEnterBillRate(user?.role)')
    expect(workflow).toContain('bill_rate: inwardBillRatePayload(user?.role, formData.billRate, rateUnit)')
    expect(quickForm).toContain('{showBillRate && (')
  })

  it('without a bill rate the bill row keeps bill_rate 0, and the service sends no admin-only field of its own', () => {
    expect(service).toContain('payload.bill_rate != null && payload.bill_rate >= 0 ? payload.bill_rate : 0')
    const insert = service.slice(service.indexOf("from('bill_settlements').insert({"), service.indexOf("from('bill_settlements').insert({") + 600)
    for (const k of ['rate_diff', 'rtgs_amount', 'contract_id', 'rate_source']) expect(insert).not.toContain(k)
  })

  it('a bill row from a non-Admin Inward save has no actual_rate key at all; bill_rate stays 0 (NOT NULL)', () => {
    const start = service.indexOf("from('bill_settlements').insert({")
    const insert = service.slice(start, start + 900)
    // actual_rate is only ever added by the spread that needs a positive agreed rate (Admin only).
    expect(insert).toContain('...(saudaKgRate > 0 ? { actual_rate: saudaKgRate } : {})')
    expect(insert).not.toMatch(/^\s*actual_rate\s*:/m)
    expect(insert).not.toContain('actual_rate: 0')
    expect(insert).toContain('payload.bill_rate >= 0 ? payload.bill_rate : 0')
    // The workflow gives non-Admin sessions an empty agreed rate, so the spread adds nothing.
    expect(workflow).toContain("saudaRatePerMt: showAgreedRate ? formData.saudaRatePerMt : ''")
    // Mirror of the service rule: no rate, or a rate of 0, leaves actual_rate out.
    const rowKeys = (sauda: number | '') => {
      const kg = sauda ? Number(sauda) / 1000 : 0
      return Object.keys({ bill_rate: 0, ...(kg > 0 ? { actual_rate: kg } : {}) })
    }
    expect(rowKeys('')).toEqual(['bill_rate'])
    expect(rowKeys(0)).toEqual(['bill_rate'])
    expect(rowKeys(42500)).toEqual(['bill_rate', 'actual_rate'])
  })

  it('a failed bill row is shown to the user, not only logged', () => {
    expect(service).toContain('billRowFailed = true')
    expect(workflow).toContain('createdTxn.billRowFailed')
    expect(workflow).toContain('toast.warning(BILL_ROW_FAILED_MESSAGE')
  })

  it('the printed slip carries no bill rate', () => {
    expect(src('components/inventory/inward/PrintableWeighbridgeSlip.tsx').toLowerCase()).not.toContain('bill rate')
    expect(src('components/inventory/inward/PrintableWeighbridgeSlip.tsx')).not.toContain('billRate')
  })
})
