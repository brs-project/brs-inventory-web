import { cn } from '@lib/utils'

interface TabsProps<T extends string> {
  label: string
  tabs: ReadonlyArray<{ id: T; label: string }>
  active: T
  onChange: (id: T) => void
}

/** Underlined tabs across the page. On a phone the row scrolls by itself. */
export function Tabs<T extends string>({ label, tabs, active, onChange }: TabsProps<T>) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-5 overflow-x-auto [scrollbar-width:none] border-b border-slate-200 print:hidden">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            'inline-flex h-11 shrink-0 cursor-pointer items-center whitespace-nowrap border-b-2 px-0.5 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary md:h-10',
            active === t.id ? 'border-primary font-semibold text-slate-900' : 'border-transparent text-slate-600 hover:text-slate-900'
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}
