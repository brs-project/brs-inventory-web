import { Loader2 } from 'lucide-react'
import { button } from '@components/ui/styles'

export interface FormActionsProps {
  isSaving: boolean
  isEditing?: boolean
  /** Left out while editing: clearing would wipe a saved entry's details. */
  onClear?: () => void
  /** Leaves without saving. */
  onCancel?: () => void
  onSaveDraft: () => void
  onSaveCompleted: () => void
}

export function FormActions({
  isSaving,
  isEditing = false,
  onClear,
  onCancel,
  onSaveDraft,
  onSaveCompleted,
}: FormActionsProps) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {onClear && (
        <button type="button" disabled={isSaving} onClick={onClear} className={button('outline', 'mr-auto')}>Clear Form</button>
      )}
      {onCancel && <button type="button" disabled={isSaving} onClick={onCancel} className={button()}>Cancel</button>}
      <button type="button" disabled={isSaving} onClick={onSaveDraft} className={button()}>
        {isEditing ? 'Save Draft Changes' : 'Save as Draft'}
      </button>
      <button type="button" disabled={isSaving} onClick={onSaveCompleted} className={button('main')}>
        {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {isSaving ? (isEditing ? 'Updating...' : 'Submitting...') : isEditing ? 'Update Transaction' : 'Save & Submit'}
      </button>
    </div>
  )
}

export default FormActions
