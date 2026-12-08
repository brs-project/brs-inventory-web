import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { InwardOutwardChart } from '@components/dashboard/InwardOutwardChart'
import { QualityPieChart } from '@components/dashboard/QualityPieChart'
import { useDashboard } from '@hooks/useDashboard'
import { useAuth } from '@hooks/useAuth'
import { canSeeMoney } from '@lib/permissions'
import { cn } from '@lib/utils'

/** Day-on-day change from real figures. Says nothing when there is nothing to compare. */
function dayChange(today: number, yesterday: number): string | undefined {
  if (yesterday <= 0) return today > 0 ? 'Nothing yesterday' : undefined
  const pct = Math.round(((today - yesterday) / yesterday) * 100)
  if (pct === 0) return 'Same as yesterday'
  return `${pct > 0 ? 'Up' : 'Down'} ${Math.abs(pct)}% from yesterday`
}

function Tile({
  label,
  value,
  unit,
  note,
  to,
  loading,
}: {
  label: string
  value: string
  unit?: string
  note?: string
  to?: string
  loading: boolean
}) {
  const body = (
    <div
      className={cn(
        'h-full rounded-md border border-slate-200 bg-white p-4',
        to && 'hover:border-indigo-300'
      )}
    >
      <p className="text-sm text-slate-600">{label}</p>
      {loading ? (
        <div className="mt-2 h-8 w-24 animate-pulse rounded bg-slate-100" />
      ) : (
        <p className="mt-1 font-mono text-3xl font-semibold text-slate-900">
          {value}
          {unit && <span className="ml-1.5 text-base font-medium text-slate-500">{unit}</span>}
        </p>
      )}
      <p className="mt-1 min-h-4 text-xs text-slate-500">{loading ? '' : note}</p>
    </div>
  )
  return to ? <Link to={to}>{body}</Link> : body
}

export function Dashboard() {
  const { data, isLoading } = useDashboard()
  const { user } = useAuth()
  const showMoney = canSeeMoney(user?.role)
  const k = data.kpis
  const mt = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <p className="text-sm text-slate-500">Today, {format(new Date(), 'EEEE dd MMMM yyyy')}</p>

      <div
        className={cn(
          'grid grid-cols-2 gap-3 sm:gap-4',
          showMoney ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
        )}
      >
        <Tile
          label="Inward today"
          value={mt(k.totalInwardToday)}
          unit="MT"
          note={dayChange(k.totalInwardToday, k.totalInwardYesterday)}
          loading={isLoading}
        />
        <Tile
          label="Dispatch today"
          value={mt(k.totalOutwardToday)}
          unit="MT"
          note={dayChange(k.totalOutwardToday, k.totalOutwardYesterday)}
          loading={isLoading}
        />
        <Tile
          label="Yard stock"
          value={mt(k.currentStock)}
          unit="MT"
          note="All inward minus all dispatch"
          loading={isLoading}
        />
        {showMoney && (
          <Tile
            label="Pending bills"
            value={String(k.pendingBills)}
            note="Waiting for an invoice rate or payment"
            to="/billing/sheet"
            loading={isLoading}
          />
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <InwardOutwardChart data={data.dailyTrend} isLoading={isLoading} />
        </div>
        <div className="lg:col-span-1">
          <QualityPieChart data={data.qualityStock} isLoading={isLoading} overDispatched={data.overDispatched} />
        </div>
      </div>
    </div>
  )
}

export default Dashboard
