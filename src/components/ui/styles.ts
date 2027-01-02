import { cn } from '@lib/utils'

/** The shared look, as class lists. 36px high controls, 44px on phones (under 768px). */
const BUTTON = {
  /** One per screen: the main action, at the far right. */
  main: 'border border-primary bg-primary text-white hover:bg-primary-700',
  /** Everything else, Export and Print included. */
  outline: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50',
  /** Deleting, and nothing else. */
  delete: 'border border-red-600 bg-red-600 text-white hover:bg-red-700',
} as const
const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1'

export const button = (kind: keyof typeof BUTTON = 'outline', extra?: string) =>
  cn('inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-4 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 md:h-9', FOCUS, BUTTON[kind], extra)

/** A square button that holds only an icon. Give it an aria-label or a title. */
export const iconButton = (extra?: string) =>
  cn('inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 md:h-9 md:w-9', FOCUS, extra)

/** A text, number or date box. */
export const input = (invalid = false, extra?: string) =>
  cn(
    'h-11 w-full rounded-lg border bg-white px-3 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 md:h-10',
    invalid ? 'border-red-500 focus:border-red-600 focus:ring-red-600/25' : 'border-slate-300 focus:border-primary focus:ring-primary/25',
    extra
  )

/** One of a few choices side by side, inside a box with choices. Only one is on. */
export const choices = 'flex h-11 w-full overflow-hidden rounded-lg border border-slate-300 md:h-10'
export const choice = (on: boolean) =>
  cn(
    'flex flex-1 cursor-pointer items-center justify-center gap-1.5 px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60',
    on ? 'bg-primary-50 font-semibold text-primary shadow-[inset_0_0_0_1px_#0F5132]' : 'bg-white font-medium text-slate-700 hover:bg-slate-50'
  )

/** A day in the small calendars. */
export const day = (state: 'off' | 'on' | 'today' | 'plain') =>
  cn(
    'flex h-10 w-full items-center justify-center rounded-md text-sm md:h-8',
    { off: 'cursor-not-allowed text-slate-400', on: 'cursor-pointer bg-primary font-semibold text-white', today: 'cursor-pointer border border-primary font-semibold text-primary hover:bg-primary-50', plain: 'cursor-pointer text-slate-800 hover:bg-slate-100' }[state]
  )

/** A box on the page: a table, a form, a message. */
export const card = 'rounded-xl border border-slate-200 bg-white'

/** Tables: 14px, figures on the right, the last column stays in view while the rest scrolls inside its own box. */
export const table = {
  scroll: 'overflow-x-auto',
  root: 'w-full text-left text-sm text-slate-900',
  head: 'border-b border-slate-200 bg-slate-50 text-slate-700',
  th: 'whitespace-nowrap px-2.5 py-2.5 font-medium first:pl-4',
  row: 'group border-b border-slate-100 hover:bg-slate-50',
  td: 'px-2.5 py-1.5 align-middle first:pl-4',
  foot: 'bg-slate-50 font-semibold',
  number: 'whitespace-nowrap text-right tabular-nums',
  /** On the table, with data-label on the cells: each row is a card on a phone (index.css). */
  cards: 'cards',
  /** The last column, over the other cells when they scroll. Needs a background. */
  pinned: 'sticky right-0 shadow-[-1px_0_0_#DCE6E2] print:static print:shadow-none',
} as const
