import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  BILL_TO_HELP,
  BILL_TYPE_HELP,
  CHALLAN_LABEL,
  INITIAL_BILL_TYPE,
  NOT_SET,
  TRANSPORTER_LABEL,
  billTypeText,
} from './inwardBillFields'

const read = (p: string) => readFileSync(p, 'utf8')
const form = read('src/components/inventory/inward/InwardQuickForm.tsx')
const workflow = read('src/components/inventory/inward/InwardWeighbridgeWorkflow.tsx')
const addDispatch = read('src/pages/dispatch/AddDispatch.tsx')
const editDispatch = read('src/components/dispatch/DispatchEntryForm.tsx')

describe('Type of bill', () => {
  it('has the confirmed helper text', () => {
    expect(BILL_TYPE_HELP).toBe('NC – Without bill · C – Bill.')
  })
  it('starts unset: no default NC or C', () => {
    expect(INITIAL_BILL_TYPE).toBeNull()
    expect(workflow).not.toMatch(/billType:\s*'(NC|C)'/)
    expect(workflow.match(/billType: INITIAL_BILL_TYPE/g)).toHaveLength(2) // the empty form and the auto-fill default
  })
  it('shows NULL, undefined and anything unknown as Not set; never guesses', () => {
    expect(billTypeText(null)).toBe('Not set')
    expect(billTypeText(undefined)).toBe('Not set')
    expect(billTypeText('X' as never)).toBe('Not set')
    expect(NOT_SET).toBe('Not set')
    expect(billTypeText('NC')).toBe('NC')
    expect(billTypeText('C')).toBe('C')
  })
  it('an unset type is not sent as a value, so the database keeps NULL', () => {
    expect(workflow).toContain('bill_type: formData.billType ?? undefined')
  })
})

describe('Bill to', () => {
  it('keeps the existing option labels and adds helper text built from them', () => {
    expect(form).toContain("options={['Ship to', 'Godown']}")
    expect(BILL_TO_HELP).toContain('Ship to')
    expect(BILL_TO_HELP).toContain('Godown')
  })
})

describe('labels are real labels', () => {
  it('Transporter and Challan No. stay two fields, each with its own label tied to its control', () => {
    expect(TRANSPORTER_LABEL).toBe('Transporter')
    expect(CHALLAN_LABEL).toBe('Challan No.')
    expect(form).toContain('htmlFor="inward-transporter"')
    expect(form).toContain('id="inward-transporter"')
    expect(form).toContain('htmlFor="inward-challan-no"')
    expect(form).toContain('id="inward-challan-no"')
    expect(form).toContain("onChange('transporterName'")
    expect(form).toContain("onChange('supplierChallanNo'")
  })
  it('the two radio groups are named with aria-labelledby, not an unconnected label', () => {
    expect(form).toContain('labelId="inward-bill-type-label"')
    expect(form).toContain('labelledBy="inward-bill-type-label"')
    expect(form).toContain('labelId="inward-bill-to-label"')
    expect(form).toContain('labelledBy="inward-bill-to-label"')
  })
  it('both Dispatch forms tie the Transporter label to its control', () => {
    expect(addDispatch).toContain('htmlFor="dispatch-transporter"')
    expect(addDispatch).toContain('id="dispatch-transporter"')
    expect(editDispatch).toContain('htmlFor="dispatch-transporter"')
    expect(editDispatch).toContain('id="dispatch-transporter"')
  })
})
