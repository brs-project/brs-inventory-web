import type { ReactNode } from 'react'

/** Label and value pairs, for looking at a record without editing it. An empty value shows a dash. */
export function Facts({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-slate-600">{label}</dt>
          <dd className="break-words font-medium text-slate-900">{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  )
}
