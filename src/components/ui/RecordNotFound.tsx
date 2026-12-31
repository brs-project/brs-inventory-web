import { Link } from 'react-router-dom'
import { button, card } from './styles'
import { cn } from '@lib/utils'

interface RecordNotFoundProps {
  title: string
  children: React.ReactNode
  back: { to: string; label: string }
}

/** A page for a record that is not there any more, with the way back to its list. */
export function RecordNotFound({ title, children, back }: RecordNotFoundProps) {
  return (
    <div className={cn(card, 'px-4 py-10 text-center')}>
      <h1 className="text-base font-semibold text-slate-900">{title}</h1>
      <p className="mx-auto mt-1 max-w-xl text-sm text-slate-600">{children}</p>
      <Link to={back.to} className={button('main', 'mt-4')}>{back.label}</Link>
    </div>
  )
}
