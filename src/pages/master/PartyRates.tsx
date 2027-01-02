import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@components/ui/PageHeader'
import { EmptyState } from '@components/ui/EmptyState'
import { ErrorState } from '@components/ui/ErrorState'
import { LoadingState } from '@components/ui/LoadingState'
import { Pagination } from '@components/ui/Pagination'
import { SearchBox } from '@components/ui/SearchBox'
import { button, card, choice, choices, table as look } from '@components/ui/styles'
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
    <div className="space-y-4">
      <PageHeader
        title="Rate Contracts"
        subtitle="Rate slabs for each firm, with the dates they apply."
        actions={
          canEdit && (
            <button
              type="button"
              onClick={() => setDrawer({ mode: 'create', contract: null })}
              className={button('main')}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Firm Rate
            </button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <SearchBox placeholder="Search by firm name" value={search} onChange={(v) => { setSearch(v); setPage(0) }} />
        <div role="group" aria-label="Filter by status" className={cn(choices, 'sm:w-auto md:h-9')}>
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={status === f}
              onClick={() => {
                setStatus(f)
                setPage(0)
              }}
              className={cn(choice(status === f), 'border-r border-slate-300 last:border-r-0 sm:px-4')}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <ErrorState title="Could not load rate slabs" error={error instanceof Error ? error.message : String(error)} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingState />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={rows.length === 0 ? 'No rate slabs yet' : 'No slabs match'}
          description={rows.length === 0 ? 'Add a firm rate to fill in Inward and Billing automatically.' : 'Try a different name or status.'}
          actionLabel={canEdit && rows.length === 0 ? 'Add Firm Rate' : undefined}
          onAction={canEdit && rows.length === 0 ? () => setDrawer({ mode: 'create', contract: null }) : undefined}
        />
      ) : (
        <div className={cn(card, 'overflow-hidden')}>
          <div className={look.scroll}>
            <table className={cn(look.root, look.cards)}>
              <thead className={look.head}>
                <tr>
                  <th scope="col" className={look.th}>Firm</th>
                  <th scope="col" className={look.th}>Validity</th>
                  <th scope="col" className={cn(look.th, 'text-right')}>Actual rate ({unit})</th>
                  <th scope="col" className={cn(look.th, 'text-right')}>Over billing ({unit})</th>
                  <th scope="col" className={cn(look.th, 'text-right')}>Rate diff (Actual − Bill)</th>
                  <th scope="col" className={look.th}>Status</th>
                  <th scope="col" className={cn(look.th, look.pinned, 'bg-slate-50')}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.id} ref={r.id === highlight ? highlightRef : undefined} className={cn(look.row, r.id === highlight && 'bg-primary-50')}>
                    <td className={cn(look.td, 'card-title')}>
                      <span className="block font-medium">{r.party_name}</span>
                      <span className="block text-[13px] font-normal text-slate-600">{[r.party_code, r.party_city].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td data-label="Validity" className={cn(look.td, 'whitespace-nowrap')}>{formatISTDate(r.start_date)} – {formatISTDate(r.end_date)}</td>
                    <td data-label={`Actual rate (${unit})`} className={cn(look.td, look.number)}>{r.actual_rate.toFixed(2)}</td>
                    <td data-label={`Over billing (${unit})`} className={cn(look.td, look.number)}>{r.over_billing_rate.toFixed(2)}</td>
                    <td data-label="Rate diff (Actual − Bill)" className={cn(look.td, look.number)}>{r.rate_diff.toFixed(2)}</td>
                    <td data-label="Status" className={look.td}><StatusBadge status={r.status} /></td>
                    <td className={cn(look.td, look.pinned, 'card-corner bg-white text-right group-hover:bg-slate-50')}>
                      <RowMenu items={menuFor(r)} label={`Actions for ${r.party_name}`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && <Pagination page={current + 1} pageSize={PAGE_SIZE} total={filtered.length} noun="slabs" onPage={(p) => setPage(p - 1)} />}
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
