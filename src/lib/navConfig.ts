/**
 * Sidebar navigation: the items, their groups and who may see them. Plain data and functions (no React),
 * so the role rules can be tested. The visibility rules are the ones the sidebar always had:
 *   moneyOnly   -> everyone except operator and viewer (canSeeMoney)
 *   adminOnly   -> admin
 *   managerOnly -> admin and manager
 *   roles       -> only the roles listed
 */
import {
  BadgePercent,
  BarChart3,
  ClipboardCheck,
  Cog,
  Database,
  Factory,
  FileText,
  Gauge,
  HandCoins,
  IndianRupee,
  Layers,
  NotebookText,
  PackageOpen,
  ReceiptText,
  Route,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Truck,
  Workflow,
  type LucideIcon,
} from 'lucide-react'
import { canSeeMoney, STOCK_REPORT_ROLES } from './permissions'

export interface NavItem {
  label: string
  /** Link target, may carry a query string. */
  to: string
  /** Path only, used to mark the item active. */
  match: string
  /** Operations tab this item opens. */
  tab?: 'inward' | 'dispatch'
  /** Masters tab this item opens. */
  masterTab?: 'parties' | 'transporters' | 'grades'
  icon: LucideIcon
  moneyOnly?: boolean
  adminOnly?: boolean
  managerOnly?: boolean
  roles?: readonly string[]
}

export type NavGroupId = 'main' | 'operations' | 'rates' | 'reports' | 'masters' | 'admin'

export interface NavGroup {
  id: NavGroupId
  /** No title: the group is a single item shown without a header. */
  title?: string
  /** Folds under its heading, one such group open at a time. The other groups are always open. */
  folds?: boolean
  /** Shown for the group on the narrow rail. */
  icon?: LucideIcon
  items: NavItem[]
}

export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'main',
    items: [{ label: 'Dashboard', to: '/dashboard', match: '/dashboard', icon: Gauge }],
  },
  {
    id: 'operations',
    icon: Workflow,
    title: 'Operations',
    items: [
      { label: 'Inward', to: '/inventory?tab=inward', match: '/inventory', tab: 'inward', icon: PackageOpen },
      { label: 'Dispatch', to: '/inventory?tab=dispatch', match: '/inventory', tab: 'dispatch', icon: Truck },
      { label: 'Bills', to: '/bills', match: '/bills', icon: ReceiptText, moneyOnly: true },
    ],
  },
  {
    id: 'rates',
    icon: IndianRupee,
    title: 'Rates',
    folds: true,
    items: [
      { label: 'Rate Contracts', to: '/master/party-rates', match: '/master/party-rates', icon: BadgePercent, adminOnly: true },
      { label: 'Rate Variance', to: '/reports/rate-diff-qty', match: '/reports/rate-diff-qty', icon: Scale, adminOnly: true },
    ],
  },
  {
    id: 'reports',
    icon: FileText,
    title: 'Reports',
    folds: true,
    items: [
      { label: 'Reports', to: '/reports/sauda', match: '/reports', icon: BarChart3, adminOnly: true },
      { label: 'Supplier Ledger', to: '/reports/supplier-ledger', match: '/reports/supplier-ledger', icon: NotebookText, adminOnly: true },
      { label: 'Transport Payments', to: '/reports/transport-payments', match: '/reports/transport-payments', icon: HandCoins, adminOnly: true },
      { label: 'Stock Reconciliation', to: '/reports/stock-reconciliation', match: '/reports/stock-reconciliation', icon: ClipboardCheck, roles: STOCK_REPORT_ROLES },
    ],
  },
  {
    id: 'masters',
    icon: Database,
    title: 'Masters',
    folds: true,
    items: [
      { label: 'Parties', to: '/master?tab=parties', match: '/master', masterTab: 'parties', icon: Factory },
      { label: 'Transporters', to: '/master?tab=transporters', match: '/master', masterTab: 'transporters', icon: Route },
      { label: 'Quality Grades', to: '/master?tab=grades', match: '/master', masterTab: 'grades', icon: Layers },
    ],
  },
  {
    id: 'admin',
    icon: Cog,
    title: 'Admin',
    folds: true,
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
    (!item.managerOnly || ['admin', 'manager'].includes(role)) &&
    (!item.roles || item.roles.includes(role))
  )
}

/** The groups a role sees, each with only its visible items. A group with nothing visible is left out. */
export function visibleNavGroups(roleRaw: string | null | undefined): NavGroup[] {
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => canSeeNavItem(i, roleRaw)) })).filter(
    (g) => g.items.length > 0
  )
}

/** Where /reports leads: the first report in the menu this role may open. With none, the Agreed rate report, whose own guard says no. */
export function reportsHome(roleRaw: string | null | undefined): string {
  return visibleNavGroups(roleRaw).find((g) => g.id === 'reports')?.items[0].to ?? '/reports/sauda'
}

/** The lorry list. It has no menu item of its own; /master/vehicles is its old address. */
export const isTransportsPage = (pathname: string): boolean => /^\/master\/(transports|vehicles)(\/|$)/.test(pathname)

/** Is this item the page being viewed? */
export function isNavItemActive(item: NavItem, pathname: string, search: string): boolean {
  const params = new URLSearchParams(search)
  if (item.tab) {
    const onOps = ['/inventory', '/inventory/hub', '/inventory/transactions'].includes(pathname)
    return onOps && (params.get('tab') || 'inward') === item.tab
  }
  if (item.masterTab) {
    return pathname.startsWith('/master') && !pathname.startsWith('/master/party-rates') && !isTransportsPage(pathname) && (params.get('tab') || 'parties') === item.masterTab
  }
  // The general Reports item stays quiet while a report with its own item is open.
  if (item.match === '/reports' && ['/reports/rate-diff-qty', '/reports/supplier-ledger', '/reports/transport-payments', '/reports/stock-reconciliation'].some((p) => pathname.startsWith(p))) return false
  return pathname === item.match || pathname.startsWith(item.match + '/')
}

/** The group that holds the page being viewed, or null. */
export function activeGroupId(groups: NavGroup[], pathname: string, search: string): NavGroupId | null {
  if (isTransportsPage(pathname)) return groups.find((g) => g.id === 'masters')?.id ?? null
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

/** Rail: a folding group with several items opens a flyout. A single item, or an always open group, is plain links. */
export function isFlyoutGroup(group: NavGroup): boolean {
  return Boolean(group.folds) && group.items.length > 1
}

/** Every string the sidebar draws from this config: titles, labels, tooltips, flyout titles and aria-labels. */
export const groupToggleLabel = (g: NavGroup) => `${g.title} group`
export const flyoutLabel = (g: NavGroup) => `${g.title} menu`
export const GROUP_ACTIVE_NOTE = 'contains the current page'
export const FIXED_UI_TEXT = [
  'Sidebar', 'Main', 'Collapse menu', 'Expand menu', 'Close menu', 'Sign out', 'Account menu',
] as const

export function navTexts(roleRaw: string | null | undefined): string[] {
  const out: string[] = [...FIXED_UI_TEXT, GROUP_ACTIVE_NOTE]
  for (const g of visibleNavGroups(roleRaw)) {
    if (g.title) out.push(g.title)
    if (g.folds) out.push(groupToggleLabel(g), flyoutLabel(g))
    for (const i of g.items) out.push(i.label)
  }
  return out
}

// ---- remembered sidebar state -------------------------------------------------------------------------------
export const RAIL_KEY = 'brs.sidebar.rail'
/** The group last opened by hand. An automatic open is never saved. */
export const OPEN_GROUP_KEY = 'brs.sidebar.open'
/** Older versions saved several open groups at once. Those values are ignored, and removed once. */
export const OLD_GROUP_KEYS = ['brs.sidebar.groups', 'brs.sidebar.groups.v2'] as const

/** The one folding group open on first paint: the one holding the page, else the one last opened by hand, else none. */
export function firstOpenGroup(groups: NavGroup[], activeId: NavGroupId | null, saved: string | null): NavGroupId | null {
  const folding = groups.filter((g) => g.folds)
  return (folding.find((g) => g.id === activeId) ?? folding.find((g) => g.id === saved))?.id ?? null
}
