import { Field } from '@components/ui/Field'
import { choice, choices } from '@components/ui/styles'

export interface StatusToggleProps {
  value: 'completed' | 'draft'
  onChange: (value: 'completed' | 'draft') => void
  disabled?: boolean
}

export function StatusToggle({ value, onChange, disabled = false }: StatusToggleProps) {
  return (
    <Field label="Record status" labelId="inward-status-label">
      <div role="group" aria-labelledby="inward-status-label" className={choices}>
        {([['draft', 'Draft'], ['completed', 'Completed']] as const).map(([id, word]) => (
          <button key={id} type="button" disabled={disabled} aria-pressed={value === id} onClick={() => onChange(id)} className={choice(value === id)}>
            {word}
          </button>
        ))}
      </div>
    </Field>
  )
}

export default StatusToggle
