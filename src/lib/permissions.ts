import type { UserProfile } from '@types'

type Role = UserProfile['role']

const norm = (role?: string | null) => (role || '').toLowerCase() as Role | ''

/** Rates and money (billing, rate reports, rate fields). Operators and viewers never see them. */
export const canSeeMoney = (role?: string | null) => !['operator', 'viewer'].includes(norm(role))

/** Enter or change weighbridge weights (Inward and Dispatch). Accountants only view them. */
export const canEnterWeights = (role?: string | null) =>
  ['admin', 'manager', 'operator'].includes(norm(role))

/** Roles allowed to enter weights. */
export const WEIGHT_ROLES = ['admin', 'manager', 'operator']

/** Create or change bills and settle them. Viewers and auditors only read. */
export const canEditBilling = (role?: string | null) =>
  ['admin', 'manager', 'accountant'].includes(norm(role))

/** Roles allowed to create or change bills. */
export const BILLING_EDIT_ROLES = ['admin', 'manager', 'accountant']

/** Roles allowed on billing and rate-report screens. */
export const MONEY_ROLES = ['admin', 'manager', 'accountant', 'auditor']

/** Stock Reconciliation: the same roles the database function allows. Cost is for admin only. */
export const STOCK_REPORT_ROLES = ['admin', 'manager', 'auditor']

/** Create or change master data (parties, items, vehicles). Only admin and manager. */
export const canWriteMasterData = (role?: string | null) =>
  ['admin', 'manager'].includes(norm(role))
