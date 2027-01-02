import { useState } from 'react'
import { RATE_MESSAGE } from '@components/master/GradeModal'
import { Field } from '@components/ui/Field'
import { button, card, input } from '@components/ui/styles'
import { cn } from '@lib/utils'

interface AddGradeRowProps {
  nextCode: string
  showRate: boolean
  onAdd: (data: {
    quality_code: string
    quality_name: string
    category: string
    unit_of_measure: string
    hsn_code: string
    default_rate_per_kg: number | null
    description: string
    is_active: boolean
  }) => Promise<unknown>
}

/** One-line "Add grade" form that sits above the grades table. */
export function AddGradeRow({ nextCode, showRate, onAdd }: AddGradeRowProps) {
  const [name, setName] = useState('')
  const [hsn, setHsn] = useState('7204')
  const [rate, setRate] = useState('')
  const [error, setError] = useState('')
  const [hsnError, setHsnError] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setHsnError(false)
    if (!name.trim()) {
      setError('Enter the grade name.')
      return
    }
    // Required, as in the full grade form. A blank is never saved as 7204.
    if (!hsn.trim()) {
      setError('Enter the HSN code.')
      setHsnError(true)
      return
    }
    const typed = showRate ? rate.trim() : ''
    if (typed && !(Number(typed) > 0)) {
      setError(RATE_MESSAGE)
      return
    }
    setError('')
    setBusy(true)
    try {
      await onAdd({
        quality_code: nextCode,
        quality_name: name.trim(),
        category: 'Scrap',
        unit_of_measure: 'MT',
        hsn_code: hsn.trim(),
        default_rate_per_kg: typed ? Number(typed) : null,
        description: '',
        is_active: true,
      })
      setName('')
      setRate('')
    } catch {
      // the hook already shows the error
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className={cn(card, 'p-3')} aria-label="Add grade">
      <div className="grid grid-cols-2 items-end gap-3 md:flex">
        <div className="col-span-2 md:flex-1">
          <Field label="Grade name" htmlFor="new-grade-name">
            <input id="new-grade-name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!error && !hsnError} aria-describedby={error && !hsnError ? 'new-grade-error' : undefined} className={input(!!error && !hsnError)} />
          </Field>
        </div>
        <div className="md:w-28">
          <Field label="HSN" htmlFor="new-grade-hsn">
            <input id="new-grade-hsn" value={hsn} onChange={(e) => setHsn(e.target.value)} inputMode="numeric" aria-invalid={hsnError} aria-describedby={hsnError ? 'new-grade-error' : undefined} className={input(hsnError, 'tabular-nums')} />
          </Field>
        </div>
        {showRate && (
          <div className="md:w-40">
            <Field label="Default rate (₹/kg)" htmlFor="new-grade-rate">
              <input id="new-grade-rate" value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" className={input(false, 'text-right tabular-nums')} />
            </Field>
          </div>
        )}
        <button type="submit" disabled={busy} className={button('main', 'col-span-2 md:h-10')}>
          Add grade
        </button>
      </div>
      {error && <p id="new-grade-error" className="mt-1.5 text-sm text-red-700">{error}</p>}
    </form>
  )
}
