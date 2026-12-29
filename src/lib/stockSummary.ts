/** Closing stock of one grade. The weight comes from the database and can be below zero. */
export interface GradeStock {
  gradeId: string
  gradeName: string
  closingMt: number
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

/** Yard stock is always the sum of the grade figures, so the two can never disagree. */
export const stockTotal = (rows: Pick<GradeStock, 'closingMt'>[]): number => r3(rows.reduce((t, r) => t + r.closingMt, 0))

/** "1,234.500", with a real minus sign below zero. */
export const formatStockMt = (n: number): string =>
  `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`
