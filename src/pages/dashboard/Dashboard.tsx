import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownToLine, ArrowUpFromLine, Boxes, Receipt, Truck } from 'lucide-react'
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
  icon,
  loading,
}: {
  label: string
  value: string
  unit?: string
  note?: string
  to?: string
  icon: ReactNode
  loading: boolean
}) {
  const body = (
    <div className="flex h-full items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="min-w-0">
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
      <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#ECF6F1] text-[#0F5132]">
        {icon}
      </span>
    </div>
  )
  return to ? (
    <Link to={to} className="block rounded-xl hover:bg-white/60">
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

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          label="Inward Today (MT)"
          value={mt(k.totalInwardToday)}
          icon={<ArrowDownToLine className="h-4 w-4" />}
          note={dayChange(k.totalInwardToday, k.totalInwardYesterday)}
          loading={isLoading}
        />
        <Kpi
          label="Dispatch Today (MT)"
          value={mt(k.totalOutwardToday)}
          icon={<ArrowUpFromLine className="h-4 w-4" />}
          note={dayChange(k.totalOutwardToday, k.totalOutwardYesterday)}
          loading={isLoading}
        />
        <Kpi label="Yard Stock (MT)" value={mt(k.currentStock)} icon={<Boxes className="h-4 w-4" />} note="All inward minus all dispatch" loading={isLoading} />
        {showMoney ? (
          <Kpi
            label="Pending Bills"
            value={String(k.pendingBills)}
            note="Waiting for a rate or payment"
            icon={<Receipt className="h-4 w-4" />}
            to="/inventory?tab=bills"
            loading={isLoading}
          />
        ) : (
          <Kpi label="Trucks Today" value={String(k.activeLorriesToday)} icon={<Truck className="h-4 w-4" />} note="Inward and dispatch" loading={isLoading} />
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <InwardOutwardChart data={data.dailyTrend} isLoading={isLoading} />
        </div>
        <div>
          <QualityPieChart data={data.qualityStock} isLoading={isLoading} />
        </div>
      </div>

      {data.overDispatched.length > 0 && (
        <div role="note" className="rounded-xl border border-[#F3D9A4] bg-[#FEF7E6] px-4 py-3 text-[13px] text-[#7A4A0B]">
          <p className="font-semibold">Stock does not add up for some grades</p>
          <p className="mt-0.5">
            More was sent out than received for {data.overDispatched.map((g) => `${g.name} (${g.shortBy} MT)`).join(', ')}. Yard stock already subtracts this. Check the entries before relying on it.
          </p>
        </div>
      )}
    </div>
  )
}

export default Dashboard
