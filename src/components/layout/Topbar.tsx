import { useState, useRef, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Menu, Search } from 'lucide-react'
import { useAuth } from '@hooks/useAuth'
import { useLogout } from '@hooks/useLogout'
import { HowItWorksPanel } from '@components/layout/HowItWorksPanel'
import { iconButton } from '@components/ui/styles'
import { cn } from '@lib/utils'
import { displayName, initialsOf, isTransportsPage } from '@lib/navConfig'

export interface TopbarProps {
  onMenuClick: () => void
  onOpenSearch?: () => void
  onOpenHelp?: () => void
}

/** Breadcrumb trail, always starting at Home. */
function getTrail(pathname: string, search: string): Array<{ label: string; to?: string }> {
  const tab = new URLSearchParams(search).get('tab')
  const home = { label: 'Home', to: '/dashboard' }
  const ops = { label: 'Operations', to: '/inventory?tab=inward' }
  // The Dashboard has its own heading, so a trail there only repeats it.
  if (pathname.startsWith('/dashboard')) return []
  if (pathname.startsWith('/inventory/add')) return [home, ops, { label: 'Inward', to: '/inventory?tab=inward' }, { label: 'Add entry' }]
  if (pathname.startsWith('/inventory/edit')) return [home, ops, { label: 'Inward', to: '/inventory?tab=inward' }, { label: 'Edit entry' }]
  if (pathname.startsWith('/inventory/list')) return [home, ops, { label: 'Inward', to: '/inventory?tab=inward' }, { label: 'All entries' }]
  if (pathname.startsWith('/dispatch/add')) return [home, ops, { label: 'Dispatch', to: '/inventory?tab=dispatch' }, { label: 'Add dispatch' }]
  if (pathname.startsWith('/dispatch/edit')) return [home, ops, { label: 'Dispatch', to: '/inventory?tab=dispatch' }, { label: 'Edit dispatch' }]
  if (pathname.startsWith('/dispatch/list')) return [home, ops, { label: 'Dispatch', to: '/inventory?tab=dispatch' }, { label: 'All dispatches' }]
  if (pathname.startsWith('/billing/add')) return [home, ops, { label: 'Bills', to: '/bills' }, { label: 'Add bill' }]
  if (pathname.startsWith('/billing/edit')) return [home, ops, { label: 'Bills', to: '/bills' }, { label: 'Edit bill' }]
  if (pathname.startsWith('/bills')) return [home, ops, { label: 'Bills' }]
  if (pathname.startsWith('/inventory')) {
    const name = tab === 'dispatch' ? 'Dispatch' : 'Inward'
    return [home, { label: 'Operations', to: '/inventory?tab=inward' }, { label: name }]
  }
  if (pathname.startsWith('/reports/rate-diff-qty')) return [home, { label: 'Reports' }, { label: 'Rate Variance' }]
  if (pathname.startsWith('/reports/supplier-ledger')) return [home, { label: 'Reports' }, { label: 'Supplier Ledger' }]
  if (pathname.startsWith('/reports/transport-payments')) return [home, { label: 'Reports' }, { label: 'Transport Payments' }]
  if (pathname.startsWith('/reports/stock-reconciliation')) return [home, { label: 'Reports' }, { label: 'Stock Reconciliation' }]
  if (pathname.startsWith('/reports')) return [home, { label: 'Reports' }, { label: pathname.includes('rate-difference') ? 'Rate difference' : 'Agreed rate' }]
  if (pathname.startsWith('/master/party-rates')) return [home, { label: 'Master Hub', to: '/master' }, { label: 'Rate Contracts' }]
  if (isTransportsPage(pathname)) return [home, { label: 'Master Hub', to: '/master' }, { label: 'Transports' }]
  if (pathname === '/master' || pathname.startsWith('/master/')) {
    const name = tab === 'transporters' ? 'Transporters' : tab === 'grades' ? 'Grades' : 'Parties'
    return [home, { label: 'Master Hub', to: '/master' }, { label: name }]
  }
  if (pathname.startsWith('/settings/users')) return [home, { label: 'Setup' }, { label: 'Users' }]
  if (pathname.startsWith('/settings/app')) return [home, { label: 'Setup' }, { label: 'Settings' }]
  if (pathname.startsWith('/profile')) return [home, { label: 'Account' }, { label: 'My profile' }]
  return [home]
}

export function Topbar({ onMenuClick, onOpenSearch, onOpenHelp }: TopbarProps) {
  const { user } = useAuth()
  const signOut = useLogout()
  const location = useLocation()
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!userMenuOpen) return
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setUserMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [userMenuOpen])

  const trail = getTrail(location.pathname, location.search)
  const accountName = displayName(user?.full_name, user?.role)
  const initials = initialsOf(accountName)
  const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const istDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
  const itemCls = 'block w-full px-3 py-3 text-left text-sm md:py-2 text-slate-700 hover:bg-slate-100'

  return (
    <header className="z-30 flex h-[52px] shrink-0 select-none items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open menu"
          className={iconButton('-ml-2 lg:hidden')}
        >
          <Menu className="h-5 w-5" />
        </button>
        {trail.length > 0 && (
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px] text-slate-600">
            {trail.map((t, i) => (
              <span key={t.label} className={cn('items-center gap-1.5 whitespace-nowrap', i < trail.length - 2 ? 'hidden sm:flex' : 'flex')}>
                {i > 0 && <span aria-hidden="true" className={cn('text-slate-400', i === trail.length - 2 && 'hidden sm:inline')}>/</span>}
                {t.to && i < trail.length - 1 ? (
                  <Link to={t.to} className="hover:text-slate-900 hover:underline">
                    {t.label}
                  </Link>
                ) : (
                  <span className={i === trail.length - 1 ? 'text-slate-700' : undefined}>{t.label}</span>
                )}
              </span>
            ))}
          </nav>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search"
          title="Search (Ctrl+K)"
          className="flex h-11 min-w-[44px] items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-600 hover:bg-slate-50 md:h-9"
        >
          <Search className="h-4 w-4" />
          <span className="hidden md:inline">Search</span>
          <kbd className="hidden rounded-sm border border-slate-200 px-1 font-id text-[11px] md:inline">Ctrl K</kbd>
        </button>

        <time className="hidden whitespace-nowrap text-[13px] tabular-nums text-slate-600 md:block" dateTime={todayIst}>
          {istDate}
        </time>

        <div className="relative" ref={menuRef}>
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setUserMenuOpen((o) => !o)}
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            aria-label={`Account menu: ${accountName}, ${user?.role || 'user'}`}
            className="flex h-11 w-11 items-center justify-center rounded-full md:h-9 md:w-9 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700"
          >
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-[#135E46] text-[11px] font-semibold text-white"
            >
              {initials || '?'}
            </span>
          </button>

          {userMenuOpen && (
            <div role="menu" className="absolute right-0 z-50 mt-1 w-56 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
              <Link role="menuitem" to="/profile" onClick={() => setUserMenuOpen(false)} className={itemCls}>
                My profile
              </Link>
              <button
                role="menuitem"
                type="button"
                className={itemCls}
                onClick={() => {
                  setUserMenuOpen(false)
                  setHelpOpen(true)
                }}
              >
                How it works
              </button>
              <button
                role="menuitem"
                type="button"
                className={itemCls}
                onClick={() => {
                  setUserMenuOpen(false)
                  onOpenHelp?.()
                }}
              >
                Keyboard shortcuts
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                role="menuitem"
                type="button"
                className={itemCls}
                onClick={() => {
                  setUserMenuOpen(false)
                  signOut()
                }}
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
      <HowItWorksPanel open={helpOpen} onClose={() => setHelpOpen(false)} />
    </header>
  )
}

export default Topbar
