/**
 * Copy and rules for the Inward "Type of bill" and "Bill to" fields.
 * Type of bill is NC (without bill), C (bill) or not set. Not set is stored as NULL and is never guessed or defaulted.
 */
export type BillTypeValue = 'NC' | 'C'

/** A new entry starts with no bill type chosen. */
export const INITIAL_BILL_TYPE: BillTypeValue | null = null

export const BILL_TYPE_LABEL = 'Type of bill'
export const BILL_TYPE_HELP = 'NC – Without bill · C – Bill.'
export const NOT_SET = 'Not set'

/** Text for a saved or printed bill type. */
export function billTypeText(v: BillTypeValue | null | undefined): string {
  return v === 'NC' || v === 'C' ? v : NOT_SET
}

export const BILL_TO_LABEL = 'Bill to'
export const BILL_TO_HELP = 'Ship to – A consignee’s address · Godown – Our own godown.'

export const TRANSPORTER_LABEL = 'Transporter'
export const CHALLAN_LABEL = 'Challan No.'
