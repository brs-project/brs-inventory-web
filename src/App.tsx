import { Suspense, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AnimatePresence } from 'framer-motion'
import { Toaster } from 'sonner'
import { ProtectedRoute } from '@components/auth/ProtectedRoute'
import { AppLayout } from '@components/layout/AppLayout'
import { PageSkeleton } from '@components/ui/Skeleton'
import { ErrorBoundary } from '@components/common/ErrorBoundary'
import { useAuthStore } from '@store/authStore'
import { lazyPage } from '@lib/lazyPage'
import { reportsHome } from '@lib/navConfig'
import { MONEY_ROLES, WEIGHT_ROLES, BILLING_EDIT_ROLES, STOCK_REPORT_ROLES } from '@lib/permissions'
import { restoreSession } from '@/services/authService'
import { supabase } from '@/services/supabaseClient'
import { TransitionProvider } from '@components/transition/TransitionProvider'
import { TransitionOverlay } from '@components/transition/TransitionOverlay'
import { PageTransition } from '@components/transition/PageTransition'

// Lazy-loaded Page Components for Optimized Code-Splitting
const Login = lazyPage(() => import('@pages/auth/Login').then((m) => ({ default: m.Login })))
const ForgotPassword = lazyPage(() => import('@pages/auth/ForgotPassword').then((m) => ({ default: m.ForgotPassword })))
const Dashboard = lazyPage(() => import('@pages/dashboard/Dashboard').then((m) => ({ default: m.Dashboard })))
const MasterHub = lazyPage(() => import('@pages/master/MasterHub').then((m) => ({ default: m.MasterHub })))
const PartyRates = lazyPage(() => import('@pages/master/PartyRates').then((m) => ({ default: m.PartyRates })))
const Transports = lazyPage(() => import('@pages/master/Transports').then((m) => ({ default: m.Transports })))
const InventoryHub = lazyPage(() => import('@pages/inventory/InventoryHub').then((m) => ({ default: m.InventoryHub })))
const AddTransaction = lazyPage(() => import('@pages/inventory/AddTransaction').then((m) => ({ default: m.AddTransaction })))
const ViewTransactions = lazyPage(() => import('@pages/inventory/ViewTransactions').then((m) => ({ default: m.ViewTransactions })))
const EditTransaction = lazyPage(() => import('@pages/inventory/EditTransaction').then((m) => ({ default: m.EditTransaction })))
const AddDispatch = lazyPage(() => import('@pages/dispatch/AddDispatch').then((m) => ({ default: m.AddDispatch })))
const ViewDispatches = lazyPage(() => import('@pages/dispatch/ViewDispatches').then((m) => ({ default: m.ViewDispatches })))
const EditDispatch = lazyPage(() => import('@pages/dispatch/EditDispatch').then((m) => ({ default: m.EditDispatch })))
const AddBillEntry = lazyPage(() => import('@pages/billing/AddBillEntry').then((m) => ({ default: m.AddBillEntry })))
const ViewBills = lazyPage(() => import('@pages/billing/ViewBills').then((m) => ({ default: m.ViewBills })))
const EditBillEntry = lazyPage(() => import('@pages/billing/EditBillEntry').then((m) => ({ default: m.EditBillEntry })))
const SaudaRateReport = lazyPage(() => import('@pages/reports/SaudaRateReport').then((m) => ({ default: m.SaudaRateReport })))
const RateVarianceReport = lazyPage(() => import('@pages/reports/RateVarianceReport').then((m) => ({ default: m.RateVarianceReport })))
const SupplierLedgerReport = lazyPage(() => import('@pages/reports/SupplierLedgerReport').then((m) => ({ default: m.SupplierLedgerReport })))
const TransportPaymentsReport = lazyPage(() => import('@pages/reports/TransportPaymentsReport').then((m) => ({ default: m.TransportPaymentsReport })))
const StockReconciliationReport = lazyPage(() => import('@pages/reports/StockReconciliationReport').then((m) => ({ default: m.StockReconciliationReport })))
const RateDifferenceReport = lazyPage(() => import('@pages/reports/RateDifferenceReport').then((m) => ({ default: m.RateDifferenceReport })))
const MyProfile = lazyPage(() => import('@pages/profile/MyProfile').then((m) => ({ default: m.MyProfile })))
const UserManagement = lazyPage(() => import('@pages/settings/UserManagement').then((m) => ({ default: m.UserManagement })))
const AppSettings = lazyPage(() => import('@pages/settings/AppSettings').then((m) => ({ default: m.AppSettings })))
const NotFound = lazyPage(() => import('@pages/NotFound').then((m) => ({ default: m.NotFound })))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 5 * 60 * 1000,
    },
  },
})

/** /reports opens the first report the signed-in person may see. */
function ReportsHome() {
  const role = useAuthStore((s) => s.user?.role)
  return <Navigate to={reportsHome(role)} replace />
}

function AppRoutes() {
  const location = useLocation()
  // Key by top-level path segment so sub-route tabs don't re-animate
  const sectionKey = '/' + location.pathname.split('/')[1]

  return (
    <AnimatePresence mode="wait" initial={false}>
      <Routes location={location} key={sectionKey}>
        {/* Public Authentication Routes */}
        <Route path="/login" element={<PageTransition><Login /></PageTransition>} />
        <Route path="/forgot-password" element={<PageTransition><ForgotPassword /></PageTransition>} />

        {/* Protected Application Routes with AppLayout */}
        <Route
          element={
            <ProtectedRoute>
              <PageTransition>
                <AppLayout />
              </PageTransition>
            </ProtectedRoute>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />

          {/* Master Data Routes */}
          <Route path="/master" element={<MasterHub />} />
          <Route path="/master/parties" element={<Navigate to="/master?tab=parties" replace />} />
          <Route path="/master/transporters" element={<Navigate to="/master?tab=transporters" replace />} />
          <Route path="/master/qualities" element={<Navigate to="/master?tab=grades" replace />} />
          <Route path="/master/party-rates" element={<ProtectedRoute allowedRoles={['admin']}><PartyRates /></ProtectedRoute>} />
          <Route path="/master/transports" element={<Transports />} />
          <Route path="/master/vehicles" element={<Transports />} />

          {/* Inventory Routes */}
          <Route path="/inventory" element={<InventoryHub />} />
          <Route path="/inventory/transactions" element={<InventoryHub />} />
          <Route path="/inventory/hub" element={<InventoryHub />} />
          <Route path="/inventory/add" element={<ProtectedRoute allowedRoles={WEIGHT_ROLES}><AddTransaction /></ProtectedRoute>} />
          <Route path="/inventory/list" element={<ViewTransactions />} />
          <Route path="/inventory/edit/:id" element={<ProtectedRoute allowedRoles={WEIGHT_ROLES}><EditTransaction /></ProtectedRoute>} />

          {/* Dispatch Routes */}
          <Route path="/dispatch/add" element={<ProtectedRoute allowedRoles={WEIGHT_ROLES}><AddDispatch /></ProtectedRoute>} />
          <Route path="/dispatch/list" element={<ViewDispatches />} />
          <Route path="/dispatch/edit/:id" element={<ProtectedRoute allowedRoles={WEIGHT_ROLES}><EditDispatch /></ProtectedRoute>} />

          {/* Billing Routes */}
          <Route path="/billing/add" element={<ProtectedRoute allowedRoles={BILLING_EDIT_ROLES}><AddBillEntry /></ProtectedRoute>} />
          <Route path="/bills" element={<ProtectedRoute allowedRoles={MONEY_ROLES}><ViewBills /></ProtectedRoute>} />
          {/* Old addresses of the bills list */}
          <Route path="/billing/list" element={<Navigate to="/bills?tab=all" replace />} />
          <Route path="/billing/sheet" element={<Navigate to="/bills?tab=all" replace />} />
          <Route path="/billing/edit/:id" element={<ProtectedRoute allowedRoles={BILLING_EDIT_ROLES}><EditBillEntry /></ProtectedRoute>} />

          {/* Reports Routes */}
          <Route path="/reports" element={<ReportsHome />} />
          <Route path="/reports/sauda" element={<ProtectedRoute allowedRoles={['admin']}><SaudaRateReport /></ProtectedRoute>} />
          <Route path="/reports/item-wise-sauda" element={<ProtectedRoute allowedRoles={['admin']}><SaudaRateReport /></ProtectedRoute>} />
          <Route path="/reports/rate-diff-qty" element={<ProtectedRoute allowedRoles={['admin']}><RateVarianceReport /></ProtectedRoute>} />
          <Route path="/reports/supplier-ledger" element={<ProtectedRoute allowedRoles={['admin']}><SupplierLedgerReport /></ProtectedRoute>} />
          <Route path="/reports/transport-payments" element={<ProtectedRoute allowedRoles={['admin']}><TransportPaymentsReport /></ProtectedRoute>} />
          <Route path="/reports/stock-reconciliation" element={<ProtectedRoute allowedRoles={STOCK_REPORT_ROLES}><StockReconciliationReport /></ProtectedRoute>} />
          <Route path="/reports/rate-difference" element={<ProtectedRoute allowedRoles={['admin']}><RateDifferenceReport /></ProtectedRoute>} />

          {/* Account Profile Route */}
          <Route path="/profile" element={<MyProfile />} />

          {/* Settings Routes */}
          <Route path="/settings" element={<Navigate to="/settings/app" replace />} />
          <Route
            path="/settings/users"
            element={
              <ProtectedRoute allowedRoles={['admin']}>
                <UserManagement />
              </ProtectedRoute>
            }
          />
          <Route path="/settings/app" element={<ProtectedRoute allowedRoles={['admin', 'manager']}><AppSettings /></ProtectedRoute>} />
        </Route>

        {/* Root Redirect to Dashboard */}
        <Route path="/" element={<Navigate to="/dashboard" replace />} />

        {/* Catch-all Wildcard Route -> 404 NotFound */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AnimatePresence>
  )
}

export function App() {
  const setUser = useAuthStore((s) => s.setUser)
  const setInitialized = useAuthStore((s) => s.setInitialized)

  // Check for a saved Supabase session once, so a page reload keeps you signed in.
  useEffect(() => {
    let active = true
    restoreSession()
      .then((profile) => {
        if (active && profile) setUser(profile)
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setInitialized(true)
      })
    return () => {
      active = false
    }
  }, [setUser, setInitialized])

  // If the server ends the session while someone is working, say so on the login screen.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      const st = useAuthStore.getState()
      if (event === 'SIGNED_OUT' && st.user) {
        st.setSessionExpired(true)
        st.clearUser()
      }
    })
    return () => data.subscription.unsubscribe()
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      <TransitionProvider>
        <Toaster position="top-right" richColors closeButton />
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <TransitionOverlay />
          <ErrorBoundary>
            <Suspense fallback={<PageSkeleton />}>
              <AppRoutes />
            </Suspense>
          </ErrorBoundary>
        </BrowserRouter>
      </TransitionProvider>
    </QueryClientProvider>
  )
}

export default App
