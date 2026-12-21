import { useEffect } from 'react'
import { Sidebar } from './Sidebar'

interface MobileNavProps {
  isOpen: boolean
  onClose: () => void
}

/** Off-canvas menu for narrow screens. Opens from the left; Escape, the backdrop and the close button all close it. */
export function MobileNav({ isOpen, onClose }: MobileNavProps) {
  // Stop the page behind the drawer from scrolling while it is open
  useEffect(() => {
    document.body.style.overflow = isOpen ? 'hidden' : ''
    return () => {
      document.body.style.overflow = ''
    }
  }, [isOpen])

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="fixed inset-0 bg-black/40 animate-in fade-in duration-200" onClick={onClose} aria-hidden="true" />
      <div className="relative z-50 flex h-full w-60 max-w-[85vw] animate-in slide-in-from-left shadow-xl duration-200 ease-out">
        <Sidebar onItemClick={onClose} onClose={onClose} className="w-full" />
      </div>
    </div>
  )
}

export default MobileNav
