import React, { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Dialog } from '@components/ui/Dialog'
import { SearchBox } from '@components/ui/SearchBox'
import { useParties, useQualities } from '@hooks/useMasterData'
import { useInventory } from '@hooks/useInventory'
import { useDispatch } from '@hooks/useDispatch'
import { NOT_AVAILABLE } from '@lib/payables'

export interface GlobalSearchProps {
  open: boolean
  onClose: () => void
}

export function GlobalSearch({ open, onClose }: GlobalSearchProps): React.JSX.Element | null {
  const { parties } = useParties()
  const { qualities } = useQualities()
  const { transactions } = useInventory()
  const { dispatches } = useDispatch()
  const [query, setQuery] = useState('')
  const navigate = useNavigate()

  useEffect(() => {
    if (open) setQuery('')
  }, [open])

  // Aggregate results across all datasets
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return null

    const matchedParties = parties
      .filter(
        (p) =>
          p.party_name.toLowerCase().includes(q) ||
          p.party_code.toLowerCase().includes(q) ||
          (p.city && p.city.toLowerCase().includes(q))
      )
      .slice(0, 4)

    const matchedTransactions = transactions
      .filter(
        (t) =>
          (t.bill_number && t.bill_number.toLowerCase().includes(q)) ||
          (t.parties && t.parties.party_name.toLowerCase().includes(q)) ||
          (t.qualities && t.qualities.quality_name.toLowerCase().includes(q)) ||
          (t.lorry_number && t.lorry_number.toLowerCase().includes(q))
      )
      .slice(0, 4)

    const matchedDispatches = dispatches
      .filter((d) => [d.dispatch_bill_number, d.bill_number, d.lorry_number, d.parties?.party_name, d.qualities?.quality_name].some((v) => v?.toLowerCase().includes(q)))
      .slice(0, 4)

    const matchedQualities = qualities
      .filter(
        (ql) =>
          (ql.quality_name || "").toLowerCase().includes(q) ||
          (ql.quality_code || "").toLowerCase().includes(q)
      )
      .slice(0, 4)

    const totalCount =
      matchedParties.length +
      matchedTransactions.length +
      matchedDispatches.length +
      matchedQualities.length

    return {
      parties: matchedParties,
      transactions: matchedTransactions,
      dispatches: matchedDispatches,
      qualities: matchedQualities,
      totalCount,
    }
  }, [query, parties, transactions, dispatches, qualities])

  const handleSelect = (url: string) => {
    navigate(url)
    onClose()
  }

  const groups: { title: string; hits: Hit[] }[] = !results ? [] : [
    {
      title: 'Inward',
      hits: results.transactions.map((t) => ({
        id: t.id,
        code: t.bill_number || NOT_AVAILABLE,
        name: `${t.parties?.party_name || NOT_AVAILABLE} · ${t.qualities?.quality_name || NOT_AVAILABLE}`,
        note: `Lorry: ${t.lorry_number || NOT_AVAILABLE} · Inward: ${t.inward_weight.toFixed(3)} MT`,
        url: `/inventory/list?open=${t.id}`,
      })),
    },
    {
      title: 'Dispatch',
      hits: results.dispatches.map((d) => ({
        id: d.id,
        code: d.dispatch_bill_number || NOT_AVAILABLE,
        name: `${d.parties?.party_name || NOT_AVAILABLE} · ${d.qualities?.quality_name || NOT_AVAILABLE}`,
        note: `Lorry: ${d.lorry_number || NOT_AVAILABLE} · Dispatch: ${d.bill_weight.toFixed(3)} MT`,
        url: `/dispatch/list?open=${d.id}`,
      })),
    },
    {
      title: 'Parties & Suppliers',
      hits: results.parties.map((p) => ({
        id: p.id,
        code: p.party_code,
        name: p.party_name,
        note: [p.city, p.state].filter(Boolean).join(', '),
        url: `/master?${new URLSearchParams({ tab: 'parties', search: p.party_name })}`,
      })),
    },
    {
      title: 'Qualities & Grades',
      hits: results.qualities.map((ql) => ({
        id: ql.id,
        code: ql.quality_code || '',
        name: ql.quality_name || '',
        note: ql.description ?? '',
        url: `/master?${new URLSearchParams({ tab: 'grades', search: ql.quality_name || '' })}`,
      })),
    },
  ]

  return (
    <Dialog open={open} title="Search" wide onClose={onClose}>
      <SearchBox placeholder="Search parties, transactions, qualities, vehicles..." value={query} onChange={setQuery} className="sm:w-full" />
      <div className="min-h-40 space-y-4" aria-live="polite">
        {!results && <p className="py-10 text-center text-sm text-slate-600">Type bill numbers, supplier names, grades, or lorry plates.</p>}
        {results?.totalCount === 0 && (
          <div className="py-10 text-center text-sm text-slate-600">
            <p className="font-medium text-slate-900">No results for &ldquo;{query}&rdquo;</p>
            <p className="mt-1">Check the spelling or try broader search terms.</p>
          </div>
        )}
        {groups.filter((g) => g.hits.length > 0).map((g) => (
          <section key={g.title}>
            <h3 className="mb-1 px-2 text-[13px] font-medium text-slate-600">{g.title} ({g.hits.length})</h3>
            {g.hits.map((hit) => (
              <button key={hit.id} type="button" onClick={() => handleSelect(hit.url)} className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg p-2 text-left text-sm hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                <span className="min-w-0">
                  <span className="block font-medium text-slate-900">{hit.name}</span>
                  <span className="block text-[13px] text-slate-600">{hit.note}</span>
                </span>
                <span className="shrink-0 font-id text-[13px] text-slate-700">{hit.code}</span>
              </button>
            ))}
          </section>
        ))}
      </div>
    </Dialog>
  )
}

/** One line in the results. */
interface Hit { id: string; code: string; name: string; note: string; url: string }

export default GlobalSearch
