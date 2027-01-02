import type { ComponentProps } from 'react'

/** The on or off switch at the end of a master form. Takes what react-hook-form's register gives. */
export function ActiveSwitch({ label, hint, ...input }: { label: string; hint: string } & ComponentProps<'input'>) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 rounded-lg border border-slate-200 px-3 py-2.5">
      <span>
        <span className="block text-sm font-medium text-slate-800">{label}</span>
        <span className="block text-[13px] text-slate-600">{hint}</span>
      </span>
      <input type="checkbox" {...input} className="peer sr-only" aria-label={label} />
      <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full bg-slate-400 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-primary peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2" />
    </label>
  )
}
