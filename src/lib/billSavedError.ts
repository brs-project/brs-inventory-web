/**
 * A new bill was saved, but a later step failed: settling it, or reading it back.
 * It must never be treated as "not saved", because adding the bill again would create a duplicate.
 */
export class BillSavedError extends Error {
  readonly billId: string
  /** The number the bill lists show for a bill without its own bill no. */
  readonly reference: string
  /** The payment status the bill has now, or null when it could not be read back. */
  readonly status: string | null
  readonly reason: string

  constructor(billId: string, status: string | null, reason: string) {
    const reference = `BILL-${billId.slice(0, 8).toUpperCase()}`
    super(`${savedTitle(status)} (${reference}). Do not add it again. ${reason}`)
    this.name = 'BillSavedError'
    this.billId = billId
    this.reference = reference
    this.status = status
    this.reason = reason
  }
}

export const savedTitle = (status: string | null): string =>
  status === 'pending' ? 'Bill saved as Pending, not settled' : 'Bill saved, but its status could not be checked'
