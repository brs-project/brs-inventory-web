import { useState, useMemo, useRef, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Plus, Search, X, Download } from 'lucide-react'
import { DispatchTable } from '@components/dispatch/DispatchTable'
import { DispatchDetailModal } from '@components/dispatch/DispatchDetailModal'
import { DeleteConfirmDialog } from '@components/master/DeleteConfirmDialog'
import { useDispatch } from '@hooks/useDispatch'
import { useTransporters } from '@hooks/useMasterData'
import { useAuth } from '@hooks/useAuth'
import { canEnterWeights } from '@lib/permissions'
import { exportToCSV } from '@lib/exportCSV'
import { getDispatchCSVData } from '@lib/reportConfigs'
import type { DispatchEntry, DispatchFilters as FilterType } from '@types'

export function ViewDispatches() {
  const { user } = useAuth()
  const {
    isLoading,
    getDispatches,
    deleteDispatch,
  } = useDispatch()

  // Deep link from Master Data > Transporters: /dispatch/list?transporter_id=<id>
  const [searchParams, setSearchParams] = useSearchParams()
  const { transporters } = useTransporters()
  const [filters, setFilters] = useState<FilterType>(() => {
    const id = searchParams.get('transporter_id')
    return id ? { transporterId: id } : {}
  })
  const transporterName = transporters.find((t) => t.id === filters.transporterId)?.name
  const clearTransporterFilter = () => {
    setFilters((f) => ({ ...f, transporterId: undefined }))
    setSearchParams({}, { replace: true })
  }
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedDispatch, setSelectedDispatch] = useState<DispatchEntry | null>(null)
  const [detailModalOpen, setDetailModalOpen] = useState(false)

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
    setSelectedDispatch(item)
    setDetailModalOpen(true)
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
    <div className="bg-[#F8F9FA] min-h-screen pb-20 select-none font-sans text-[#111827]">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-4">
        {/* Print-only header */}
        <div className="hidden print:block mb-4 text-center">
          <h1 className="text-xl font-bold text-slate-900">
            DISPATCH SHEET — BRS METALS ENTERPRISE
          </h1>
          <p className="text-xs text-slate-500">
            Outward Dispatch Register &amp; Weighment Log
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search lorry, buyer, bill no."
              className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-8 text-sm focus:border-indigo-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <label className="flex items-center gap-1.5 text-sm text-slate-600">
            From
            <input
              type="date"
              value={filters.dateFrom ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value || undefined }))}
              className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
            />
          </label>
          <label className="flex items-center gap-1.5 text-sm text-slate-600">
            To
            <input
              type="date"
              value={filters.dateTo ?? ''}
              onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value || undefined }))}
              className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
            />
          </label>
          {(searchQuery || filters.dateFrom || filters.dateTo) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('')
                setFilters((f) => ({ ...f, dateFrom: undefined, dateTo: undefined }))
              }}
              className="text-sm text-indigo-600 hover:underline"
            >
              Clear
            </button>
          )}

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4 text-slate-500" />
              Export CSV
            </button>
            {canEnterWeights(user?.role) && (
              <Link
                to="/dispatch/add"
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
              >
                <Plus className="h-4 w-4" />
                Add dispatch
              </Link>
            )}
          </div>
        </div>

        {filters.transporterId && (
          <div className="flex items-center gap-2 text-sm text-slate-600 print:hidden">
            <span>
              Transporter: <span className="font-medium text-slate-900">{transporterName || 'Selected transporter'}</span>
            </span>
            <button type="button" onClick={clearTransporterFilter} className="text-indigo-700 hover:underline">
              Clear
            </button>
          </div>
        )}

        {/* SECTION 4: HIGH-DENSITY DISPATCH LEDGER TABLE */}
        <DispatchTable
          data={finalFilteredData}
          isLoading={isLoading}
          onViewDetail={handleOpenDetail}
          onDeleteDispatch={handleOpenDelete}
        />

        {/* SECTION 5: DISPATCH DETAIL MODAL */}
        <DispatchDetailModal
          open={detailModalOpen}
          onClose={() => setDetailModalOpen(false)}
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
          isDeleting={isDeleting}
        />
      </div>
    </div>
  )
}

export default ViewDispatches
