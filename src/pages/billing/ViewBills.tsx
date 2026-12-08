import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Download } from 'lucide-react'
import { useBill } from '@hooks/useBill'
import { useAuth } from '@hooks/useAuth'
import { canEditBilling } from '@lib/permissions'
import { BillFilters } from '@components/billing/BillFilters'
import { BillTable } from '@components/billing/BillTable'
import { BillDetailDrawer } from '@components/billing/BillDetailDrawer'
import { MarkAsPaidModal } from '@components/billing/MarkAsPaidModal'
import { DeleteConfirmDialog } from '@components/master/DeleteConfirmDialog'
import { getBillCSVData, getPendingRTGSExcelConfig } from '@lib/reportConfigs'
import { exportToExcel } from '@lib/exportExcel'
import { exportToCSV } from '@lib/exportCSV'
import type { BillEntry, BillFilters as BillFiltersType } from '@types'

export function ViewBills() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const {
    getBillEntries,
    deleteBillEntry,
    markAsPaid,
    isLoading,
    entries,
  } = useBill()

  const [filters, setFilters] = useState<BillFiltersType>({})
  const [selectedEntry, setSelectedEntry] = useState<BillEntry | null>(null)
  const [isDetailOpen, setIsDetailOpen] = useState(false)
  const [payEntry, setPayEntry] = useState<BillEntry | null>(null)
  const [isPayOpen, setIsPayOpen] = useState(false)
  const [deleteEntry, setDeleteEntry] = useState<BillEntry | null>(null)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)

  // Filtered dataset & summary
  const filteredData = useMemo(() => {
    return getBillEntries(filters)
  }, [getBillEntries, filters, entries])

  // Handlers
  const handleView = (entry: BillEntry) => {
    setSelectedEntry(entry)
    setIsDetailOpen(true)
  }

  const handleEdit = (entry: BillEntry) => {
    navigate(`/billing/edit/${entry.id}`)
  }

  const handleDeleteClick = (entry: BillEntry) => {
    setDeleteEntry(entry)
    setIsDeleteOpen(true)
  }

  const handleConfirmDelete = async () => {
    if (deleteEntry) {
      await deleteBillEntry(deleteEntry.id)
      setIsDeleteOpen(false)
      setDeleteEntry(null)
    }
  }

  const handlePayClick = (entry: BillEntry) => {
    setPayEntry(entry)
    setIsPayOpen(true)
  }

  const handleConfirmPay = async (data: {
    rtgsReference: string
    paymentStatus: 'paid' | 'partial'
    amountPaid?: number
    paymentDate: string
    remarks?: string
    entryIds: string[]
  }) => {
    if (payEntry) {
      await markAsPaid(payEntry.id, data.rtgsReference, {
        paymentStatus: data.paymentStatus,
        amountPaid: data.amountPaid,
        paymentDate: data.paymentDate,
        remarks: data.remarks,
      })
    }
  }

  const handleExportCSV = () => {
    const { data, filename, headers } = getBillCSVData(filteredData)
    exportToCSV(data, filename, headers)
  }

  const handleExportPendingRTGS = () => {
    const pendingData = filteredData.filter(
      (e) =>
        (e.payment_status === 'pending' || e.payment_status === 'partial') &&
        e.billing_type !== 'exact'
    )
    const config = getPendingRTGSExcelConfig(pendingData)
    exportToExcel(config)
  }

  return (
    <div className="space-y-4 pb-12">
      <BillFilters filters={filters} onFiltersChange={setFilters} />

      <div className="flex items-center justify-end gap-2 print:hidden">
        <button
          type="button"
          onClick={handleExportCSV}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-4 w-4 text-slate-500" />
          Export CSV
        </button>
        {canEditBilling(user?.role) && (
          <>
            <button
              type="button"
              onClick={handleExportPendingRTGS}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
            >
              Export unpaid for bank
            </button>
            <button
              type="button"
              onClick={() => navigate('/billing/add')}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Add bill
            </button>
          </>
        )}
      </div>

      {/* SECTION 4: GROUPED LEDGER TABLE & DARK FOOTER */}
      {isLoading ? (
        <div className="bg-white rounded-2xl border border-[#ECECEE] p-6 space-y-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="h-10 rounded-lg bg-gradient-to-r from-gray-100 via-gray-200 to-gray-100 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <BillTable
          data={filteredData}
          onView={handleView}
          onEdit={handleEdit}
          onDelete={handleDeleteClick}
          onMarkAsPaid={handlePayClick}
        />
      )}

      {/* SECTION 5: SLIDE-IN DETAIL DRAWER */}
      <BillDetailDrawer
        open={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        entry={selectedEntry}
        onEdit={canEditBilling(user?.role) ? handleEdit : undefined}
        onMarkAsPaid={canEditBilling(user?.role) ? handlePayClick : undefined}
        onDelete={canEditBilling(user?.role) ? handleDeleteClick : undefined}
      />

      {/* SECTION 6: COMPACT MARK AS PAID DIALOG */}
      <MarkAsPaidModal
        open={isPayOpen}
        onClose={() => setIsPayOpen(false)}
        entry={payEntry}
        onConfirm={handleConfirmPay}
      />

      {/* DELETE CONFIRM DIALOG */}
      <DeleteConfirmDialog
        open={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        itemName={deleteEntry?.bill_number ? `Bill ${deleteEntry.bill_number}` : 'this bill entry'}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}

export default ViewBills
