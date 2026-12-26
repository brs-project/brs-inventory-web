import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { PageHeader } from '@components/ui/PageHeader'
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
import { SETTLE_NEEDS_RATE, isUnrated } from '@lib/agreedRate'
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
    if (isUnrated(entry)) {
      toast.error(SETTLE_NEEDS_RATE)
      return
    }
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

  const isAdmin = user?.role === 'admin'

  const handleExportCSV = () => {
    const { data, filename, headers } = getBillCSVData(filteredData, isAdmin)
    exportToCSV(data, filename, headers)
  }

  const handleExportPendingRTGS = () => {
    const pendingData = filteredData.filter(
      (e) =>
        (e.payment_status === 'pending' || e.payment_status === 'partial') &&
        e.billing_type !== 'exact'
    )
    const config = getPendingRTGSExcelConfig(pendingData, isAdmin)
    exportToExcel(config)
  }

  return (
    <div className="space-y-4 pb-12">
      <PageHeader
        title="Bills"
        subtitle="What to pay or recover on each load."
        actions={
          <div className="print:hidden flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCSV}
              className="h-[38px] cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Export CSV
            </button>
            {canEditBilling(user?.role) && (
              <>
                <button
                  type="button"
                  onClick={handleExportPendingRTGS}
                  className="h-[38px] cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  Export unpaid for bank
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/billing/add')}
                  className="h-[38px] cursor-pointer rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700"
                >
                  Add bill
                </button>
              </>
            )}
          </div>
        }
      />

      <BillFilters filters={filters} onFiltersChange={setFilters} />

      {/* SECTION 4: GROUPED LEDGER TABLE & DARK FOOTER */}
      {isLoading ? (
        <p role="status" className="py-10 text-sm text-slate-600">Loading…</p>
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
        isAdmin={user?.role === 'admin'}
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
