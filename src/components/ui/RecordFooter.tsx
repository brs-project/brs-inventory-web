import { formatISTDateTime } from '@lib/dateUtils'

/** The small print under an edit form: which record this is, and when it last changed. */
export function RecordFooter({ id, updatedAt }: { id: string; updatedAt: string }) {
  return (
    <p className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-[13px] text-slate-600">
      <span className="min-w-0 break-all">Record ID: <span className="font-id text-slate-800">{id}</span></span>
      <span>Last updated: {formatISTDateTime(updatedAt)}</span>
    </p>
  )
}
