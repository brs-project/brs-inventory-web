import { useState, type ReactNode } from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { OfflineBanner } from '@components/common/OfflineBanner'
import { Topbar } from './Topbar'
import { MobileNav } from './MobileNav'
import { GlobalSearch } from './GlobalSearch'
import { KeyboardShortcutsModal } from '@components/ui/KeyboardShortcutsModal'
import { useKeyboardShortcuts } from '@hooks/useKeyboardShortcuts'

interface AppLayoutProps {
  children?: ReactNode
}

export function AppLayout({ children }: AppLayoutProps) {
  const navigate = useNavigate()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)

  // Global Keyboard Shortcuts
  useKeyboardShortcuts({
    onOpenSearch: () => setSearchOpen(true),
    onNewTransaction: () => navigate('/inventory/add'),
    onGoDashboard: () => navigate('/dashboard'),
    onOpenHelp: () => setShortcutsOpen(true),
    onEscape: () => {
      setSearchOpen(false)
      setShortcutsOpen(false)
      setMobileMenuOpen(false)
    },
  })

  return (
    <div className="print-frame flex h-screen w-full bg-background font-sans antialiased text-slate-900 overflow-hidden">
      {/* 1. Desktop sidebar */}
      <div className="hidden lg:flex lg:shrink-0">
        <Sidebar />
      </div>

      {/* 2. Mobile Navigation Drawer */}
      <MobileNav
        isOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
      />

      {/* 3. Main Content Wrapper (Topbar + Breadcrumbs + Scrollable View) */}
      <div className="print-frame flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <Topbar
          onMenuClick={() => setMobileMenuOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenHelp={() => setShortcutsOpen(true)}
        />

        <OfflineBanner />

        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="w-full">
            {children || <Outlet />}
          </div>
        </main>
      </div>

      {/* Global Search Overlay (Ctrl+K) */}
      <GlobalSearch
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
      />

      {/* Keyboard Shortcuts Guide Modal (?) */}
      <KeyboardShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
    </div>
  )
}

export default AppLayout
