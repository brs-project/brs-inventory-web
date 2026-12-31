import { Field } from '@components/ui/Field'
import { FIELD_LABELS } from '@lib/fieldLabels'
import { DISPATCH_STATUS } from '@lib/entryStatus'
import { choice, choices } from '@components/ui/styles'

export type DispatchStatus = 'dispatched' | 'draft' | 'cancelled'

export interface DispatchStatusControlProps {
  value: DispatchStatus
  onChange: (status: DispatchStatus) => void
  disabled?: boolean
  className?: string
}

export function DispatchStatusControl({
  value,
  onChange,
  disabled = false,
  className,
}: DispatchStatusControlProps) {
  return (
    <div className={className}>
      <Field label={FIELD_LABELS.status}>
        <div className={choices}>
          {(['dispatched', 'draft', 'cancelled'] as const).map((s) => (
            <button key={s} type="button" disabled={disabled} aria-pressed={value === s} onClick={() => onChange(s)} className={choice(value === s)}>
              {DISPATCH_STATUS[s].word}
            </button>
          ))}
        </div>
      </Field>
    </div>
  )
}

export default DispatchStatusControl
