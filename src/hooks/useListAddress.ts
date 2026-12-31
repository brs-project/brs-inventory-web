import { useCallback, useMemo } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'

export interface ListAddress {
  search: string
  dateFrom?: string
  dateTo?: string
  transporterId?: string
}

const KEYS = { search: 'search', dateFrom: 'from', dateTo: 'to', transporterId: 'transporter_id' } as const

/** A list's search, dates and transporter, kept in the address so they are still there when you come back. */
export function useListAddress() {
  const [params, setParams] = useSearchParams()
  const { pathname, search: query } = useLocation()

  const value = useMemo<ListAddress>(() => ({
    search: params.get(KEYS.search) ?? '',
    dateFrom: params.get(KEYS.dateFrom) || undefined,
    dateTo: params.get(KEYS.dateTo) || undefined,
    transporterId: params.get(KEYS.transporterId) || undefined,
  }), [params])

  const change = useCallback((next: Partial<ListAddress>) => {
    setParams((old) => {
      const p = new URLSearchParams(old)
      for (const [name, v] of Object.entries(next)) {
        const key = KEYS[name as keyof ListAddress]
        if (v) p.set(key, v)
        else p.delete(key)
      }
      return p
    }, { replace: true })
  }, [setParams])

  /** Hand this to a screen opened from the list, so its own Back returns to the same list. */
  return { value, change, here: pathname + query }
}
