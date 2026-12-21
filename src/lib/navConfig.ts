/**
 * Sidebar navigation: the items, their groups and who may see them. Plain data and functions (no React),
 * so the role rules can be tested. The visibility rules are the ones the sidebar always had:
 *   moneyOnly   -> everyone except operator and viewer (canSeeMoney)
 *   adminOnly   -> admin
 *   managerOnly -> admin and manager
 */
import {
  BadgePercent,
  BarChart3,
  Factory,
  Gauge,
  Layers,
  PackageOpen,
  ReceiptText,
  Route,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  type LucideIcon,
} from 'lucide-react'
import { canSeeMoney } from './permissions'

export interface NavItem {
  label: string
  /** Link target, may carry a query string. */
  to: string
  /** Path only, used to mark the item active. */
  match: string
  /** Operations tab this item opens. */
  tab?: 'inward' | 'dispatch' | 'bills'
  /** Masters tab this item opens. */
  masterTab?: 'parties' | 'transporters' | 'grades'
  icon: LucideIcon
  moneyOnly?: boolean
  adminOnly?: boolean
  managerOnly?: boolean
}

export type NavGroupId = 'main' | 'operations' | 'reports' | 'masters' | 'admin'

export interface NavGroup {
  id: NavGroupId
  /** No title: the group is a single item shown without a header. */
  title?: string
  /** Closed until opened, unless it holds the page being viewed. */
  defaultOpen: boolean
  items: NavItem[]
}

export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'main',
    defaultOpen: true,
    items: [{ label: 'Dashboard', to: '/dashboard', match: '/dashboard', icon: Gauge }],
  },
  {
    id: 'operations',
    title: 'Operations',
    defaultOpen: true,
    items: [
      { label: 'Inward', to: '/inventory?tab=inward', match: '/inventory', tab: 'inward', icon: PackageOpen },
      { label: 'Dispatch', to: '/inventory?tab=dispatch', match: '/inventory', tab: 'dispatch', icon: Truck },
      { label: 'Billing', to: '/inventory?tab=bills', match: '/inventory', tab: 'bills', icon: ReceiptText, moneyOnly: true },
    ],
  },
  {
    id: 'reports',
    title: 'Reports',
    defaultOpen: true,
    items: [
      { label: 'Reports', to: '/reports/sauda', match: '/reports', icon: BarChart3, adminOnly: true },
      { label: 'Rate Variance', to: '/reports/rate-diff-qty', match: '/reports/rate-diff-qty', icon: Scale, adminOnly: true },
    ],
  },
  {
    id: 'masters',
    title: 'Masters',
    defaultOpen: false,
    items: [
      { label: 'Parties', to: '/master?tab=parties', match: '/master', masterTab: 'parties', icon: Factory },
      { label: 'Transporters', to: '/master?tab=transporters', match: '/master', masterTab: 'transporters', icon: Route },
      { label: 'Quality Grades', to: '/master?tab=grades', match: '/master', masterTab: 'grades', icon: Layers },
      { label: 'Party Rates', to: '/master/party-rates', match: '/master/party-rates', icon: BadgePercent, adminOnly: true },
    ],
  },
  {
    id: 'admin',
    title: 'Admin',
    defaultOpen: false,
    items: [
      { label: 'Users', to: '/settings/users', match: '/settings/users', icon: ShieldCheck, adminOnly: true },
      { label: 'Settings', to: '/settings/app', match: '/settings/app', icon: SlidersHorizontal, managerOnly: true },
    ],
  },
]

export function canSeeNavItem(item: NavItem, roleRaw: string | null | undefined): boolean {
  const role = (roleRaw || '').toLowerCase()
  return (
    (!item.moneyOnly || canSeeMoney(role)) &&
    (!item.adminOnly || role === 'admin') &&
    (!item.managerOnly || ['admin', 'manager'].includes(role))
  )
}

/** The groups a role sees, each with only its visible items. A group with nothing visible is left out. */
export function visibleNavGroups(roleRaw: string | null | undefined): NavGroup[] {
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => canSeeNavItem(i, roleRaw)) })).filter(
    (g) => g.items.length > 0
  )
}

/** Is this item the page being viewed? */
export function isNavItemActive(item: NavItem, pathname: string, search: string): boolean {
  const params = new URLSearchParams(search)
  if (item.tab) {
    const onOps = ['/inventory', '/inventory/hub', '/inventory/transactions'].includes(pathname)
    return onOps && (params.get('tab') || 'inward') === item.tab
  }
  if (item.masterTab) {
    return pathname.startsWith('/master') && !pathname.startsWith('/master/party-rates') && (params.get('tab') || 'parties') === item.masterTab
  }
  // The general Reports item stays quiet while the Rate Variance report is open.
  if (item.match === '/reports' && pathname.startsWith('/reports/rate-diff-qty')) return false
  return pathname === item.match || pathname.startsWith(item.match + '/')
}

/** The group that holds the page being viewed, or null. */
export function activeGroupId(groups: NavGroup[], pathname: string, search: string): NavGroupId | null {
  return groups.find((g) => g.items.some((i) => isNavItemActive(i, pathname, search)))?.id ?? null
}

/** Name shown in the footer. A role already written into the name ("Asha (Admin)", "Asha - manager") is not shown twice. */
export function displayName(fullName: string | null | undefined, roleRaw: string | null | undefined): string {
  const name = (fullName || '').trim() || 'Account'
  const role = (roleRaw || '').trim()
  if (!role) return name
  const esc = role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const stripped = name.replace(new RegExp(`\\s*(?:[(\\[]\\s*${esc}\\s*[)\\]]|[-–—,:]\\s*${esc})\\s*$`, 'i'), '').trim()
  return stripped || name
}

export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('')
}

// ---- remembered sidebar state -------------------------------------------------------------------------------
export const RAIL_KEY = 'brs.sidebar.rail'
export const GROUPS_KEY = 'brs.sidebar.groups'

export function defaultOpenGroups(): Record<string, boolean> {
  return Object.fromEntries(NAV_GROUPS.map((g) => [g.id, g.defaultOpen]))
}

/** Reads the saved open/closed state. Anything missing or damaged falls back to the defaults. */
export function readOpenGroups(raw: string | null): Record<string, boolean> {
  const base = defaultOpenGroups()
  if (!raw) return base
  try {
    const saved = JSON.parse(raw) as unknown
    if (saved && typeof saved === 'object') {
      for (const [k, v] of Object.entries(saved as Record<string, unknown>)) {
        if (k in base && typeof v === 'boolean') base[k] = v
      }
    }
  } catch {
    /* damaged value: keep the defaults */
  }
  return base
}
