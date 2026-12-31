import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { iconButton } from '@components/ui/styles'
import { useAuth } from '@hooks/useAuth'
import { canSeeMoney } from '@lib/permissions'

const STEPS = [
  { title: 'Truck arrives', text: 'Enter the lorry no., pick the supplier and the grade.' },
  { title: 'Weigh it', text: 'Type the gross weight (loaded), then the tare weight (empty). Known lorries bring back their last tare.' },
  { title: 'Take off the dirt', text: 'Type any moisture or dirt deduction in kg. The net weight updates by itself.' },
  { title: 'Save and print', text: 'Press Save, then Print slip. The form clears for the next truck.' },
]

/** One-screen help. Opens from the header link; it is not a tour or a banner. */
export function HowItWorksPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth()
  const showMoney = canSeeMoney(user?.role)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 print:hidden" role="dialog" aria-modal="true" aria-label="How it works">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden="true" />
      <aside className="absolute right-0 top-0 h-full w-full max-w-md overflow-y-auto border-l border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between">
          <h2 className="text-base font-semibold text-slate-900">How it works</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={iconButton('-mr-2 -mt-2')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ol className="mt-5 space-y-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-[13px] font-semibold text-white">
                {i + 1}
              </span>
              <div>
                <p className="text-sm font-medium text-slate-900">{s.title}</p>
                <p className="text-sm text-slate-600">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>

        <h3 className="mt-7 text-sm font-semibold text-slate-900">Net weight</h3>
        <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-sm text-slate-800">
          <p>Net = Gross − Tare − Deduction</p>
          <p className="mt-2">12.500 − 9.080 − 0.010 = <strong>3.410 MT</strong></p>
          <p className="text-[13px] text-slate-600">3.410 MT is 3,410 kg. A deduction of 10 kg is 0.010 MT.</p>
        </div>

        {showMoney && (
          <>
            <h3 className="mt-6 text-sm font-semibold text-slate-900">Amount to pay</h3>
            <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-sm text-slate-800">
              <p>Difference = Agreed rate − Invoice rate</p>
              <p>Amount = Difference × kg</p>
              <p className="mt-2">(₹32 − ₹30) × 3,410 kg = <strong>₹6,820</strong></p>
              <p className="text-[13px] text-slate-600">
                Positive: you pay the supplier. Negative: the supplier owes you.
              </p>
            </div>
          </>
        )}
      </aside>
    </div>
  )
}
