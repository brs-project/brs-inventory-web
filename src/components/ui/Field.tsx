import type { ReactNode } from 'react'
import { FieldHint } from './FieldHint'

const LABEL_CLASS = 'block text-sm font-medium text-slate-800'

export interface FieldProps {
  label: string
  /** id of the input this label belongs to: makes it a real, clickable label. */
  htmlFor?: string
  /** For a group of radio buttons, which has no single input: the id the group points at with aria-labelledby. */
  labelId?: string
  /** Shown at the right end of the label line, for example a converted weight. */
  labelRight?: ReactNode
  /** Adds the red star. It does not validate anything. */
  required?: boolean
  /** Replaces the help text while it is set. */
  error?: string
  help?: string
  children: ReactNode
}

/** One form field: label line, control, then an error or help line. */
export function Field({ label, htmlFor, labelId, labelRight, required, error, help, children }: FieldProps) {
  const text = (
    <>
      {label}
      {required && <span className="text-red-500"> *</span>}
    </>
  )
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        {labelId ? (
          <span id={labelId} className={LABEL_CLASS}>{text}</span>
        ) : (
          <label htmlFor={htmlFor} className={LABEL_CLASS}>{text}</label>
        )}
        {labelRight}
      </div>
      {children}
      {error ? <FieldHint tone="error">{error}</FieldHint> : help ? <FieldHint>{help}</FieldHint> : null}
    </div>
  )
}
