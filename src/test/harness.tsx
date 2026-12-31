/** Test-only render helpers for the three forms. */
import type { ReactElement } from 'react'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@store/authStore'
import { fixtures } from './supabaseStub'
import type { UserProfile } from '@types'

export type Role = UserProfile['role']
export const ALL_ROLES: Role[] = ['admin', 'manager', 'accountant', 'auditor', 'operator', 'viewer']

export function signInAs(role: Role) {
  useAuthStore.setState({
    user: { id: `zz-user-${role}`, email: `zzseed-${role}@example.com`, full_name: `ZZSEED ${role}`, role } as unknown as UserProfile,
    initialized: true,
    isLoading: false,
  })
}

/** Fake ids (UUID-shaped, the service checks the format) and fake names starting ZZSEED. */
export const IDS = {
  party: '00000000-0000-4000-8000-0000000000a1',
  grade: '00000000-0000-4000-8000-0000000000b1',
  transporter: '00000000-0000-4000-8000-0000000000c1',
} as const

/** Fake master data only. Names start ZZSEED. */
export function seedMasterData() {
  const base = { created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', is_active: true, state: 'Maharashtra', city: 'Pune', contact_person: 'ZZSEED' }
  fixtures['parties'] = [{ ...base, id: IDS.party, code: 'ZZS1', name: 'ZZSEED Metals Pvt Ltd', types: ['SELLER', 'BUYER'], gstin: null }]
  fixtures['quality_grades'] = [{ ...base, id: IDS.grade, name: 'ZZSEED-HMS1', hsn_code: '7204', inventory_stocks: [{ current_stock_kg: 50000, current_stock_mt: 50 }] }]
  fixtures['transporters'] = [{ id: IDS.transporter, name: 'ZZSEED Roadways', city: 'Pune' }]
  fixtures['view_transporters_with_trips'] = [{ ...base, id: IDS.transporter, name: 'ZZSEED Roadways', inward_trips: 0, dispatch_trips: 0 }]
  fixtures['rpc:get_stock_summary'] = [{ grade_id: IDS.grade, grade_name: 'ZZSEED-HMS1', closing_mt: 50, avg_cost: null, stock_value: null }]
  fixtures['inventory_stocks'] = [{ quality_grade_id: IDS.grade, current_stock_kg: 50000, current_stock_mt: 50 }]
}

/** `at` is the address the screen opens on. */
export function renderApp(ui: ReactElement, role: Role, at = '/') {
  signInAs(role)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: 0 } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}
