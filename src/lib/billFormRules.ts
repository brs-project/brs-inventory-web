import { z } from 'zod'
import { toInvoiceRateOrNull, toRateOrNull } from './agreedRate'

/**
 * The agreed rate on the billing form. Only Admin sees and enters it; for everyone else the field is hidden and the
 * database links the contract rate. So it must be OPTIONAL in the form schema (an empty hidden field used to block Save
 * for managers and accountants without any message). When Admin must enter it is checked at submit: see agreedRateProblem.
 */
const agreedRateSchema = z.preprocess(
  (v) => (v === '' || v == null || (typeof v === 'number' && Number.isNaN(v)) ? undefined : v),
  z
    .number({ error: 'Enter the agreed rate' })
    .positive('Enter an agreed rate above 0')
    .max(1000, 'Rate looks too high. Check it is per kg.')
    .optional()
)

/** Typed as an optional number so the form's value type stays simple; at run time an empty value becomes undefined first. */
export const agreedRateField = agreedRateSchema as unknown as z.ZodOptional<z.ZodNumber>

/**
 * Message to show for the agreed rate, or null when the form may be saved.
 * `mayBeBlank`: a new bill, or an existing one without an agreed rate, may be saved with the field blank. It is stored
 * empty. A bill that has an agreed rate cannot be changed back to blank.
 */
export function agreedRateProblem(isAdmin: boolean, value: unknown, mayBeBlank = false): string | null {
  if (!isAdmin || (mayBeBlank && toRateOrNull(value) === null)) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Enter the agreed rate'
  return value > 0 ? null : 'Enter an agreed rate above 0'
}

/** The agreed rate to send, or undefined to leave it out. Only Admin sends one, and only when one is entered. */
export const agreedRateToSend = (isAdmin: boolean, value: unknown): number | undefined =>
  isAdmin ? (toRateOrNull(value) ?? undefined) : undefined

/** Whether a contract may fill the agreed rate. Never on an existing unrated bill: the Admin must enter it. */
export const mayAutofillAgreedRate = (isAdmin: boolean, editingUnrated: boolean): boolean => isAdmin && !editingUnrated

/** The invoice rate on the form. Like the agreed rate, an empty value gets past the schema and is checked at submit. */
export const invoiceRateField = z.preprocess(
  (v) => (v === '' || v == null || (typeof v === 'number' && Number.isNaN(v)) ? undefined : v),
  z
    .number({ error: 'Enter the invoice rate' })
    .positive('Enter an invoice rate above 0')
    .max(1000, 'Rate looks too high. Check it is per kg.')
    .optional()
) as unknown as z.ZodOptional<z.ZodNumber>

/** `editingMissing`: an existing bill with no invoice rate may be saved with the field still blank. Any other bill needs one. */
export const invoiceRateProblem = (value: unknown, editingMissing: boolean): string | null =>
  toInvoiceRateOrNull(value) !== null || editingMissing ? null : 'Enter the invoice rate'
