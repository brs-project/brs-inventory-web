/** The database's own words (inward_slip_number in 20261231070000). */
const SLIP_USED = 'This slip number was already used'

/** Rules whose own message is database wording. The other rules already answer in plain words. */
const PLAIN: Record<string, string> = {
  inventory_transactions_inward_weight_check: 'The weight must be more than 0.',
  trip_freight_dispatch_id_fkey: 'This dispatch has freight recorded, so it cannot be deleted.',
  bill_tickets_dispatch_id_fkey: 'This dispatch has a bill, so it cannot be deleted.',
}

/** The plain reason for a refusal, or undefined when the database's own words are all there is. */
export const plainReason = (message: string): string | undefined => Object.entries(PLAIN).find(([rule]) => message.includes(`"${rule}"`))?.[1]

/** The client returns a refusal as a plain object. As a real Error its message reaches the person, and the code is kept. */
export const databaseError = (error: { message: string; code?: string }): Error =>
  Object.assign(new Error(error.message), error, { message: plainReason(error.message) ?? error.message })

/** Another entry has this slip number. Nothing of ours was saved. */
export const isSlipNumberTaken = (error: unknown): boolean =>
  error instanceof Error && (error as { code?: string }).code === '23505' && error.message.startsWith(SLIP_USED)
