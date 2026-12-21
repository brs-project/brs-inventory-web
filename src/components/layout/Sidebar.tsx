import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { useAuth } from '@hooks/useAuth'
import { useLogout } from '@hooks/useLogout'
import { cn } from '@lib/utils'
import {
  GROUPS_KEY,
  RAIL_KEY,
  activeGroupId,
  displayName,
  initialsOf,
  isNavItemActive,
  readOpenGroups,
  visibleNavGroups,
} from '@lib/navConfig'

const MUTED = 'text-[#8FB5A6]'

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private mode or storage full: the choice just is not remembered */
  }
}

/** Name shown beside an icon when the sidebar is the narrow rail. Fixed-position so the scrolling nav cannot clip it. */
function RailTip({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (r) setPos({ top: r.top + r.height / 2, left: r.right + 8 })
  }
  return (
    <div ref={ref} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)}>
      {children}
      {pos && (
        <span
          role="tooltip"
          style={{ top: pos.top, left: pos.left }}
          className="pointer-events-none fixed z-[70] -translate-y-1/2 whitespace-nowrap rounded-md bg-[#041A14] px-2.5 py-1.5 text-[13px] font-medium text-white shadow-lg ring-1 ring-white/10"
        >
          {label}
        </span>
      )}
    </div>
  )
}

export interface SidebarProps {
  /** Called when a link is chosen (closes the mobile drawer). */
  onItemClick?: () => void
  /** Set in the mobile drawer: always full width, with a close button instead of the rail toggle. */
  onClose?: () => void
  className?: string
}

export function Sidebar({ onItemClick, onClose, className }: SidebarProps) {
  const { user } = useAuth()
  const signOut = useLogout()
  const location = useLocation()
  const role = (user?.role || '').toLowerCase()
  const inDrawer = Boolean(onClose)

  const [rail, setRail] = useState<boolean>(() => readStored(RAIL_KEY) === '1')
  const [open, setOpen] = useState<Record<string, boolean>>(() => readOpenGroups(readStored(GROUPS_KEY)))
  const narrow = rail && !inDrawer

  const groups = useMemo(() => visibleNavGroups(role), [role])
  const activeId = activeGroupId(groups, location.pathname, location.search)

  // A group holding the page being viewed opens by itself.
  useEffect(() => {
    if (activeId) setOpen((o) => (o[activeId] ? o : { ...o, [activeId]: true }))
  }, [activeId])

  useEffect(() => writeStored(GROUPS_KEY, JSON.stringify(open)), [open])
  useEffect(() => writeStored(RAIL_KEY, rail ? '1' : '0'), [rail])

  const toggleGroup = useCallback((id: string) => setOpen((o) => ({ ...o, [id]: !o[id] })), [])

  const name = displayName(user?.full_name, role)
  const roleLabel = role || 'user'

  return (
    <aside
      aria-label="Sidebar"
      className={cn(
        'relative flex h-screen shrink-0 select-none flex-col bg-gradient-to-b from-[#07271E] to-[#0D3B2E] text-[#CFE3DA] transition-[width] duration-100',
        narrow ? 'w-16' : 'w-60',
        className
      )}
    >
      {/* Header: logo and name on one row, with the collapse toggle */}
      <div
        className={cn(
          'flex shrink-0 items-center border-b border-white/10',
          narrow ? 'h-auto flex-col gap-1 px-2 py-2.5' : 'h-14 gap-2.5 px-3'
        )}
      >
        <svg aria-hidden="true" viewBox="0 0 32 32" className="h-7 w-7 shrink-0" fill="none">
          <rect x="2" y="2" width="28" height="28" rx="8" fill="#0D3B2E" stroke="#10B981" strokeOpacity="0.5" />
          <path d="M8 21h16" stroke="#84CC16" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M16 21v-9M10.5 14.5 16 12l5.5 2.5" stroke="#10B981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="16" cy="10" r="1.6" fill="#84CC16" />
        </svg>
        {!narrow && (
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold leading-tight tracking-wide text-white">
            BRS Inventory
            <span className={cn('block text-[10px] font-medium uppercase tracking-[0.14em]', MUTED)}>& Weighbridge</span>
          </span>
        )}
        {inDrawer ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#CFE3DA] hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
          >
            <X className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setRail((r) => !r)}
            aria-label={narrow ? 'Expand menu' : 'Collapse menu'}
            aria-expanded={!narrow}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#8FB5A6] hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
          >
            {narrow ? <PanelLeftOpen className="h-[18px] w-[18px]" aria-hidden="true" /> : <PanelLeftClose className="h-[18px] w-[18px]" aria-hidden="true" />}
          </button>
        )}
      </div>

      {/* Navigation. Scrolls only when the window is too short. */}
      <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-2" aria-label="Main">
        {groups.map((group, gi) => {
          const expanded = narrow || !group.title || open[group.id]
          return (
            <div key={group.id} className={cn(gi > 0 && (narrow ? 'mt-2 border-t border-white/10 pt-2' : 'mt-1.5'))}>
              {group.title && !narrow && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={Boolean(open[group.id])}
                  aria-controls={`nav-group-${group.id}`}
                  className={cn(
                    'flex h-7 w-full cursor-pointer items-center justify-between rounded-md px-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300',
                    MUTED
                  )}
                >
                  {group.title}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn('h-3.5 w-3.5 transition-transform duration-100', open[group.id] ? 'rotate-0' : '-rotate-90')}
                  />
                </button>
              )}
              {expanded && (
                <ul id={`nav-group-${group.id}`} className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = isNavItemActive(item, location.pathname, location.search)
                    const Icon = item.icon
                    const link = (
                      <Link
                        to={item.to}
                        onClick={onItemClick}
                        aria-label={narrow ? item.label : undefined}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'relative flex h-9 items-center rounded-md text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300',
                          narrow ? 'justify-center px-0' : 'gap-3 px-2.5',
                          active ? 'bg-emerald-400/10 text-white' : 'text-[#CFE3DA] hover:bg-white/[0.06] hover:text-white'
                        )}
                      >
                        {active && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-emerald-400" />}
                        <Icon className={cn('h-[18px] w-[18px] shrink-0', active ? 'text-emerald-300' : MUTED)} aria-hidden="true" />
                        {!narrow && <span className="truncate">{item.label}</span>}
                      </Link>
                    )
                    return <li key={item.label}>{narrow ? <RailTip label={item.label}>{link}</RailTip> : link}</li>
                  })}
                </ul>
              )}
            </div>
          )
        })}
      </nav>

      {/* Footer: avatar, name, role, sign out */}
      <div
        className={cn(
          'shrink-0 border-t border-white/10',
          narrow ? 'flex flex-col items-center gap-1 px-2 py-2' : 'flex h-14 items-center gap-2.5 px-3'
        )}
      >
        {narrow ? (
          <RailTip label={`${name}, ${roleLabel}`}>
            <span
              role="img"
              aria-label={`${name}, ${roleLabel}`}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#135E46] text-[12px] font-semibold text-white"
            >
              {initialsOf(name) || '?'}
            </span>
          </RailTip>
        ) : (
          <>
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#135E46] text-[12px] font-semibold text-white"
            >
              {initialsOf(name) || '?'}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium leading-tight text-white">{name}</span>
              <span className={cn('block truncate text-[11px] capitalize leading-tight', MUTED)}>{roleLabel}</span>
            </span>
          </>
        )}
        {narrow ? (
          <RailTip label="Sign out">
            <button
              type="button"
              onClick={() => signOut()}
              aria-label="Sign out"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[#CFE3DA] hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
            >
              <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </RailTip>
        ) : (
          <button
            type="button"
            onClick={() => signOut()}
            aria-label="Sign out"
            title="Sign out"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#CFE3DA] hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
          >
            <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        )}
      </div>
    </aside>
  )
}

export default Sidebar
