import type { ReactNode } from 'react'
import { Field } from '@components/ui/Field'
import { AGREED_RATE_HELP, AGREED_RATE_LABEL } from '@lib/adminFieldLabels'

/** Admin only: the label and help around the Agreed rate input. Render it behind showAgreedRate. */
export function AgreedRateField({ help, children }: { help?: string; children: ReactNode }) {
  return (
    <Field label={AGREED_RATE_LABEL} help={help ?? AGREED_RATE_HELP}>
      {children}
    </Field>
  )
}
