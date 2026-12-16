import { PageHeader } from '@components/ui/PageHeader'
import { useState, useMemo } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Plus, Download } from 'lucide-react'
import { TransactionFilters } from '@components/inventory/TransactionFilters'
import { TransactionTable } from '@components/inventory/TransactionTable'
import { TransactionDetailModal } from '@components/inventory/TransactionDetailModal'
import supabase from '@/services/supabaseClient'
import { availableMt } from '@lib/dispatchGuard'
import { StockAdjustDialog } from '@components/inventory/StockAdjustDialog'
import { DeleteConfirmDialog } from '@components/master/DeleteConfirmDialog'
import { useInventory, type TransactionFilters as FilterType } from '@hooks/useInventory'
import { useTransporters } from '@hooks/useMasterData'
import { useAuth } from '@hooks/useAuth'
import { canEnterWeights } from '@lib/permissions'
import { exportToExcel } from '@lib/exportExcel'
import { exportToPDF } from '@lib/exportPDF'
import { exportToCSV } from '@lib/exportCSV'
import {
  getTransactionsExcelConfig,
  getTransactionsPDFConfig,
  prepareTransactionExportRows,
} from '@lib/reportConfigs'
import type { InventoryTransaction } from '@types'

export function ViewTransactions() {
  const { user } = useAuth()
  const [adjustTxn, setAdjustTxn] = useState<InventoryTransaction | null>(null)
  const navigate = useNavigate()
  // Stock is per grade (D4): this is never "the lot on this row".
  const dispatchNext = async (txn: InventoryTransaction) => {
    const { data } = await supabase.from('inventory_stocks').select('current_stock_kg').eq('quality_grade_id', txn.quality_id).maybeSingle()
    const qty = availableMt(Number(data?.current_stock_kg ?? 0))
    navigate(`/dispatch/add?grade=${encodeURIComponent(txn.quality_id)}${qty > 0 ? `&qty=${qty}` : ''}`)
  }
  const {
    transactions,
    isLoading,
    getFilteredTransactions,
    deleteTransaction,
  } = useInventory()

  // Deep link from Master Data > Transporters: /inventory/list?transporter_id=<id>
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
  const [selectedTxn, setSelectedTxn] = useState<InventoryTransaction | null>(null)
  const [detailModalOpen, setDetailModalOpen] = useState(false)

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deletingTxn, setDeletingTxn] = useState<InventoryTransaction | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  // Get filtered dataset
  const filteredData = useMemo(() => {
    return getFilteredTransactions(filters)
  }, [getFilteredTransactions, filters, transactions])

  // Summary stats for filtered dataset
  const filteredStats = useMemo(() => {
    const totalCount = filteredData.length
    const totalInward = filteredData.reduce((sum, t) => sum + (t.inward_weight || 0), 0)
    const totalGodown = filteredData.reduce((sum, t) => sum + (t.godown_weight || 0), 0)
    const totalVariance = filteredData.reduce((sum, t) => sum + (t.weight_variance || 0), 0)
    const totalOutward = filteredData.reduce((sum, t) => sum + (t.outward_weight || 0), 0)
    const netStock = filteredData.reduce((sum, t) => sum + (t.net_stock || 0), 0)

    return {
      totalCount,
      totalInward: Math.round(totalInward * 1000) / 1000,
      totalGodown: Math.round(totalGodown * 1000) / 1000,
      totalVariance: Math.round(totalVariance * 1000) / 1000,
      totalOutward: Math.round(totalOutward * 1000) / 1000,
      netStock: Math.round(netStock * 1000) / 1000,
    }
  }, [filteredData])

  const handleOpenDetail = (txn: InventoryTransaction) => {
    setSelectedTxn(txn)
    setDetailModalOpen(true)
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
      setDeletingTxn(null)
      toast.success('Transaction deleted successfully')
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
      exportToExcel(getTransactionsExcelConfig(filteredData, filteredStats))
    } else if (type === 'PDF') {
      exportToPDF(getTransactionsPDFConfig(filteredData, filteredStats))
    } else if (type === 'CSV') {
      exportToCSV(prepareTransactionExportRows(filteredData), 'Inventory_Transactions')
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
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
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

      {/* ─────────────────────────────────────────────────────────────
          SECTION 8: SLIDE-IN TRANSACTION DETAIL DRAWER
          ───────────────────────────────────────────────────────────── */}
      <TransactionDetailModal
        open={detailModalOpen}
        onClose={() => setDetailModalOpen(false)}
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
