import { cn } from '@lib/utils'

const TONES = {
  success: { dot: 'bg-[#15803D]', chip: 'bg-[#DCFCE7] text-[#15803D]' },
  warning: { dot: 'bg-[#B45309]', chip: 'bg-[#FEF3C7] text-[#B45309]' },
  danger: { dot: 'bg-[#B42318]', chip: 'bg-[#FEE2E2] text-[#B42318]' },
  neutral: { dot: 'bg-[#64748B]', chip: 'bg-[#F1F5F9] text-[#64748B]' },
} as const

/** Status as a dot and a label on a soft tint. Always reads as text first. */
export function StatusText({ label, tone = 'neutral' }: { label: string; tone?: keyof typeof TONES }) {
  const t = TONES[tone]
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[13px] font-medium', t.chip)}>
      <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', t.dot)} />
      {label}
    </span>
  )
}

export function StatusDot({ active }: { active: boolean }) {
  return <StatusText label={active ? 'Active' : 'Inactive'} tone={active ? 'success' : 'neutral'} />
}
