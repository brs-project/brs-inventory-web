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
  Files,
  Gauge,
  HandCoins,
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
  tab?: 'inward' | 'dispatch' | 'bills'
  /** Masters tab this item opens. */
  masterTab?: 'parties' | 'transporters' | 'grades'
  icon: LucideIcon
  moneyOnly?: boolean
  adminOnly?: boolean
  managerOnly?: boolean
  roles?: readonly string[]
}

export type NavGroupId = 'main' | 'operations' | 'reports' | 'masters' | 'admin'

export interface NavGroup {
  id: NavGroupId
  /** No title: the group is a single item shown without a header. */
  title?: string
  /** Closed until opened, unless it holds the page being viewed. */
  defaultOpen: boolean
  /** Shown for the group on the narrow rail. */
  icon?: LucideIcon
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
    icon: Workflow,
    title: 'Operations',
    defaultOpen: true,
    items: [
      { label: 'Inward', to: '/inventory?tab=inward', match: '/inventory', tab: 'inward', icon: PackageOpen },
      { label: 'Dispatch', to: '/inventory?tab=dispatch', match: '/inventory', tab: 'dispatch', icon: Truck },
      { label: 'Billing', to: '/inventory?tab=bills', match: '/inventory', tab: 'bills', icon: ReceiptText, moneyOnly: true },
      { label: 'All bills', to: '/billing/list', match: '/billing/list', icon: Files, moneyOnly: true },
    ],
  },
  {
    id: 'reports',
    icon: FileText,
    title: 'Reports',
    defaultOpen: true,
    items: [
      { label: 'Reports', to: '/reports/sauda', match: '/reports', icon: BarChart3, adminOnly: true },
      { label: 'Rate Variance', to: '/reports/rate-diff-qty', match: '/reports/rate-diff-qty', icon: Scale, adminOnly: true },
      { label: 'Supplier Ledger', to: '/reports/supplier-ledger', match: '/reports/supplier-ledger', icon: NotebookText, adminOnly: true },
      { label: 'Transport Payments', to: '/reports/transport-payments', match: '/reports/transport-payments', icon: HandCoins, adminOnly: true },
      { label: 'Stock Reconciliation', to: '/reports/stock-reconciliation', match: '/reports/stock-reconciliation', icon: ClipboardCheck, roles: STOCK_REPORT_ROLES },
    ],
  },
  {
    id: 'masters',
    icon: Database,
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
    icon: Cog,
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
  // The general Reports item stays quiet while a report with its own item is open.
  if (item.match === '/reports' && ['/reports/rate-diff-qty', '/reports/supplier-ledger', '/reports/transport-payments', '/reports/stock-reconciliation'].some((p) => pathname.startsWith(p))) return false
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

/** Rail: a titled group with several items opens a flyout. A single item, or an untitled group, is a plain link. */
export function isFlyoutGroup(group: NavGroup): boolean {
  return Boolean(group.title) && group.items.length > 1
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
    if (g.title) out.push(g.title, groupToggleLabel(g), flyoutLabel(g))
    for (const i of g.items) out.push(i.label)
  }
  return out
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

// ---- version 2 of the remembered open/closed state -----------------------------------------------------------
// Version 1 saved the whole map, including values that were only defaults or automatic opens, so a saved value
// could not be told from a real choice. Version 2 saves only groups the person opened or closed by hand.
// A version 1 value is therefore ignored (and removed once): it holds no choice we can trust.
export const GROUPS_KEY_V2 = 'brs.sidebar.groups.v2'
export const LEGACY_GROUPS_KEY = GROUPS_KEY

/** Reads the hand-made choices. Anything that is not the version 2 format, or is damaged, gives no choices. */
export function readChoices(raw: string | null): Record<string, boolean> {
  if (!raw) return {}
  try {
    const saved = JSON.parse(raw) as { v?: unknown; groups?: unknown }
    if (!saved || saved.v !== 2 || !saved.groups || typeof saved.groups !== 'object') return {}
    const known = defaultOpenGroups()
    const out: Record<string, boolean> = {}
    for (const [k, v] of Object.entries(saved.groups as Record<string, unknown>)) {
      if (k in known && typeof v === 'boolean') out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

export function serializeChoices(choices: Record<string, boolean>): string {
  return JSON.stringify({ v: 2, groups: choices })
}

/** What is open on first paint: the defaults, with the person's own choices on top. */
export function resolveOpenGroups(choices: Record<string, boolean>): Record<string, boolean> {
  return { ...defaultOpenGroups(), ...choices }
}

/** Opening because the page being viewed is inside the group. This is not a choice and is never saved. */
export function withActiveOpen(open: Record<string, boolean>, activeId: string | null): Record<string, boolean> {
  return activeId && !open[activeId] ? { ...open, [activeId]: true } : open
}
