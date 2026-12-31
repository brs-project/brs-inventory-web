import { formatISTDate } from '@lib/dateUtils'
import { useMemo } from 'react'
import { useLocation, useParams, useNavigate } from 'react-router-dom'
import { ErrorState } from '@components/ui/ErrorState'
import { PageHeader } from '@components/ui/PageHeader'
import { RecordFooter } from '@components/ui/RecordFooter'
import { RecordNotFound } from '@components/ui/RecordNotFound'
import { DispatchEntryForm } from '@components/dispatch/DispatchEntryForm'
import { useDispatch } from '@hooks/useDispatch'

export function EditDispatch() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  // The list says where it was, with its search and dates.
  const { state } = useLocation()
  const backTo = (state as { from?: string } | null)?.from ?? '/dispatch/list'
  const { getDispatchById, isLoading, error, refetch } = useDispatch()

  const dispatch = useMemo(() => {
    if (!id) return undefined
    return getDispatchById(id)
  }, [id, getDispatchById])

  const handleSuccess = () => {
    navigate(backTo)
  }

  const handleCancel = () => {
    navigate(backTo)
  }

  if (!dispatch && isLoading) {
    return <p role="status" className="py-16 text-center text-sm text-slate-600">Loading the dispatch…</p>
  }
  if (!dispatch && error) {
    return <ErrorState title="Could not load this dispatch" error={error} onRetry={refetch} className="mx-auto my-16 max-w-xl" />
  }
  if (!dispatch) {
    return (
      <RecordNotFound title="Dispatch Record Not Found" back={{ to: backTo, label: 'Return to Dispatch Sheet' }}>
        The dispatch record with ID or Bill Number <strong className="font-id">"{id}"</strong> could not be located. It may have been deleted or archived.
      </RecordNotFound>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        back={{ to: backTo, label: 'Back to dispatches' }}
        title={`Edit Dispatch — ${dispatch.dispatch_bill_number}`}
        subtitle={`Modify recorded weight, transporter, lorry registration, or party destination for ${formatISTDate(dispatch.dispatch_date)}.`}
      />

      <DispatchEntryForm
        key={dispatch.id}
        initialData={dispatch}
        isEdit={true}
        onSuccess={handleSuccess}
        onCancel={handleCancel}
      />

      <RecordFooter id={dispatch.id} updatedAt={dispatch.updated_at} />
    </div>
  )
}

export default EditDispatch
