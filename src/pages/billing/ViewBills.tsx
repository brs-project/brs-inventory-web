import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { ActionMenu } from '@components/ui/ActionMenu'
import { PageHeader } from '@components/ui/PageHeader'
import { useBill } from '@hooks/useBill'
import { useAuth } from '@hooks/useAuth'
import { canEditBilling } from '@lib/permissions'
import { BillFilters } from '@components/billing/BillFilters'
import { UnbilledTickets } from '@components/billing/UnbilledTickets'
import { BillTable } from '@components/billing/BillTable'
import { BillDetailDrawer } from '@components/billing/BillDetailDrawer'
import { RecordPaymentModal } from '@components/billing/RecordPaymentModal'
import { QuickSettleModal } from '@components/inventory/hub/QuickSettleModal'
import { ConfirmDialog } from '@components/master/partyRates/ConfirmDialog'
import { getBillCSVData, getPendingRTGSExcelConfig, unpaidForBank } from '@lib/reportConfigs'
import { exportToExcel } from '@lib/exportExcel'
import { payBlock } from '@lib/agreedRate'
import { billState, isOpenBill, statesFor, type BillState } from '@lib/billStatus'
import { exportToCSV } from '@lib/exportCSV'
import { cn } from '@lib/utils'
import type { BillEntry, BillFilters as BillFiltersType } from '@types'

/** Bills: everything not fully paid on the Open tab, every bill on the All tab. */
export function ViewBills() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { getBillEntries, deleteBillEntry, isLoading, loadFailed, entries, refetch } = useBill()

  const isAdmin = user?.role === 'admin'
  const canEdit = canEditBilling(user?.role)
  const tab = params.get('tab') === 'all' ? 'all' : 'open'

  const [filters, setFilters] = useState<BillFiltersType>({})
  const [state, setState] = useState<BillState | ''>('')
  const [viewId, setViewId] = useState<string | null>(null)
  const [payEntry, setPayEntry] = useState<BillEntry | null>(null)
  const [rateEntry, setRateEntry] = useState<BillEntry | null>(null)
  const [deleteEntry, setDeleteEntry] = useState<BillEntry | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  /** A deleted bill can put its load back in the waiting list, so that list is read again. */
  const [deletions, setDeletions] = useState(0)

  const found = useMemo(() => getBillEntries(filters), [getBillEntries, filters])
  const open = useMemo(() => found.filter((e) => isOpenBill(e, isAdmin)), [found, isAdmin])
  const rows = useMemo(
    () => (tab === 'open' ? open : found).filter((e) => !state || billState(e, isAdmin) === state),
    [tab, open, found, state, isAdmin]
  )

  const changeTab = (next: 'open' | 'all') => {
    setState('')
    setParams(next === 'all' ? { tab: 'all' } : {}, { replace: true })
  }

  const handleEdit = (entry: BillEntry) => {
    navigate(`/billing/edit/${entry.id}`, { state: { from: tab === 'all' ? '/bills?tab=all' : '/bills' } })
  }

  const handlePay = (entry: BillEntry) => {
    const problem = payBlock(entry)
    if (problem) return void toast.error(problem)
    setPayEntry(entry)
  }

  const handleConfirmDelete = async () => {
    if (!deleteEntry) return
    setIsDeleting(true)
    try {
      await deleteBillEntry(deleteEntry.id)
      setDeleteEntry(null)
      setDeletions((n) => n + 1)
    } catch {
      // The hook has already said why. The question stays open, so it can be tried again.
    } finally {
      setIsDeleting(false)
    }
  }

  /** An empty file would look like "no bills", so nothing is exported until the bills are here. */
  const whenLoaded = (run: () => void) => () => {
    if (isLoading) return void toast.error('The bills are still loading. Try again in a moment.')
    if (loadFailed) return void toast.error('The bills could not be loaded, so they cannot be exported.')
    run()
  }
  const exportCSV = whenLoaded(() => {
    const { data, filename, headers } = getBillCSVData(rows, isAdmin)
    exportToCSV(data, filename, headers)
  })
  const exportForBank = whenLoaded(() => {
    exportToExcel(getPendingRTGSExcelConfig(unpaidForBank(rows, isAdmin), isAdmin))
  })

  const count = (n: number) => (isLoading || loadFailed ? '' : ` (${n})`)

  return (
    <>
      <div className="space-y-3 pb-12">
        <PageHeader
          title="Bills"
          actions={
            <div className="flex items-center gap-2 print:hidden">
              <ActionMenu
                className="inline-flex h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50"
                items={[
                  { label: 'Export CSV', hint: 'The bills in this list', onSelect: exportCSV },
                  ...(canEdit ? [{ label: 'Export unpaid for bank', hint: 'Bills in this list that we must pay', onSelect: exportForBank }] : []),
                ]}
              >
                Export
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </ActionMenu>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => navigate('/billing/add')}
                  className="h-[38px] cursor-pointer rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700"
                >
                  Add bill
                </button>
              )}
            </div>
          }
        />

        <div className="flex items-center gap-5 border-b border-slate-200" role="tablist" aria-label="Bills">
          {([['open', 'Open', open.length], ['all', 'All', found.length]] as const).map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => changeTab(id)}
              className={cn(
                '-mb-px cursor-pointer whitespace-nowrap border-b-2 pb-2 pt-1 text-sm',
                tab === id ? 'border-primary font-medium text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'
              )}
            >
              {label}{count(n)}
            </button>
          ))}
        </div>

        <UnbilledTickets key={deletions} canCreate={canEdit} onCreated={() => { toast.success('Bill created.'); void refetch() }} />

        <BillFilters filters={filters} onFiltersChange={setFilters} states={statesFor(tab, isAdmin)} state={state} onStateChange={setState} />

        {isLoading ? (
          <p role="status" className="py-10 text-sm text-slate-600">Loading…</p>
        ) : loadFailed ? (
          <div role="alert" className="rounded-xl border border-slate-200 bg-white px-4 py-8 text-center text-sm text-red-700">
            The bills could not be loaded. Check the connection.
            <button type="button" onClick={() => void refetch()} className="ml-2 cursor-pointer font-medium underline">Try again</button>
          </div>
        ) : (
          <BillTable
            data={rows}
            onView={(entry) => setViewId(entry.id)}
            onEdit={handleEdit}
            onDelete={setDeleteEntry}
            onMarkAsPaid={handlePay}
            onAddRate={setRateEntry}
          />
        )}
      </div>

      <BillDetailDrawer
        open={viewId !== null}
        onClose={() => setViewId(null)}
        entry={entries.find((e) => e.id === viewId)}
        isAdmin={isAdmin}
        onEdit={canEdit ? handleEdit : undefined}
        onMarkAsPaid={canEdit ? handlePay : undefined}
        onDelete={canEdit ? setDeleteEntry : undefined}
        onPaymentsChanged={() => void refetch()}
      />

      <RecordPaymentModal
        open={payEntry !== null}
        onClose={() => setPayEntry(null)}
        bill={payEntry && { id: payEntry.id, label: payEntry.bill_number || 'Bill', supplier: payEntry.parties?.party_name || 'Supplier' }}
        onSaved={() => { toast.success('Payment recorded.'); void refetch() }}
      />

      {rateEntry && (
        <QuickSettleModal
          open
          onClose={() => setRateEntry(null)}
          onSuccess={() => void refetch()}
          isAdmin={isAdmin}
          item={{
            id: rateEntry.id,
            bill_date: rateEntry.bill_date,
            lorry_no: rateEntry.lorry_number || null,
            party_id: rateEntry.party_id,
            quality_grade_id: rateEntry.quality_id || null,
            quantity_mt: rateEntry.quantity_mt,
            quantity_kg: rateEntry.quantity_kg,
            actual_rate: rateEntry.actual_rate,
            bill_rate: rateEntry.bill_rate,
            amount_paid: rateEntry.amount_paid,
            balance: rateEntry.balance,
            payment_status: rateEntry.payment_status,
            notes: rateEntry.remarks,
            parties: { name: rateEntry.parties?.party_name, code: rateEntry.party_code },
            quality_grades: { name: rateEntry.qualities?.quality_name },
          }}
        />
      )}

      <ConfirmDialog
        open={deleteEntry !== null}
        danger
        busy={isDeleting}
        title="Delete this record?"
        message={deleteEntry ? `This permanently deletes the bill for ${deleteEntry.lorry_number || 'this lorry'} (${deleteEntry.quantity_mt.toFixed(3)} MT, ${deleteEntry.parties?.party_name || 'supplier not set'}). It cannot be undone.` : ''}
        confirmLabel="Delete"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteEntry(null)}
      />
    </>
  )
}

export default ViewBills
