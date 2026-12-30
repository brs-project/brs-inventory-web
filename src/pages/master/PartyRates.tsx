import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@components/ui/PageHeader'
import { EmptyState } from '@components/ui/EmptyState'
import { ErrorState } from '@components/ui/ErrorState'
import { Skeleton } from '@components/ui/Skeleton'
import { RowMenu, type RowMenuItem } from '@components/ui/RowMenu'
import { StatusBadge } from '@components/master/partyRates/StatusBadge'
import { ConfirmDialog } from '@components/master/partyRates/ConfirmDialog'
import { RateContractDrawer, type DrawerMode } from '@components/master/partyRates/RateContractDrawer'
import { canEditBilling } from '@lib/permissions'
import { formatISTDate } from '@lib/dateUtils'
import { cn } from '@lib/utils'
import { useAuthStore } from '@store/authStore'
import { useInvalidatePartyRates, usePartyRates, useRateUnit } from '../../hooks/usePartyRates'
import { expirePartyRate } from '../../services/partyRatesService'
import type { PartyRateContract, RateStatus } from '../../types/partyRates'

type StatusFilter = 'All' | Exclude<RateStatus, 'Inactive'>
const FILTERS: StatusFilter[] = ['All', 'Active', 'Upcoming', 'Expired']
const PAGE_SIZE = 25

export function PartyRates() {
  const role = useAuthStore((s) => s.user?.role)
  const canEdit = canEditBilling(role)
  const unit = useRateUnit()
  const { data: rows = [], isLoading, error, refetch } = usePartyRates()
  const invalidate = useInvalidatePartyRates()

  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('All')
  const [page, setPage] = useState(0)
  const [drawer, setDrawer] = useState<{ mode: DrawerMode; contract: PartyRateContract | null } | null>(null)
  const [confirm, setConfirm] = useState<PartyRateContract | null>(null)
  const [busy, setBusy] = useState(false)
  const [highlight, setHighlight] = useState<string | null>(null)
  const highlightRef = useRef<HTMLTableRowElement | null>(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (status === 'All' || r.status === status) &&
        (q === '' || `${r.party_name} ${r.party_code} ${r.party_city}`.toLowerCase().includes(q))
    )
  }, [rows, search, status])

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  const visible = filtered.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE)

  // Briefly mark the row that was just saved.
  useEffect(() => {
    if (!highlight) return
    highlightRef.current?.scrollIntoView({ block: 'nearest' })
    const t = setTimeout(() => setHighlight(null), 2500)
    return () => clearTimeout(t)
  }, [highlight, rows])

  const doExpire = async () => {
    if (!confirm) return
    setBusy(true)
    try {
      await expirePartyRate(confirm.id)
      toast.success(confirm.status === 'Upcoming' ? 'Slab switched off' : 'Slab ended today')
      setConfirm(null)
      await invalidate()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not expire the slab.')
    } finally {
      setBusy(false)
    }
  }

  const menuFor = (r: PartyRateContract): RowMenuItem[] => {
    const items: RowMenuItem[] = []
    if (r.status === 'Active' || r.status === 'Upcoming') {
      items.push({ label: canEdit ? 'Edit' : 'View', onClick: () => setDrawer({ mode: 'edit', contract: r }) })
      if (canEdit) {
        items.push({ label: r.status === 'Upcoming' ? 'Deactivate' : 'Expire', onClick: () => setConfirm(r), danger: true })
      }
    } else {
      items.push({ label: 'View', onClick: () => setDrawer({ mode: 'edit', contract: r }) })
      if (canEdit && r.status === 'Expired') {
        items.push({ label: 'Clone / Renew', onClick: () => setDrawer({ mode: 'clone', contract: r }) })
      }
    }
    return items
  }

  return (
    <div>
      <PageHeader
        title="Rate Contracts"
        subtitle="Rate slabs for each firm, with the dates they apply. They fill in Inward and Billing."
        actions={
          canEdit && (
            <button
              type="button"
              onClick={() => setDrawer({ mode: 'create', contract: null })}
              className="inline-flex h-[38px] items-center gap-2 rounded-md bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Firm Rate
            </button>
          )
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(0)
            }}
            placeholder="Search by firm name"
            aria-label="Search by firm name"
            className="h-[38px] w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40"
          />
        </div>
        <div role="group" aria-label="Filter by status" className="flex gap-1">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={status === f}
              onClick={() => {
                setStatus(f)
                setPage(0)
              }}
              className={cn(
                'h-[38px] rounded-md border px-3 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40',
                status === f ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              )}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <ErrorState title="Could not load rate slabs" error={error instanceof Error ? error.message : String(error)} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title={rows.length === 0 ? 'No rate slabs yet' : 'No slabs match'}
          description={rows.length === 0 ? 'Add a firm rate to fill in Inward and Billing automatically.' : 'Try a different name or status.'}
          actionLabel={canEdit && rows.length === 0 ? 'Add Firm Rate' : undefined}
          onAction={canEdit && rows.length === 0 ? () => setDrawer({ mode: 'create', contract: null }) : undefined}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Firm</th>
                <th className="px-4 py-2.5">Validity</th>
                <th className="px-4 py-2.5 text-right">Actual rate ({unit})</th>
                <th className="px-4 py-2.5 text-right">Over billing ({unit})</th>
                <th className="px-4 py-2.5 text-right">Rate diff (Actual − Bill)</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="w-12 px-2 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((r) => (
                <tr
                  key={r.id}
                  ref={r.id === highlight ? highlightRef : undefined}
                  className={cn('transition-colors', r.id === highlight && 'bg-emerald-50')}
                >
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">{r.party_name}</div>
                    <div className="text-xs text-slate-500">
                      {r.party_code} · {r.party_city}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">
                    {formatISTDate(r.start_date)} – {formatISTDate(r.end_date)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{r.actual_rate.toFixed(2)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{r.over_billing_rate.toFixed(2)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{r.rate_diff.toFixed(2)}</td>
                  <td className="px-4 py-2.5">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    <RowMenu items={menuFor(r)} label={`Actions for ${r.party_name}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {pages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2 text-sm text-slate-600">
              <span>
                Page {current + 1} of {pages} · {filtered.length} slabs
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={current === 0}
                  onClick={() => setPage(current - 1)}
                  className="h-8 rounded-md border border-slate-300 px-3 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={current >= pages - 1}
                  onClick={() => setPage(current + 1)}
                  className="h-8 rounded-md border border-slate-300 px-3 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <RateContractDrawer
        open={drawer !== null}
        mode={drawer?.mode ?? 'create'}
        contract={drawer?.contract ?? null}
        allContracts={rows}
        rateUnit={unit}
        onClose={() => setDrawer(null)}
        onSaved={(id) => {
          setDrawer(null)
          setHighlight(id)
          void invalidate()
        }}
      />

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.status === 'Upcoming' ? 'Deactivate this slab?' : 'Expire this slab today?'}
        message={
          confirm
            ? confirm.status === 'Upcoming'
              ? `${confirm.party_name}'s slab starting ${formatISTDate(confirm.start_date)} will be switched off. It is kept for the record.`
              : `${confirm.party_name}'s slab will end today. Bills already saved keep their own rates.`
            : ''
        }
        confirmLabel={confirm?.status === 'Upcoming' ? 'Deactivate' : 'Expire'}
        busy={busy}
        onConfirm={() => void doExpire()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  )
}

export default PartyRates
