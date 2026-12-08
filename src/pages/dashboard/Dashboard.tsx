import { Link } from 'react-router-dom'
import { PageHeader } from '@components/ui/PageHeader'
import { InwardOutwardChart } from '@components/dashboard/InwardOutwardChart'
import { QualityPieChart } from '@components/dashboard/QualityPieChart'
import { useDashboard } from '@hooks/useDashboard'
import { useAuth } from '@hooks/useAuth'
import { canSeeMoney } from '@lib/permissions'

/** Day-on-day change from real figures. Says nothing when there is nothing to compare. */
function dayChange(today: number, yesterday: number): string | undefined {
  if (yesterday <= 0) return today > 0 ? 'Nothing yesterday' : undefined
  const pct = Math.round(((today - yesterday) / yesterday) * 100)
  if (pct === 0) return 'Same as yesterday'
  return `${pct > 0 ? 'Up' : 'Down'} ${Math.abs(pct)}% from yesterday`
}

function Kpi({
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
    <div className="h-full px-5 py-4">
      <p className="text-[13px] text-slate-500">{label}</p>
      {loading ? (
        <div className="mt-2 h-7 w-24 animate-pulse rounded-sm bg-slate-100" />
      ) : (
        <p className="mt-1 text-[28px] font-semibold leading-tight tabular-nums text-slate-900">
          {value}
          {unit && <span className="ml-1.5 text-sm font-normal text-slate-500">{unit}</span>}
        </p>
      )}
      <p className="mt-1 min-h-4 text-xs text-slate-500">{loading ? '' : note}</p>
    </div>
  )
  return to ? (
    <Link to={to} className="block hover:bg-slate-50">
      {body}
    </Link>
  ) : (
    body
  )
}

export function Dashboard() {
  const { data, isLoading } = useDashboard()
  const { user } = useAuth()
  const showMoney = canSeeMoney(user?.role)
  const k = data.kpis
  const mt = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title="Dashboard" className="mb-0" />

      <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 bg-white lg:grid-cols-4 lg:divide-y-0">
        <Kpi
          label="Inward today"
          value={mt(k.totalInwardToday)}
          unit="MT"
          note={dayChange(k.totalInwardToday, k.totalInwardYesterday)}
          loading={isLoading}
        />
        <Kpi
          label="Dispatch today"
          value={mt(k.totalOutwardToday)}
          unit="MT"
          note={dayChange(k.totalOutwardToday, k.totalOutwardYesterday)}
          loading={isLoading}
        />
        <Kpi label="Yard stock" value={mt(k.currentStock)} unit="MT" note="All inward minus all dispatch" loading={isLoading} />
        {showMoney ? (
          <Kpi
            label="Pending bills"
            value={String(k.pendingBills)}
            note="Waiting for a rate or payment"
            to="/inventory?tab=bills"
            loading={isLoading}
          />
        ) : (
          <Kpi label="Trucks today" value={String(k.activeLorriesToday)} note="Inward and dispatch" loading={isLoading} />
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <InwardOutwardChart data={data.dailyTrend} isLoading={isLoading} />
        </div>
        <div>
          <QualityPieChart data={data.qualityStock} isLoading={isLoading} overDispatched={data.overDispatched} />
        </div>
      </div>
    </div>
  )
}

export default Dashboard
