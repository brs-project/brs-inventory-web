import { useMemo } from 'react'
import { useLocation, useParams, useNavigate } from 'react-router-dom'
import { TransactionForm } from '@components/inventory/TransactionForm'
import { ErrorState } from '@components/ui/ErrorState'
import { PageHeader } from '@components/ui/PageHeader'
import { RecordFooter } from '@components/ui/RecordFooter'
import { RecordNotFound } from '@components/ui/RecordNotFound'
import { useInventory } from '@hooks/useInventory'

export function EditTransaction() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  // The list says where it was, with its search and dates.
  const { state } = useLocation()
  const backTo = (state as { from?: string } | null)?.from ?? '/inventory/list'
  const { getTransactionById, isLoading, error, refetch } = useInventory()

  const transaction = useMemo(() => {
    if (!id) return undefined
    return getTransactionById(id)
  }, [id, getTransactionById])

  const initialValues = useMemo(() => {
    if (!transaction) return undefined
    return {
      transaction_date: new Date(transaction.transaction_date),
      party_id: transaction.party_id,
      quality_id: transaction.quality_id,
      vehicle_in_id: transaction.vehicles_in?.lorry_number || transaction.vehicle_in_id || '',
      bill_number: transaction.bill_number,
      inward_weight: transaction.inward_weight,
      status: transaction.status === 'draft' ? 'draft' as const : 'completed' as const,   // cancelled never reaches the form
    }
  }, [transaction])

  const handleSuccess = () => {
    navigate(backTo)
  }

  if (!transaction && isLoading) {
    return <p role="status" className="py-16 text-center text-sm text-slate-600">Loading the entry…</p>
  }
  if (!transaction && error) {
    return <ErrorState title="Could not load this entry" error={error} onRetry={refetch} className="mx-auto my-16 max-w-xl" />
  }
  if (!transaction) {
    return (
      <RecordNotFound title="Transaction Not Found" back={{ to: backTo, label: 'Return to Transactions List' }}>
        The transaction record with ID or Bill Number <strong className="font-id">"{id}"</strong> could not be located. It may have been deleted or archived.
      </RecordNotFound>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        back={{ to: backTo, label: 'Back to Transactions' }}
        title={`Edit Transaction — ${transaction.bill_number || 'No bill number'}`}
        subtitle="Correct the date, supplier, grade, lorry, weight or bill number"
      />

      {/* Form. Saving a cancelled entry would bring it, and its stock, back. */}
      {transaction.status === 'cancelled' ? (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-700">
          This entry is cancelled and cannot be edited. Add a new entry instead.
        </p>
      ) : (
        <TransactionForm
          key={transaction.id}
          transactionId={transaction.id}
          isEditing={true}
          initialValues={initialValues}
          onSuccess={handleSuccess}
          onCancel={handleSuccess}
        />
      )}

      <RecordFooter id={transaction.id} updatedAt={transaction.updated_at} />
    </div>
  )
}

export default EditTransaction
