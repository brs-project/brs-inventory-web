/**
 * Over-dispatch rules for the form. The database enforces the same limit (trigger dispatch_records_over_dispatch_guard);
 * this only gives an early, friendly answer. Stock is per grade (D4): godown is not part of the check.
 */
const r3 = (n: number) => Math.round(n * 1000) / 1000

/** MT that can still go out, from the stored kg figure. Never negative. */
export function availableMt(stockKg: number): number {
  return Math.max(0, r3((Number(stockKg) || 0) / 1000))
}

/** Plain, non-financial wording. Pass the database message to clean it up, or the available MT to build one. */
export function overDispatchMessage(availMt: number | null, dbMessage?: string): string {
  if (dbMessage !== undefined) return dbMessage.replace(/^OVER_DISPATCH:\s*/, '')
  return `Only ${(availMt ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 })} MT of this grade is in stock.`
}

/** True when sending `qtyMt` would take the grade below zero. */
export function wouldOverDispatch(stockKg: number, qtyMt: number): boolean {
  return r3(qtyMt) > availableMt(stockKg)
}
