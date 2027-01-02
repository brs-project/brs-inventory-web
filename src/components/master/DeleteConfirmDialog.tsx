import { ConfirmDialog } from '@components/ui/Dialog'

interface DeleteConfirmDialogProps {
  open: boolean
  onClose: () => void
  onConfirm: () => Promise<void>
  itemName: string
  isDeleting?: boolean
}

/** The delete question of the masters, bills and dispatches. */
export function DeleteConfirmDialog({ open, onClose, onConfirm, itemName, isDeleting }: DeleteConfirmDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      danger
      busy={isDeleting}
      title={`Delete ${itemName}?`}
      message="Are you sure you want to permanently remove this record? This action cannot be undone. If you only want to stop using it, mark it inactive instead."
      confirmLabel="Yes, Delete"
      busyLabel="Deleting..."
      onConfirm={() => void onConfirm()}
      onCancel={onClose}
    />
  )
}

export default DeleteConfirmDialog
