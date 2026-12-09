import type { ReactNode } from 'react'
import { cn } from '@lib/utils'

interface PageNoticeProps {
  title: string
  children?: ReactNode
  /** Buttons or links. First one should be the primary action. */
  actions?: ReactNode
  /** Fill the screen (outside the app shell) or sit inside the page. */
  fullScreen?: boolean
  code?: string
}

/** One-sentence full-page state: 403, 404, disabled account, crash. No art. */
export function PageNotice({ title, children, actions, fullScreen, code }: PageNoticeProps) {
  return (
    <div className={cn('flex items-center justify-center px-4', fullScreen ? 'min-h-screen bg-background' : 'py-20')}>
      <div className="w-full max-w-[420px]" role="alert">
        {code && <p className="mb-1 text-sm tabular-nums text-slate-500">{code}</p>}
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        {children && <div className="mt-1.5 text-sm text-slate-600">{children}</div>}
        {actions && <div className="mt-5 flex flex-wrap items-center gap-3">{actions}</div>}
      </div>
    </div>
  )
}

export const primaryBtn =
  'inline-flex h-[38px] items-center rounded-md bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2'
export const secondaryBtn =
  'inline-flex h-[38px] items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/40'
