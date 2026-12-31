import { Badge, type BadgeTone } from './Badge'

const TONES = { success: 'done', warning: 'waiting', danger: 'problem', neutral: 'off' } as const satisfies Record<string, BadgeTone>

/** The shared status mark, under the names the older screens use. */
export function StatusText({ label, tone = 'neutral' }: { label: string; tone?: keyof typeof TONES }) {
  return <Badge tone={TONES[tone]}>{label}</Badge>
}

export function StatusDot({ active }: { active: boolean }) {
  return <StatusText label={active ? 'Active' : 'Inactive'} tone={active ? 'success' : 'neutral'} />
}
