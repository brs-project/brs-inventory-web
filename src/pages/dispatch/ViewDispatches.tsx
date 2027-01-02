import { PageHeader } from '@components/ui/PageHeader'
import { DateRangePicker } from '@components/ui/DateRangePicker'
import { useState, useMemo, useRef, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Download } from 'lucide-react'
import { DispatchTable } from '@components/dispatch/DispatchTable'
import { DispatchDetailModal } from '@components/dispatch/DispatchDetailModal'
import { DeleteConfirmDialog } from '@components/master/DeleteConfirmDialog'
import { dispatchDeleteMessage } from '@lib/dispatchDelete'
import { useDispatch } from '@hooks/useDispatch'
import { useTransporters } from '@hooks/useMasterData'
import { useListAddress } from '@hooks/useListAddress'
import { ErrorState } from '@components/ui/ErrorState'
import { SearchBox } from '@components/ui/SearchBox'
import { button } from '@components/ui/styles'
import { useAuth } from '@hooks/useAuth'
import { canEnterWeights } from '@lib/permissions'
import { exportToCSV } from '@lib/exportCSV'
import { getDispatchCSVData } from '@lib/reportConfigs'
import type { DispatchEntry, DispatchFilters as FilterType } from '@types'

export function ViewDispatches() {
  const { user } = useAuth()
  const {
    dispatches,
    isLoading,
    loadError,
    refetch,
    getDispatches,
    deleteDispatch,
  } = useDispatch()

  // Search, dates and transporter live in the address: /dispatch/list?search=…&from=…&to=…&transporter_id=…
  const { value: address, change } = useListAddress()
  const { transporters } = useTransporters()
  const { search: searchQuery, dateFrom, dateTo, transporterId } = address
  const filters = useMemo<FilterType>(() => ({ dateFrom, dateTo, transporterId }), [dateFrom, dateTo, transporterId])
  const setSearchQuery = (search: string) => change({ search })
  const transporterName = transporters.find((t) => t.id === filters.transporterId)?.name
  const clearTransporterFilter = () => change({ transporterId: undefined })
  // The open entry is in the address too, so the search box can open one and Back finds it again.
  const selectedDispatch = dispatches.find((d) => d.id === address.openId) ?? null

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deletingDispatch, setDeletingDispatch] = useState<DispatchEntry | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const searchInputRef = useRef<HTMLInputElement>(null)

  // Keyboard shortcut: Cmd+K / Ctrl+K to focus spotlight search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Base filtered dataset from filter criteria
  const baseFilteredData = useMemo(() => {
    return getDispatches(filters)
  }, [getDispatches, filters])

  // Spotlight search filter applied over base filtered dataset
  const finalFilteredData = useMemo(() => {
    if (!searchQuery.trim()) return baseFilteredData
    const q = searchQuery.toLowerCase().trim()
    const qClean = q.replace(/\s+/g, '')

    return baseFilteredData.filter((d) => {
      const dbNo = (d.dispatch_bill_number || '').toLowerCase()
      const lorry = (d.lorry_number || '').toLowerCase().replace(/\s+/g, '')
      const party = (d.parties?.party_name || d.party_id || '').toLowerCase()
      const partyCode = (d.parties?.party_code || '').toLowerCase()
      const transporter = (d.transporter || '').toLowerCase()
      const billNo = (d.bill_number || '').toLowerCase()
      const quality = (d.qualities?.quality_name || d.quality_id || '').toLowerCase()

      return (
        dbNo.includes(q) ||
        lorry.includes(qClean) ||
        party.includes(q) ||
        partyCode.includes(q) ||
        transporter.includes(q) ||
        billNo.includes(q) ||
        quality.includes(q)
      )
    })
  }, [baseFilteredData, searchQuery])

  const handleOpenDetail = (item: DispatchEntry) => {
    change({ openId: item.id })
  }

  const handleOpenDelete = (item: DispatchEntry) => {
    setDeletingDispatch(item)
    setDeleteDialogOpen(true)
  }

  const handleConfirmDelete = async () => {
    if (!deletingDispatch) return
    setIsDeleting(true)
    try {
      await deleteDispatch(deletingDispatch.id)
      setDeleteDialogOpen(false)
      setDeletingDispatch(null)
    } catch {
      // Handled in hook
    } finally {
      setIsDeleting(false)
    }
  }

  const handleExportCSV = () => {
    const { headers, data, filename } = getDispatchCSVData(finalFilteredData)
    exportToCSV(data, filename, headers)
  }

  return (
    <div>
      <div className="space-y-4">
        {/* Print-only header */}
        <div className="hidden print:block mb-4 text-center">
          <h2 className="text-xl font-bold text-slate-900">Dispatch sheet</h2>
          <p className="text-xs text-slate-500">
            Outward Dispatch Register &amp; Weighment Log
          </p>
        </div>

        <PageHeader
          title="Dispatch entries"
          subtitle="Lorries sent out, with buyer, grade and weight."
          className="print:hidden"
          actions={
            <>
              <button type="button" onClick={handleExportCSV} disabled={!!loadError} className={button()}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Export CSV
              </button>
              {canEnterWeights(user?.role) && (
                <Link to="/dispatch/add" className={button('main')}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add dispatch
                </Link>
              )}
            </>
          }
        />

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <SearchBox inputRef={searchInputRef} value={searchQuery} onChange={setSearchQuery} placeholder="Search lorry, buyer, bill no." />
          <DateRangePicker
            compact
            label="Dispatch date"
            value={filters.dateFrom && filters.dateTo ? { from: filters.dateFrom, to: filters.dateTo } : null}
            onChange={(r) => change({ dateFrom: r.from, dateTo: r.to })}
            onClear={() => change({ dateFrom: undefined, dateTo: undefined })}
          />
          {(searchQuery || filters.dateFrom || filters.dateTo) && (
            <button type="button" onClick={() => change({ search: '', dateFrom: undefined, dateTo: undefined })} className={button('outline')}>
              Clear
            </button>
          )}
        </div>

        {filters.transporterId && (
          <div className="flex items-center gap-2 text-sm text-slate-600 print:hidden">
            <span>
              Transporter: <span className="font-medium text-slate-900">{transporterName || 'Selected transporter'}</span>
            </span>
            <button type="button" onClick={clearTransporterFilter} className="cursor-pointer font-medium text-primary hover:underline">
              Clear
            </button>
          </div>
        )}

        {/* SECTION 4: HIGH-DENSITY DISPATCH LEDGER TABLE */}
        {loadError ? (
          <ErrorState title="Could not load the dispatches" error={loadError} onRetry={refetch} />
        ) : (
        <DispatchTable
          data={finalFilteredData}
          isLoading={isLoading}
          onViewDetail={handleOpenDetail}
          onDeleteDispatch={handleOpenDelete}
        />
        )}

        {/* SECTION 5: DISPATCH DETAIL MODAL */}
        <DispatchDetailModal
          open={!!selectedDispatch}
          onClose={() => change({ openId: undefined })}
          dispatch={selectedDispatch}
        />

        {/* DELETE CONFIRM DIALOG */}
        <DeleteConfirmDialog
          open={deleteDialogOpen}
          onClose={() => {
            setDeleteDialogOpen(false)
            setDeletingDispatch(null)
          }}
          onConfirm={handleConfirmDelete}
          itemName={
            deletingDispatch
              ? `Dispatch ${deletingDispatch.dispatch_bill_number} (${deletingDispatch.bill_weight.toFixed(3)} MT)`
              : 'this dispatch'
          }
          message={deletingDispatch ? dispatchDeleteMessage(deletingDispatch.status, deletingDispatch.bill_weight) : undefined}
          isDeleting={isDeleting}
        />
      </div>
    </div>
  )
}

export default ViewDispatches
