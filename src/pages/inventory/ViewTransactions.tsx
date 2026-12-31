import { PageHeader } from '@components/ui/PageHeader'
import { useState, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Plus, Download } from 'lucide-react'
import { TransactionFilters } from '@components/inventory/TransactionFilters'
import { TransactionTable } from '@components/inventory/TransactionTable'
import { TransactionDetailModal } from '@components/inventory/TransactionDetailModal'
import { fetchStockSummary } from '@/services/stockService'
import { availableMt } from '@lib/dispatchGuard'
import { StockAdjustDialog } from '@components/inventory/StockAdjustDialog'
import { DeleteConfirmDialog } from '@components/master/DeleteConfirmDialog'
import { useInventory, type TransactionFilters as FilterType } from '@hooks/useInventory'
import { useTransporters } from '@hooks/useMasterData'
import { useListAddress } from '@hooks/useListAddress'
import { indiaDay } from '@lib/dateUtils'
import { ErrorState } from '@components/ui/ErrorState'
import { useAuth } from '@hooks/useAuth'
import { canEnterWeights } from '@lib/permissions'
import { exportToExcel } from '@lib/exportExcel'
import { exportToPDF } from '@lib/exportPDF'
import { exportToCSV } from '@lib/exportCSV'
import {
  getTransactionsExcelConfig,
  getTransactionsPDFConfig,
  getTransactionCSVData,
} from '@lib/reportConfigs'
import type { InventoryTransaction } from '@types'

export function ViewTransactions() {
  const { user } = useAuth()
  const [adjustTxn, setAdjustTxn] = useState<InventoryTransaction | null>(null)
  const navigate = useNavigate()
  // Stock is per grade (D4): this is never "the lot on this row".
  const dispatchNext = async (txn: InventoryTransaction) => {
    const stock = await fetchStockSummary().catch(() => [])
    const qty = availableMt((stock.find((s) => s.gradeId === txn.quality_id)?.closingMt ?? 0) * 1000)
    navigate(`/dispatch/add?grade=${encodeURIComponent(txn.quality_id)}${qty > 0 ? `&qty=${qty}` : ''}`)
  }
  const {
    transactions,
    isLoading,
    loadError,
    refetch,
    getFilteredTransactions,
    deleteTransaction,
  } = useInventory()

  // Search, dates and transporter live in the address: /inventory/list?search=…&from=…&to=…&transporter_id=…
  const { value: address, change } = useListAddress()
  const { transporters } = useTransporters()
  const filters = useMemo<FilterType>(() => ({ ...address }), [address])
  const setFilters = (f: FilterType) =>
    change({ search: f.search, dateFrom: f.dateFrom && indiaDay(f.dateFrom), dateTo: f.dateTo && indiaDay(f.dateTo), transporterId: f.transporterId })
  const transporterName = transporters.find((t) => t.id === filters.transporterId)?.name
  const clearTransporterFilter = () => change({ transporterId: undefined })
  // The open entry is in the address too, so the search box can open one and Back finds it again.
  const selectedTxn = transactions.find((t) => t.id === address.openId) ?? null

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deletingTxn, setDeletingTxn] = useState<InventoryTransaction | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  // Get filtered dataset
  const filteredData = useMemo(() => {
    return getFilteredTransactions(filters)
  }, [getFilteredTransactions, filters, transactions])

  const handleOpenDetail = (txn: InventoryTransaction) => {
    change({ openId: txn.id })
  }

  const handleOpenDelete = (txn: InventoryTransaction) => {
    setDeletingTxn(txn)
    setDeleteDialogOpen(true)
  }

  const handleConfirmDelete = async () => {
    if (!deletingTxn) return
    setIsDeleting(true)
    try {
      await deleteTransaction(deletingTxn.id)
      setDeleteDialogOpen(false)
      setDeletingTxn(null) // useInventory has already said it is deleted
    } catch {
      // useInventory has already said why. The box stays open, so it can be tried again.
    } finally {
      setIsDeleting(false)
    }
  }

  const handleExport = (type: 'Excel' | 'PDF' | 'CSV' | 'Print') => {
    if (type === 'Print') {
      window.print()
      return
    }

    if (filteredData.length === 0) {
      toast.warning('No matching transaction records to export')
      return
    }

    if (type === 'Excel') {
      exportToExcel(getTransactionsExcelConfig(filteredData))
    } else if (type === 'PDF') {
      exportToPDF(getTransactionsPDFConfig(filteredData))
    } else if (type === 'CSV') {
      const { headers, data, filename } = getTransactionCSVData(filteredData)
      exportToCSV(data, filename, headers)
    }
  }

  return (
    <div className="space-y-5 select-none">
      <PageHeader
        title="Inward entries"
        actions={
          <>
        <button
          type="button"
          onClick={() => handleExport('CSV')}
          disabled={!!loadError}
          className="disabled:cursor-not-allowed disabled:opacity-50 inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-4 w-4 text-slate-500" />
          Export CSV
        </button>
        {canEnterWeights(user?.role) && (
          <Link
            to="/inventory/add"
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Add inward
          </Link>
        )}
                </>
        }
      />

      {/* ─────────────────────────────────────────────────────────────
          SECTION 2: 2-LAYER FILTER BAR
          ───────────────────────────────────────────────────────────── */}
      {filters.transporterId && (
        <div className="flex items-center gap-2 text-sm text-slate-600 print:hidden">
          <span>
            Transporter: <span className="font-medium text-slate-900">{transporterName || 'Selected transporter'}</span>
          </span>
          <button
            type="button"
            onClick={clearTransporterFilter}
            className="text-indigo-700 hover:underline underline-offset-2 cursor-pointer"
          >
            Clear
          </button>
        </div>
      )}

      <TransactionFilters
        filters={filters}
        onFilterChange={setFilters}
        onReset={() => setFilters({})}
        totalResultsCount={filteredData.length}
      />

      {/* ─────────────────────────────────────────────────────────────
          SECTION 4: REDESIGNED TANSTACK DATA TABLE
          ───────────────────────────────────────────────────────────── */}
      {loadError ? (
        <ErrorState title="Could not load the inward entries" error={loadError} onRetry={refetch} />
      ) : (
      <TransactionTable
        data={filteredData}
        isLoading={isLoading}
        totalFilteredCount={transactions.length}
        onViewDetail={handleOpenDetail}
        onDeleteTxn={handleOpenDelete}
        onAdjustStock={user?.role === 'admin' ? setAdjustTxn : undefined}
        onDispatchNext={user?.role === 'admin' ? dispatchNext : undefined}
        onResetFilters={() => setFilters({})}
      />
      )}

      {/* ─────────────────────────────────────────────────────────────
          SECTION 8: SLIDE-IN TRANSACTION DETAIL DRAWER
          ───────────────────────────────────────────────────────────── */}
      <TransactionDetailModal
        open={!!selectedTxn}
        onClose={() => change({ openId: undefined })}
        transaction={selectedTxn}
        onDelete={handleOpenDelete}
      />

      {adjustTxn && (
        <StockAdjustDialog
          open
          onClose={() => setAdjustTxn(null)}
          inwardId={adjustTxn.id}
          gradeId={adjustTxn.quality_id}
          gradeName={adjustTxn.qualities?.quality_name || 'this grade'}
          partyId={adjustTxn.party_id}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <DeleteConfirmDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={handleConfirmDelete}
        itemName={deletingTxn?.bill_number || 'Transaction'}
        isDeleting={isDeleting}
      />
    </div>
  )
}

export default ViewTransactions
