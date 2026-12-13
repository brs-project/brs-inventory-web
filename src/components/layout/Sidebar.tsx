import { useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  Gauge,
  PackageOpen,
  Truck,
  ReceiptText,
  Factory,
  Route,
  Layers,
  BadgePercent,
  Scale,
  BarChart3,
  ShieldCheck,
  SlidersHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
} from 'lucide-react'
import { useAuth } from '@hooks/useAuth'
import { useLogout } from '@hooks/useLogout'
import { canSeeMoney } from '@lib/permissions'
import { cn } from '@lib/utils'

interface NavItem {
  label: string
  /** Link target, may carry a query string. */
  to: string
  /** Path only, used to mark the item active. */
  match: string
  /** Operations tab this item opens. */
  tab?: 'inward' | 'dispatch' | 'bills'
  /** Masters tab this item opens. */
  masterTab?: 'parties' | 'transporters' | 'grades'
  icon: ReactNode
  /** Hidden from operators and viewers. */
  moneyOnly?: boolean
  adminOnly?: boolean
  managerOnly?: boolean
}

interface NavGroup {
  title?: string
  items: NavItem[]
}

const icon = 'h-4 w-4'

const NAV_GROUPS: NavGroup[] = [
  {
    items: [{ label: 'Dashboard', to: '/dashboard', match: '/dashboard', icon: <Gauge className={icon} /> }],
  },
  {
    title: 'Operations',
    items: [
      { label: 'Inward', to: '/inventory?tab=inward', match: '/inventory', tab: 'inward', icon: <PackageOpen className={icon} /> },
      { label: 'Dispatch', to: '/inventory?tab=dispatch', match: '/inventory', tab: 'dispatch', icon: <Truck className={icon} /> },
      { label: 'Billing', to: '/inventory?tab=bills', match: '/inventory', tab: 'bills', icon: <ReceiptText className={icon} />, moneyOnly: true },
    ],
  },
  {
    title: 'Master Hub',
    items: [
      { label: 'Parties', to: '/master?tab=parties', match: '/master', masterTab: 'parties', icon: <Factory className={icon} /> },
      { label: 'Transporters', to: '/master?tab=transporters', match: '/master', masterTab: 'transporters', icon: <Route className={icon} /> },
      { label: 'Quality Grades', to: '/master?tab=grades', match: '/master', masterTab: 'grades', icon: <Layers className={icon} /> },
      { label: 'Party Rates', to: '/master/party-rates', match: '/master/party-rates', icon: <BadgePercent className={icon} />, moneyOnly: true },
    ],
  },
  {
    title: 'Setup',
    items: [
      { label: 'Reports', to: '/reports/sauda', match: '/reports', icon: <BarChart3 className={icon} />, moneyOnly: true },
      { label: 'Rate Variance', to: '/reports/rate-diff-qty', match: '/reports/rate-diff-qty', icon: <Scale className={icon} />, moneyOnly: true },
      { label: 'Users', to: '/settings/users', match: '/settings/users', icon: <ShieldCheck className={icon} />, adminOnly: true },
      { label: 'Settings', to: '/settings/app', match: '/settings/app', icon: <SlidersHorizontal className={icon} />, managerOnly: true },
    ],
  },
]

export interface SidebarProps {
  onItemClick?: () => void
  className?: string
}

export function Sidebar({ onItemClick, className }: SidebarProps) {
  const { user } = useAuth()
  const signOut = useLogout()
  const location = useLocation()
  const role = (user?.role || '').toLowerCase()
  const [collapsed, setCollapsed] = useState(false)
  const tabParam = new URLSearchParams(location.search).get('tab') || 'inward'

  const isActive = (item: NavItem) => {
    if (item.tab) {
      const onOps = ['/inventory', '/inventory/hub', '/inventory/transactions'].includes(location.pathname)
      return onOps && tabParam === item.tab
    }
    if (item.masterTab) {
      const t = new URLSearchParams(location.search).get('tab') || 'parties'
      return location.pathname.startsWith('/master') && !location.pathname.startsWith('/master/party-rates') && t === item.masterTab
    }
    // The general Reports item stays quiet while the Rate Diff × Qty report is open.
    if (item.match === '/reports' && location.pathname.startsWith('/reports/rate-diff-qty')) return false
    return location.pathname === item.match || location.pathname.startsWith(item.match + '/')
  }

  const name = user?.full_name || 'Account'
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')

  return (
    <aside
      className={cn(
        'relative h-screen shrink-0 select-none overflow-hidden bg-gradient-to-b from-[#07271E] to-[#0D3B2E] text-sidebar-text flex flex-col transition-[width] duration-100',
        collapsed ? 'w-14' : 'w-[232px]',
        className
      )}
    >
      {/* Ambient wave along the bottom edge. Sits behind everything and never takes clicks. */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-24 w-full opacity-25"
        viewBox="0 0 232 96"
        preserveAspectRatio="none"
      >
        <path d="M0 58 C40 38 70 78 116 58 S190 34 232 54 V96 H0 Z" fill="#10B981" />
        <path d="M0 72 C50 56 84 90 130 72 S196 56 232 70 V96 H0 Z" fill="#84CC16" opacity="0.6" />
      </svg>

      <div className="relative flex h-[52px] shrink-0 items-center border-b border-white/10 px-4">
        <svg aria-hidden="true" viewBox="0 0 32 32" className="h-7 w-7 shrink-0" fill="none">
          <rect x="2" y="2" width="28" height="28" rx="8" fill="#0D3B2E" stroke="#10B981" strokeOpacity="0.5" />
          <path d="M8 21h16" stroke="#84CC16" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M16 21v-9M10.5 14.5 16 12l5.5 2.5" stroke="#10B981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="16" cy="10" r="1.6" fill="#84CC16" />
        </svg>
        {!collapsed && (
          <span className="ml-2.5 text-[12px] font-semibold leading-tight tracking-wide text-white">
            BRS INVENTORY
            <span className="block text-[10px] font-medium tracking-[0.14em] text-[#8FB5A6]">& WEIGHBRIDGE</span>
          </span>
        )}
      </div>

      <nav className="relative flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
        {NAV_GROUPS.map((group, gi) => {
          const items = group.items.filter(
            (i) =>
              (!i.moneyOnly || canSeeMoney(role)) &&
              (!i.adminOnly || role === 'admin') &&
              (!i.managerOnly || ['admin', 'manager'].includes(role))
          )
          if (items.length === 0) return null
          return (
            <div key={gi} className="mb-4">
              {group.title && !collapsed && <p className="px-2.5 pb-1 text-xs text-[#8FB5A6]">{group.title}</p>}
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const active = isActive(item)
                  return (
                    <li key={item.label}>
                      <Link
                        to={item.to}
                        onClick={onItemClick}
                        title={collapsed ? item.label : undefined}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13px] focus-visible:outline-white',
                          active ? 'bg-[#135E46] font-semibold text-white' : 'text-[#CFE3DA] hover:bg-white/10 hover:text-white'
                        )}
                      >
                        {active && <span className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-[#84CC16]" />}
                        <span className={active ? 'text-[#A7F3D0]' : 'text-[#8FB5A6]'}>{item.icon}</span>
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </nav>

      <div className="relative border-t border-white/10 p-2">
        <div className={cn('flex items-center gap-2.5 rounded-lg p-1.5', collapsed && 'justify-center')}>
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#135E46] text-[12px] font-semibold text-white"
          >
            {initials || '?'}
          </span>
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-white">{name}</span>
                <span className="block text-xs capitalize text-[#8FB5A6]">{role || 'user'}</span>
              </span>
              <button
                type="button"
                onClick={() => signOut()}
                aria-label="Sign out"
                title="Sign out"
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#CFE3DA] hover:bg-white/10 hover:text-white"
              >
                <LogOut className={icon} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
          title={collapsed ? 'Expand menu' : 'Collapse menu'}
          className="mt-1 hidden h-8 w-full cursor-pointer items-center justify-center rounded-lg text-[#8FB5A6] hover:bg-white/10 hover:text-white lg:flex"
        >
          {collapsed ? <PanelLeftOpen className={icon} /> : <PanelLeftClose className={icon} />}
        </button>
      </div>
    </aside>
  )
}

export default Sidebar
