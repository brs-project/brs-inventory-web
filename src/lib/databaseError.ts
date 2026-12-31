const SLIP_KEY = 'inventory_transactions_inward_slip_key'

/** Rules whose own message is database wording. The other rules already answer in plain words. */
const PLAIN: Record<string, string> = {
  [SLIP_KEY]: 'This slip number is already used by another entry, which may be cancelled. Enter a different number.',
  inventory_transactions_inward_weight_check: 'The weight must be more than 0.',
}

/** The plain reason for a refusal, or undefined when the database's own words are all there is. */
export const plainReason = (message: string): string | undefined => Object.entries(PLAIN).find(([rule]) => message.includes(`"${rule}"`))?.[1]

/** The client returns a refusal as a plain object. As a real Error its message reaches the person, and the code is kept. */
export const databaseError = (error: { message: string; code?: string }): Error =>
  Object.assign(new Error(error.message), error, { message: plainReason(error.message) ?? error.message })

/** Someone else saved this slip number first. Nothing of ours was saved. */
export const isSlipNumberTaken = (error: unknown): boolean =>
  error instanceof Error && (error as { code?: string }).code === '23505' && error.message === PLAIN[SLIP_KEY]
