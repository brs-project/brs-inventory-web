import { useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  ArrowDownToLine,
  ArrowUpFromLine,
  Receipt,
  Layers,
  TrendingUp,
  UserCog,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react'
import { useAuth } from '@hooks/useAuth'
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
    items: [
      { label: 'Dashboard', to: '/dashboard', match: '/dashboard', icon: <LayoutDashboard className={icon} /> },
    ],
  },
  {
    title: 'Operations',
    items: [
      { label: 'Inward', to: '/inventory?tab=inward', match: '/inventory', tab: 'inward', icon: <ArrowDownToLine className={icon} /> },
      { label: 'Dispatch', to: '/inventory?tab=dispatch', match: '/inventory', tab: 'dispatch', icon: <ArrowUpFromLine className={icon} /> },
      { label: 'Billing', to: '/inventory?tab=bills', match: '/inventory', tab: 'bills', icon: <Receipt className={icon} />, moneyOnly: true },
    ],
  },
  {
    title: 'Setup',
    items: [
      { label: 'Masters', to: '/master', match: '/master', icon: <Layers className={icon} /> },
      { label: 'Reports', to: '/reports/sauda', match: '/reports', icon: <TrendingUp className={icon} />, moneyOnly: true },
      { label: 'Users', to: '/settings/users', match: '/settings/users', icon: <UserCog className={icon} />, adminOnly: true },
      { label: 'Settings', to: '/settings/app', match: '/settings/app', icon: <Settings className={icon} />, managerOnly: true },
    ],
  },
]

export interface SidebarProps {
  onItemClick?: () => void
  className?: string
}

export function Sidebar({ onItemClick, className }: SidebarProps) {
  const { user } = useAuth()
  const location = useLocation()
  const role = (user?.role || '').toLowerCase()
  const [collapsed, setCollapsed] = useState(false)
  const tabParam = new URLSearchParams(location.search).get('tab') || 'inward'

  const isActive = (item: NavItem) => {
    if (item.tab) {
      const onOps = ['/inventory', '/inventory/hub', '/inventory/transactions'].includes(location.pathname)
      return onOps && tabParam === item.tab
    }
    return location.pathname === item.match || location.pathname.startsWith(item.match + '/')
  }

  return (
    <aside
      className={cn(
        'h-screen shrink-0 select-none border-r border-slate-200 bg-white flex flex-col transition-[width] duration-100',
        collapsed ? 'w-14' : 'w-56',
        className
      )}
    >
      <div className="flex h-12 items-center border-b border-slate-200 px-4">
        {!collapsed && <span className="text-[15px] font-semibold text-slate-900">BRS Inventory</span>}
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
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
              {group.title && !collapsed && (
                <p className="px-2 pb-1 text-xs text-slate-500">{group.title}</p>
              )}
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
                          'relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] hover:bg-slate-100',
                          active ? 'font-medium text-slate-900' : 'text-slate-600'
                        )}
                      >
                        {active && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-sm bg-primary" />}
                        <span className={active ? 'text-primary' : 'text-slate-500'}>{item.icon}</span>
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

      <div className="hidden border-t border-slate-200 p-2 lg:block">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
          title={collapsed ? 'Expand menu' : 'Collapse menu'}
          className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
        >
          {collapsed ? <PanelLeftOpen className={icon} /> : <PanelLeftClose className={icon} />}
        </button>
      </div>
    </aside>
  )
}

export default Sidebar
