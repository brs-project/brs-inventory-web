import { useEffect, useState } from 'react'

/** Shown only while the browser reports no connection. */
export function OfflineBanner() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  if (online) return null
  return (
    <div role="status" className="border-b border-amber-300 bg-white px-4 py-2 text-sm text-slate-800 print:hidden">
      <span aria-hidden="true" className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-[#B7791F] align-middle" />
      No internet. Entries will not save until the connection is back.
    </div>
  )
}
