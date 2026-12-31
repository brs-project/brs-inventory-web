import { cn } from '@lib/utils'

const TONES = {
  /** Finished: received, paid, matches. */
  done: { chip: 'bg-green-100 text-green-800', dot: 'bg-green-700' },
  /** Waiting for someone. */
  waiting: { chip: 'bg-amber-100 text-amber-800', dot: 'bg-amber-700' },
  /** Draft or cancelled: it does not count. */
  off: { chip: 'bg-slate-100 text-slate-700', dot: 'bg-slate-500' },
  /** Something is wrong. */
  problem: { chip: 'bg-red-100 text-red-800', dot: 'bg-red-600' },
} as const
export type BadgeTone = keyof typeof TONES

/** The one status mark. The word always says it; the colour only helps. */
export function Badge({ tone, children }: { tone: BadgeTone; children: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-medium', TONES[tone].chip)}>
      <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', TONES[tone].dot)} />
      {children}
    </span>
  )
}
