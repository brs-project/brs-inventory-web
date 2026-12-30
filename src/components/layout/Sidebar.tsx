import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ChevronDown, LogOut, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { useAuth } from '@hooks/useAuth'
import { useLogout } from '@hooks/useLogout'
import { cn } from '@lib/utils'
import {
  GROUP_ACTIVE_NOTE,
  OLD_GROUP_KEYS,
  OPEN_GROUP_KEY,
  RAIL_KEY,
  activeGroupId,
  displayName,
  firstOpenGroup,
  flyoutLabel,
  groupToggleLabel,
  initialsOf,
  isFlyoutGroup,
  isNavItemActive,
  visibleNavGroups,
  type NavGroup,
  type NavGroupId,
  type NavItem,
} from '@lib/navConfig'
import { FloatingPanel, RailTip, useDismiss } from './sidebarFloating'

const MUTED = 'text-[#8FB5A6]'
const RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300'
const ICON = 'h-[18px] w-[18px] shrink-0'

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
function removeStored(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {
    /* nothing to do */
  }
}

/** Arrow keys, Home and End move between the links in a list. Returns true when it handled the key. */
function moveFocus(e: KeyboardEvent, items: HTMLElement[]): boolean {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']
  if (!keys.includes(e.key) || items.length === 0) return false
  const i = items.indexOf(document.activeElement as HTMLElement)
  if (i < 0) return false
  const next =
    e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length
  items[next].focus()
  e.preventDefault()
  e.stopPropagation()
  return true
}

function itemClass(active: boolean, narrow: boolean) {
  return cn(
    'relative flex h-9 items-center rounded-md text-sm font-medium focus-visible:-outline-offset-2',
    RING,
    narrow ? 'w-full justify-center px-0' : 'gap-3 px-2.5',
    active ? 'bg-emerald-400/10 text-white' : 'text-[#CFE3DA] hover:bg-white/[0.06] hover:text-white'
  )
}

function ActiveBar() {
  return <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-emerald-400" />
}

function NavLink({
  item,
  active,
  narrow,
  onItemClick,
}: {
  item: NavItem
  active: boolean
  narrow: boolean
  onItemClick?: () => void
}) {
  const Icon = item.icon
  const link = (
    <Link
      to={item.to}
      onClick={onItemClick}
      data-nav-item
      aria-label={narrow ? item.label : undefined}
      aria-current={active ? 'page' : undefined}
      className={itemClass(active, narrow)}
    >
      {active && <ActiveBar />}
      <Icon className={cn(ICON, active ? 'text-emerald-300' : MUTED)} aria-hidden="true" />
      {!narrow && <span className="truncate">{item.label}</span>}
    </Link>
  )
  return <li>{narrow ? <RailTip label={item.label}>{link}</RailTip> : link}</li>
}

/** Rail: one icon for a group. Hover or click opens a flyout with the group's items. */
function RailGroup({
  group,
  pathname,
  search,
  onItemClick,
}: {
  group: NavGroup
  pathname: string
  search: string
  onItemClick?: () => void
}) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [focusFirst, setFocusFirst] = useState(false)
  const hasActive = group.items.some((i) => isNavItemActive(i, pathname, search))
  const Icon = group.icon ?? group.items[0].icon

  const show = () => {
    window.clearTimeout(timer.current)
    setOpen(true)
  }
  const hideSoon = () => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOpen(false), 140)
  }
  const closeAndReturn = () => {
    window.clearTimeout(timer.current)
    setOpen(false)
    btnRef.current?.focus()
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useDismiss(open, [btnRef, panelRef], () => setOpen(false), closeAndReturn)

  useEffect(() => {
    if (open && focusFirst) {
      panelRef.current?.querySelector<HTMLElement>('a')?.focus()
      setFocusFirst(false)
    }
  }, [open, focusFirst])

  const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    moveFocus(e, [...(panelRef.current?.querySelectorAll<HTMLElement>('a') ?? [])])
    if (e.key === 'ArrowLeft') closeAndReturn()
  }

  return (
    <li>
      <RailTip label={group.title ?? ''} focusOnly>
        <button
          ref={btnRef}
          type="button"
          data-nav-item
          aria-haspopup="true"
          aria-expanded={open}
          aria-label={groupToggleLabel(group)}
          onClick={(e) => {
            if (open) setOpen(false)
            else {
              show()
              if (e.detail === 0) setFocusFirst(true) // opened from the keyboard
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') {
              show()
              setFocusFirst(true)
              e.preventDefault()
            }
          }}
          onMouseEnter={show}
          onMouseLeave={hideSoon}
          className={cn(itemClass(hasActive, true), open && !hasActive && 'bg-white/[0.06] text-white')}
        >
          {hasActive && <ActiveBar />}
          <Icon className={cn(ICON, hasActive ? 'text-emerald-300' : MUTED)} aria-hidden="true" />
        </button>
      </RailTip>
      {open && (
        <FloatingPanel
          anchor={btnRef.current}
          panelRef={panelRef}
          role="group"
          aria-label={flyoutLabel(group)}
          onMouseEnter={show}
          onMouseLeave={hideSoon}
          onKeyDown={onPanelKey}
        >
          <p className={cn('px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.12em]', MUTED)}>{group.title}</p>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isNavItemActive(item, pathname, search)
              const ItemIcon = item.icon
              return (
                <li key={item.label}>
                  <Link
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      setOpen(false)
                      onItemClick?.()
                    }}
                    className={itemClass(active, false)}
                  >
                    {active && <ActiveBar />}
                    <ItemIcon className={cn(ICON, active ? 'text-emerald-300' : MUTED)} aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </FloatingPanel>
      )}
    </li>
  )
}

/** Rail: the avatar opens a small popover with the name, role and Sign out. */
function RailAccount({ name, role, initials, onSignOut }: { name: string; role: string; initials: string; onSignOut: () => void }) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const closeAndReturn = () => {
    setOpen(false)
    btnRef.current?.focus()
  }
  useDismiss(open, [btnRef, panelRef], () => setOpen(false), closeAndReturn)
  useEffect(() => {
    if (open) panelRef.current?.querySelector<HTMLElement>('button')?.focus()
  }, [open])

  return (
    <div>
      <RailTip label={`${name}, ${role}`} focusOnly>
        <button
          ref={btnRef}
          type="button"
          aria-haspopup="true"
          aria-expanded={open}
          aria-label={`Account menu: ${name}, ${role}`}
          onClick={() => setOpen((o) => !o)}
          className={cn('flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-[#135E46] text-[12px] font-semibold text-white hover:bg-[#177153]', RING)}
        >
          {initials || '?'}
        </button>
      </RailTip>
      {open && (
        <FloatingPanel anchor={btnRef.current} panelRef={panelRef} placement="right-bottom" role="group" aria-label="Account menu" className="w-52">
          <div className="px-2.5 pb-2 pt-1.5">
            <p className="truncate text-[13px] font-medium leading-tight text-white">{name}</p>
            <p className={cn('truncate text-[11px] capitalize leading-tight', MUTED)}>{role}</p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className={cn('flex h-9 w-full cursor-pointer items-center gap-3 rounded-md px-2.5 text-sm font-medium text-[#CFE3DA] hover:bg-white/[0.06] hover:text-white focus-visible:-outline-offset-2', RING)}
          >
            <LogOut className={cn(ICON, MUTED)} aria-hidden="true" />
            Sign out
          </button>
        </FloatingPanel>
      )}
    </div>
  )
}

function RailToggle({ narrow, onToggle }: { narrow: boolean; onToggle: () => void }) {
  const label = narrow ? 'Expand menu' : 'Collapse menu'
  const Icon = narrow ? PanelLeftOpen : PanelLeftClose
  const button = (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-expanded={!narrow}
      aria-keyshortcuts="Control+B"
      title={narrow ? undefined : `${label} (Ctrl+B)`}
      className={cn('flex shrink-0 cursor-pointer items-center justify-center rounded-md text-[#8FB5A6] hover:bg-white/10 hover:text-white', RING, narrow ? 'h-7 w-7' : 'h-8 w-8')}
    >
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
    </button>
  )
  return narrow ? <RailTip label={`${label} (Ctrl+B)`}>{button}</RailTip> : button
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
  const reduceMotion = useReducedMotion()
  const role = (user?.role || '').toLowerCase()
  const inDrawer = Boolean(onClose)

  const groups = useMemo(() => visibleNavGroups(role), [role])
  const activeId = activeGroupId(groups, location.pathname, location.search)

  const [rail, setRail] = useState<boolean>(() => readStored(RAIL_KEY) === '1')
  const [openId, setOpenId] = useState<NavGroupId | null>(() => firstOpenGroup(groups, activeId, readStored(OPEN_GROUP_KEY)))
  const narrow = rail && !inDrawer

  useEffect(() => OLD_GROUP_KEYS.forEach(removeStored), [])
  // Going to another item opens its group. Pages outside the folding groups leave the open one alone.
  const activeItem = groups.flatMap((g) => g.items).find((i) => isNavItemActive(i, location.pathname, location.search))?.to
  useEffect(() => setOpenId((o) => firstOpenGroup(groups, activeId, o)), [groups, activeId, activeItem])
  useEffect(() => writeStored(RAIL_KEY, rail ? '1' : '0'), [rail])

  const setGroup = (id: NavGroupId, value: boolean) => {
    setOpenId(value ? id : null)
    if (value) writeStored(OPEN_GROUP_KEY, id)
    else removeStored(OPEN_GROUP_KEY)
  }

  // Ctrl+B collapses and expands the sidebar
  useEffect(() => {
    if (inDrawer) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b') {
        const t = e.target as HTMLElement | null
        if (t?.isContentEditable) return
        e.preventDefault()
        setRail((r) => !r)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inDrawer])

  // Fade the edges of the list only while it is clipped
  const navRef = useRef<HTMLElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const [clip, setClip] = useState({ up: false, down: false })
  const measure = useCallback(() => {
    const n = navRef.current
    if (!n) return
    const up = n.scrollTop > 1
    const down = n.scrollTop + n.clientHeight < n.scrollHeight - 1
    setClip((c) => (c.up === up && c.down === down ? c : { up, down }))
  }, [])
  useEffect(() => {
    measure()
    const ro = new ResizeObserver(measure)
    if (navRef.current) ro.observe(navRef.current)
    if (innerRef.current) ro.observe(innerRef.current)
    return () => ro.disconnect()
  }, [measure, narrow])
  const fade =
    clip.up || clip.down
      ? `linear-gradient(to bottom, ${clip.up ? 'transparent 0, #000 20px' : '#000 0'}, ${clip.down ? '#000 calc(100% - 20px), transparent 100%' : '#000 100%'})`
      : undefined

  const onNavKey = (e: KeyboardEvent<HTMLElement>) => {
    moveFocus(e, [...(navRef.current?.querySelectorAll<HTMLElement>('[data-nav-item]') ?? [])])
  }

  const name = displayName(user?.full_name, role)
  const roleLabel = role || 'user'
  const initials = initialsOf(name)

  return (
    <aside
      aria-label="Sidebar"
      className={cn(
        'relative flex h-screen shrink-0 select-none flex-col bg-gradient-to-b from-[#07271E] to-[#0D3B2E] text-[#CFE3DA] transition-[width] duration-150',
        narrow ? 'w-16' : 'w-60',
        className
      )}
    >
      {/* Header: pinned. Logo and name on one row, with the collapse toggle. */}
      <div className={cn('flex shrink-0 items-center border-b border-white/10', narrow ? 'flex-col gap-1 px-2 py-2' : 'h-14 gap-2.5 px-3')}>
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
            className={cn('flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#CFE3DA] hover:bg-white/10 hover:text-white', RING)}
          >
            <X className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        ) : (
          <RailToggle narrow={narrow} onToggle={() => setRail((r) => !r)} />
        )}
      </div>

      {/* Navigation: the only part that scrolls, and only on a short screen. */}
      <nav
        ref={navRef}
        aria-label="Main"
        onScroll={measure}
        onKeyDown={onNavKey}
        style={fade ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
        className="sidebar-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 py-2"
      >
        <div ref={innerRef}>
          {groups.map((group, gi) => {
            const hasActive = activeId === group.id
            const isOpen = openId === group.id

            if (narrow) {
              return (
                <ul key={group.id} className={cn('space-y-0.5', gi > 0 && 'mt-2 border-t border-white/10 pt-2')}>
                  {isFlyoutGroup(group) ? (
                    <RailGroup group={group} pathname={location.pathname} search={location.search} onItemClick={onItemClick} />
                  ) : (
                    group.items.map((item) => (
                      <NavLink key={item.label} item={item} active={isNavItemActive(item, location.pathname, location.search)} narrow onItemClick={onItemClick} />
                    ))
                  )}
                </ul>
              )
            }

            const list = group.items.map((item) => (
              <NavLink key={item.label} item={item} active={isNavItemActive(item, location.pathname, location.search)} narrow={false} onItemClick={onItemClick} />
            ))

            if (!group.folds) {
              return (
                <div key={group.id} className={cn(gi > 0 && 'mt-1')}>
                  {group.title && (
                    <p id={`nav-title-${group.id}`} className={cn('flex h-8 items-center px-2.5 text-[11px] font-semibold uppercase tracking-[0.12em]', MUTED)}>
                      {group.title}
                    </p>
                  )}
                  <ul aria-labelledby={group.title ? `nav-title-${group.id}` : undefined} className="space-y-0.5">
                    {list}
                  </ul>
                </div>
              )
            }

            return (
              <div key={group.id} className="mt-1">
                <button
                  type="button"
                  data-nav-item
                  onClick={() => setGroup(group.id, !isOpen)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight' && !isOpen) {
                      setGroup(group.id, true)
                      e.preventDefault()
                    } else if (e.key === 'ArrowLeft' && isOpen) {
                      setGroup(group.id, false)
                      e.preventDefault()
                    }
                  }}
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? `nav-group-${group.id}` : undefined}
                  className={cn(
                    'flex h-8 w-full cursor-pointer items-center justify-between rounded-md px-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] hover:bg-white/[0.04] hover:text-white focus-visible:-outline-offset-2',
                    RING,
                    MUTED
                  )}
                >
                  <span className="flex items-center gap-2">
                    {group.title}
                    {!isOpen && hasActive && (
                      <>
                        <span aria-hidden="true" data-active-dot className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        <span className="sr-only">, {GROUP_ACTIVE_NOTE}</span>
                      </>
                    )}
                  </span>
                  <ChevronDown aria-hidden="true" className={cn('h-3.5 w-3.5 transition-transform duration-150 motion-reduce:transition-none', isOpen ? 'rotate-0' : '-rotate-90')} />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.ul
                      id={`nav-group-${group.id}`}
                      key="items"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: reduceMotion ? 0 : 0.18, ease: [0.4, 0, 0.2, 1] }}
                      className="space-y-0.5 overflow-hidden"
                    >
                      {list}
                    </motion.ul>
                  )}
                </AnimatePresence>
              </div>
            )
          })}
        </div>
      </nav>

      {/* Footer: pinned. One 56px row, or just the avatar on the rail. */}
      <div className={cn('flex shrink-0 items-center border-t border-white/10', narrow ? 'justify-center px-2 py-2' : 'h-14 gap-2.5 px-3')}>
        {narrow ? (
          <RailAccount name={name} role={roleLabel} initials={initials} onSignOut={() => signOut()} />
        ) : (
          <>
            <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#135E46] text-[12px] font-semibold text-white">
              {initials || '?'}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium leading-tight text-white">{name}</span>
              <span className={cn('block truncate text-[11px] capitalize leading-tight', MUTED)}>{roleLabel}</span>
            </span>
            <button
              type="button"
              onClick={() => signOut()}
              aria-label="Sign out"
              title="Sign out"
              className={cn('flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#CFE3DA] hover:bg-white/10 hover:text-white', RING)}
            >
              <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </aside>
  )
}

export default Sidebar
