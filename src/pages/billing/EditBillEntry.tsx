import { NOT_AVAILABLE } from '@lib/payables'
import { formatISTDate, formatISTDateTime } from '@lib/dateUtils'
import { useMemo } from 'react'
import { useLocation, useParams, useNavigate } from 'react-router-dom'
import { useBill } from '@hooks/useBill'
import { useAuth } from '@hooks/useAuth'
import { ErrorState } from '@components/ui/ErrorState'
import { PageHeader } from '@components/ui/PageHeader'
import { RecordNotFound } from '@components/ui/RecordNotFound'
import { BillEntryForm } from '@components/billing/BillEntryForm'
import type { BillEntry } from '@types'

export function EditBillEntry() {
  const { user } = useAuth()
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { getBillById, updateBillEntry, isLoading, loadFailed, refetch, isSaving } = useBill()
  // The Bills page says which tab it was on.
  const { state } = useLocation()
  const backTo = (state as { from?: string } | null)?.from ?? '/billing/list'

  const entry = useMemo(() => {
    if (!id) return undefined
    return getBillById(id)
  }, [id, getBillById])

  const handleUpdate = async (
    data: Omit<
      BillEntry,
      | 'id'
      | 'created_at'
      | 'updated_at'
      | 'rate_difference'
      | 'rtgs_amount'
      | 'quantity_kg'
      | 'billing_type'
      | 'parties'
      | 'qualities'
    >
  ) => {
    if (!id) return
    await updateBillEntry(id, data)
    navigate(backTo)
  }

  if (!entry && isLoading) {
    return <p role="status" className="py-16 text-center text-sm text-slate-600">Loading the bill…</p>
  }

  if (!entry && loadFailed) {
    return <ErrorState title="Could not load this bill" error="Check your connection and try again." onRetry={refetch} className="mx-auto my-16 max-w-2xl" />
  }

  if (!entry) {
    return (
      <RecordNotFound title="Bill Entry Not Found" back={{ to: backTo, label: 'Back to Bill Sheet' }}>
        The requested billing record could not be found or may have been deleted.
      </RecordNotFound>
    )
  }

  return (
    <div className="space-y-4">
      {/* PAGE HEADER */}
      <PageHeader
        back={{ to: backTo, label: 'Back to List' }}
        title={`Edit Bill — ${entry.party_code} | ${formatISTDate(entry.bill_date)}`}
        subtitle={`Editing invoice ${entry.bill_number || 'reference'} (${entry.parties?.party_name || NOT_AVAILABLE})`}
      />

      {/* EDIT FORM */}
      <BillEntryForm
        initialData={entry}
        onSubmit={handleUpdate}
        onCancel={() => navigate(backTo)}
        isSubmitting={isSaving}
        isAdmin={user?.role === 'admin'}
      />

      {/* AUDIT FOOTER */}
      <p className="text-[13px] text-slate-600">Created: {formatISTDateTime(entry.created_at)}</p>
    </div>
  )
}
