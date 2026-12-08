import { cn } from '@lib/utils'

const TONES = {
  success: 'bg-[#2E7D4F]',
  warning: 'bg-[#B7791F]',
  danger: 'bg-[#B42318]',
  neutral: 'bg-zinc-300',
} as const

/** Status as plain text with a 6px dot. No pill, no tint. */
export function StatusText({ label, tone = 'neutral' }: { label: string; tone?: keyof typeof TONES }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm text-zinc-700">
      <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', TONES[tone])} />
      {label}
    </span>
  )
}

export function StatusDot({ active }: { active: boolean }) {
  return <StatusText label={active ? 'Active' : 'Inactive'} tone={active ? 'success' : 'neutral'} />
}
