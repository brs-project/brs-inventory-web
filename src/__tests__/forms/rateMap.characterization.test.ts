/**
 * Phase 1 characterization (no source changes): the RATE MAP, the bill-number map, the rate-unit fallbacks,
 * the saudaRatePerMt -> actual_rate conversion and the golden variance cases. Records today's behaviour.
 * Basic rate is recorded as OTHER - owner decision pending (not moved, renamed or reclassified).
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { calculateBillEntry } from '../../lib/billCalculations'
import { VARIANCE_LABEL } from '../../lib/rateVariance'
import { canEditBilling, canSeeMoney, WEIGHT_ROLES } from '../../lib/permissions'
import { canEnterBillRate } from '../../lib/billRate'
import { expectNoNetwork } from '../../test/net'

afterAll(() => expectNoNetwork(expect as never))

const ROOT = resolve(__dirname, '../../..')
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8')
const ROLES = ['admin', 'manager', 'accountant', 'auditor', 'operator', 'viewer'] as const
const who = (pred: (r: string) => boolean) => ROLES.filter(pred)
const QUICK = read('src/components/inventory/inward/InwardQuickForm.tsx')
const ADMIN_LABELS = read('src/lib/adminFieldLabels.ts')
const FLOW = read('src/components/inventory/inward/InwardWeighbridgeWorkflow.tsx')
const SERVICE = read('src/services/inventoryService.ts')
const BILLING = read('src/components/billing/BillEntryForm.tsx')

describe('RATE MAP: who sees each rate field on Inward add (from the real predicates)', () => {
  it('Invoice rate (today labelled "Bill rate"): state billRate -> bill_rate -> bill_settlements.bill_rate', () => {
    expect(who(canEnterBillRate)).toEqual(['admin', 'manager', 'accountant'])
    expect(who(canEditBilling)).toEqual(['admin', 'manager', 'accountant'])
    expect(QUICK).toContain("onChange('billRate'")
    expect(FLOW).toContain('bill_rate: inwardBillRatePayload(user?.role, formData.billRate, rateUnit)')
    expect(SERVICE).toMatch(/bill_rate: payload\.bill_rate != null/)
    // Only admin, manager and operator can open the Inward add page at all.
    expect([...WEIGHT_ROLES].sort()).toEqual(['admin', 'manager', 'operator'])
  })
  it('Basic rate (OTHER - owner decision pending): state basicRatePerKg -> basic_rate_per_kg -> inventory_transaction_rates.basic_rate_per_kg', () => {
    expect(who(canSeeMoney)).toEqual(['admin', 'manager', 'accountant', 'auditor'])
    expect(QUICK).toContain("onChange('basicRatePerKg'")
    expect(FLOW).toContain('basic_rate_per_kg: showBasicRate')
    expect(SERVICE).toContain(".from('inventory_transaction_rates')")
    expect(QUICK).toContain('label="Basic rate (₹/kg)"')
    expect(QUICK).toContain('Base price before any bill adjustment.')
    // Not auto-filled from a contract, not part of any variance calculation.
    expect(FLOW).not.toMatch(/basicRatePerKg:\s*contractRate/)
  })
  it('Agreed rate (ACTUAL): state saudaRatePerMt -> payload saudaRatePerMt -> bill_settlements.actual_rate; Admin only; auto-filled from a contract, Admin can overwrite', () => {
    expect(FLOW).toContain('const showAgreedRate = isAdmin')
    expect(FLOW).toContain("saudaRatePerMt: showAgreedRate ? formData.saudaRatePerMt : ''")
    expect(ADMIN_LABELS).toContain("AGREED_RATE_LABEL = 'Agreed rate (₹/kg)'")
    expect(FLOW).toContain('f.saudaRatePerMt === \'\' || f.saudaRatePerMt === autoRate.current ? { ...f, saudaRatePerMt: perMt } : f')
    expect(SERVICE).toContain('...(saudaKgRate > 0 ? { actual_rate: saudaKgRate } : {})')
  })
  it('Tab and Enter numbers (data-seq) of the rate fields', () => {
    expect(QUICK).toContain('const billRateSeq = showBillRate ? 11 : 0')
    expect(QUICK).toContain('const basicSeq = 10 + (showBillRate ? 1 : 0) + 1')
    expect(QUICK).toContain('const agreedSeq = basicSeq + (showRate ? 1 : 0)')
  })
  it('the Billing form also uses the word "Agreed rate" for actual_rate and "Invoice rate" for bill_rate', () => {
    expect(BILLING).toContain('>Agreed rate (₹/kg)</label>')
    expect(BILLING).toContain('>Invoice rate (₹/kg)</label>')
    expect(BILLING).toContain('actual_rate: agreedRateToSend(isAdmin, data.actual_rate)') // the helper sends nothing unless Admin
  })
  it('Dispatch add and edit have no rate field of any kind', () => {
    for (const f of ['src/pages/dispatch/AddDispatch.tsx', 'src/components/dispatch/DispatchEntryForm.tsx']) {
      expect(read(f)).not.toMatch(/bill_rate|actual_rate|basic_rate|sauda|rate_diff|rtgs/i)
    }
  })
})

describe('Bill-number map, keyed by COLUMN', () => {
  const add = read('src/pages/dispatch/AddDispatch.tsx')
  const edit = read('src/components/dispatch/DispatchEntryForm.tsx')
  const svc = read('src/services/dispatchService.ts')
  it('Dispatch add: visible "Dispatch bill no." (outwardBillNo) writes dispatch_records.outward_bill_no; purchase_bill_no is a generated PB-xxxx', () => {
    expect(add).toContain('outward_bill_no: form.outwardBillNo.trim() || newBillNo()')
    expect(add).toContain('purchase_bill_no: `PB-${Date.now().toString().slice(-4)}`')
  })
  it('Dispatch edit: Purchase ref. (billNumber) -> purchase_bill_no; Dispatch bill no. (dispatchBillNumber) -> outward_bill_no', () => {
    expect(edit).toContain('bill_number: billNumber.trim()')
    expect(edit).toContain('dispatch_bill_number: dispatchBillNumber.trim() || nextSuggestedDB')
    expect(svc).toContain("formData.purchaseBillNo ?? formData.purchase_bill_no ?? formData.bill_number")
    expect(svc).toContain('formData.outwardBillNo || formData.outward_bill_no || formData.dispatch_bill_number')
  })
  it('Inward add: Challan No. (supplierChallanNo) is not stored; slip number -> inventory_transactions.invoice_no', () => {
    expect(FLOW).toContain('invoice_no: formData.slipNumber')
    expect(FLOW).toContain('supplierChallanNo: formData.supplierChallanNo || undefined')
    expect(SERVICE).not.toMatch(/challan/i)
  })
  it('generated types require purchase_bill_no on insert (the likely reason for the PB-xxxx placeholder)', () => {
    const types = read('src/services/supabaseClient.ts')
    expect(types).toMatch(/purchase_bill_no: string\s/)
  })
})

describe('Rate unit: CURRENT fallbacks (recorded, not changed in Phase 1)', () => {
  it('the hook, the settings service and the Inward form each hardcode ₹/kg', () => {
    expect(read('src/hooks/usePartyRates.ts')).toContain("return data?.rate_unit ?? '₹/kg'")
    const settings = read('src/services/appSettingsService.ts')
    expect(settings).toContain("rate_unit: '₹/kg',")
    expect(settings.match(/rate_unit: data\.rate_unit \|\| '₹\/kg'/g)).toHaveLength(2)
    expect(QUICK).toContain("rateUnit = '₹/kg',")
    expect(QUICK).toContain('label="Basic rate (₹/kg)"')
    expect(ADMIN_LABELS).toContain("AGREED_RATE_LABEL = 'Agreed rate (₹/kg)'")
  })
  it('components that call the unit hook or take it as a prop', () => {
    const users = ['src/components/inventory/inward/InwardWeighbridgeWorkflow.tsx', 'src/components/inventory/inward/InwardQuickForm.tsx']
    for (const f of users) expect(read(f)).toMatch(/useRateUnit|rateUnit/)
  })
})

describe('saudaRatePerMt -> actual_rate conversion', () => {
  it('stored per kg: the service divides the per-MT state value by 1000', () => {
    expect(SERVICE).toContain('? Number(payload.saudaRatePerMt) / 1000')
  })
  it('the Agreed rate box shows per kg (state / 1000) and writes per-MT state (kg x 1000)', () => {
    expect(QUICK).toContain('Math.round(Number(values.saudaRatePerMt)) / 1000')
    expect(QUICK).toContain("onChange('saudaRatePerMt', kg === '' ? '' : Math.round(Number(kg) * 100000) / 100)")
  })
  it('a contract rate is turned into per-MT state using the unit setting: x1 for ₹/MT, x1000 otherwise', () => {
    expect(FLOW).toContain("contractRate.actual_rate * (rateUnit === '₹/MT' ? 1 : 1000)")
  })
})

describe('Golden variance cases (rate_diff = actual - invoice; negative = over-billed)', () => {
  const label = (t: 'over' | 'under' | 'exact') => VARIANCE_LABEL[{ over: 'OVER', under: 'UNDER', exact: 'MATCHED' }[t] as 'OVER']
  it('per kg: actual 40, invoice 42, 4.000 MT = -8,000.00 Over-billed', () => {
    const r = calculateBillEntry(4, 42, 40)
    expect(r.rtgs_amount).toBe(-8000)
    expect(label(r.billing_type)).toBe('Over-billed')
  })
  it('per MT: actual 44,500, invoice 44,000, 4.000 MT = +2,000.00 Under-billed (stored per kg: 44.5 vs 44)', () => {
    const r = calculateBillEntry(4, 44000 / 1000, 44500 / 1000)
    expect(r.rtgs_amount).toBe(2000)
    expect(label(r.billing_type)).toBe('Under-billed')
  })
  it('per kg: actual 42, invoice 40, 2.500 MT = +5,000.00 Under-billed', () => {
    const r = calculateBillEntry(2.5, 40, 42)
    expect(r.rtgs_amount).toBe(5000)
    expect(label(r.billing_type)).toBe('Under-billed')
  })
  it('equal rates = 0.00 Matched', () => {
    const r = calculateBillEntry(4, 40, 40)
    expect(Math.abs(r.rtgs_amount)).toBe(0)
    expect(label(r.billing_type)).toBe('Matched')
  })
})

describe('Cleanup script placement (Phase 0 fact, kept as a guard)', () => {
  it('sits in supabase/drafts, outside the migrations folder; no CLI config and no CI step applies it', () => {
    expect(existsSync(resolve(ROOT, 'supabase/drafts/zzseed_cleanup_by_id.sql'))).toBe(true)
    expect(existsSync(resolve(ROOT, 'supabase/migrations/zzseed_cleanup_by_id.sql'))).toBe(false)
    expect(existsSync(resolve(ROOT, 'supabase/config.toml'))).toBe(false)
    expect(read('.github/workflows/deploy.yml')).not.toMatch(/supabase (db|migration)|db push|psql|drafts/i)
  })
})
