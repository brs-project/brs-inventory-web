import { useState } from 'react'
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
    default_rate_per_kg: number
    description: string
    is_active: boolean
  }) => Promise<unknown>
}

const field =
  'h-[38px] rounded-lg border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30 focus:border-indigo-600'

/** One-line "Add grade" form that sits above the grades table. */
export function AddGradeRow({ nextCode, showRate, onAdd }: AddGradeRowProps) {
  const [name, setName] = useState('')
  const [hsn, setHsn] = useState('7204')
  const [rate, setRate] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      setError('Enter the grade name.')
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
        hsn_code: hsn.trim() || '7204',
        default_rate_per_kg: showRate ? Number(rate) || 0 : 0,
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
    <form onSubmit={submit} className="rounded-md border border-zinc-200 bg-white p-3" aria-label="Add grade">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-sm text-zinc-600">
          Grade name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Heavy melting"
            aria-invalid={!!error}
            className={cn(field, error && 'border-red-600')}
          />
        </label>
        <label className="flex w-28 flex-col gap-1 text-sm text-zinc-600">
          HSN
          <input value={hsn} onChange={(e) => setHsn(e.target.value)} inputMode="numeric" className={cn(field, 'tabular-nums')} />
        </label>
        {showRate && (
          <label className="flex w-36 flex-col gap-1 text-sm text-zinc-600">
            Default rate (₹/kg)
            <input
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              inputMode="decimal"
              className={cn(field, 'text-right tabular-nums')}
            />
          </label>
        )}
        <button
          type="submit"
          disabled={busy}
          className="h-[38px] rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:opacity-60"
        >
          Add grade
        </button>
      </div>
      {error && <p className="mt-1.5 text-sm text-red-600">{error}</p>}
    </form>
  )
}
