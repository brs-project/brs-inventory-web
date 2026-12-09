import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck, Download, FileText, Info, Leaf, PackageOpen, Truck, Warehouse } from 'lucide-react'
import { PageHeader } from '@components/ui/PageHeader'
import { InwardOutwardChart } from '@components/dashboard/InwardOutwardChart'
import { QualityPieChart } from '@components/dashboard/QualityPieChart'
import { useDashboard } from '@hooks/useDashboard'
import { useAuth } from '@hooks/useAuth'
import { canSeeMoney } from '@lib/permissions'
import { exportToCSV } from '@lib/exportCSV'

/** Day-on-day change from real figures. Says nothing when there is nothing to compare. */
function dayChange(today: number, yesterday: number): string | undefined {
  if (yesterday <= 0) return today > 0 ? 'Nothing yesterday' : undefined
  const pct = Math.round(((today - yesterday) / yesterday) * 100)
  if (pct === 0) return 'Same as yesterday'
  return `${pct > 0 ? 'Up' : 'Down'} ${Math.abs(pct)}% from yesterday`
}

type Tone = 'green' | 'blue' | 'purple' | 'amber'
const TONES: Record<Tone, { card: string; bar: string; chip: string; scene: string }> = {
  green: { card: 'from-[#ECFDF5]', bar: 'border-b-[#16A34A]', chip: 'bg-[#D1FAE5] text-[#047857]', scene: 'text-[#10B981]' },
  blue: { card: 'from-[#EFF6FF]', bar: 'border-b-[#3B82F6]', chip: 'bg-[#DBEAFE] text-[#1D4ED8]', scene: 'text-[#3B82F6]' },
  purple: { card: 'from-[#F5F3FF]', bar: 'border-b-[#8B5CF6]', chip: 'bg-[#EDE9FE] text-[#6D28D9]', scene: 'text-[#8B5CF6]' },
  amber: { card: 'from-[#FFF7ED]', bar: 'border-b-[#F59E0B]', chip: 'bg-[#FEF3C7] text-[#B45309]', scene: 'text-[#F59E0B]' },
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** Soft line drawings in the card corner. Decoration only, kept faint and out of the text's way. */
function Scene({ kind, tone }: { kind: 'in' | 'out' | 'yard' | 'bill'; tone: Tone }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 70"
      className={`pointer-events-none absolute -right-1 top-0 h-[66px] w-[112px] opacity-[0.22] ${TONES[tone].scene}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === 'in' && (
        <>
          <path d="M20 46h58V24H20zM78 31h14l8 9v6H78z" />
          <circle cx="36" cy="50" r="5" />
          <circle cx="90" cy="50" r="5" />
          <path d="M52 6v12m-6-5 6 6 6-6" />
        </>
      )}
      {kind === 'out' && (
        <>
          <path d="M20 46h58V24H20zM78 31h14l8 9v6H78z" />
          <circle cx="36" cy="50" r="5" />
          <circle cx="90" cy="50" r="5" />
          <path d="M52 18V6m-6 5 6-6 6 6" />
        </>
      )}
      {kind === 'yard' && (
        <>
          <path d="M14 50 38 24l20 26M44 50l24-30 24 30M10 50h100" />
          <path d="M60 50v-8h14v8" />
        </>
      )}
      {kind === 'bill' && (
        <>
          <path d="M34 8h40l12 12v38H34z" />
          <path d="M74 8v12h12M44 32h32M44 42h32M44 52h20" />
        </>
      )}
    </svg>
  )
}

function Kpi({
  label,
  value,
  unit,
  note,
  to,
  icon,
  scene,
  tone,
  loading,
}: {
  label: string
  value: string
  unit?: string
  note?: string
  to?: string
  icon: ReactNode
  scene: 'in' | 'out' | 'yard' | 'bill'
  tone: Tone
  loading: boolean
}) {
  const body = (
    <div className={`relative h-full overflow-hidden rounded-xl border border-b-[3px] border-slate-200 bg-gradient-to-br ${TONES[tone].card} to-white p-5 shadow-xs ${TONES[tone].bar}`}>
      <Scene kind={scene} tone={tone} />
      <div className="relative flex items-center gap-2 text-[13px] text-slate-500">
        <span aria-hidden="true" className={`flex h-7 w-7 items-center justify-center rounded-lg ${TONES[tone].chip}`}>
          {icon}
        </span>
        {label}
      </div>
      {loading ? (
        <div className="relative mt-3 h-8 w-28 animate-pulse rounded-sm bg-slate-100" />
      ) : (
        <p className="relative mt-3 text-[28px] font-semibold leading-tight tabular-nums text-slate-900">
          {value}
          {unit && <span className="ml-1.5 text-sm font-normal text-slate-500">{unit}</span>}
        </p>
      )}
      <p className="relative mt-1 min-h-4 text-xs tabular-nums text-slate-500">{loading ? '' : note}</p>
    </div>
  )
  return to ? (
    <Link to={to} className="block rounded-xl hover:opacity-95">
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

  const handleExport = () => {
    const rows = [
      { metric: 'Inward today', value: k.totalInwardToday.toFixed(3), unit: 'MT' },
      { metric: 'Dispatch today', value: k.totalOutwardToday.toFixed(3), unit: 'MT' },
      { metric: 'Yard stock', value: k.currentStock.toFixed(3), unit: 'MT' },
      { metric: 'Pending bills', value: String(k.pendingBills), unit: 'bills' },
      ...data.qualityStock.map((g) => ({ metric: `Stock: ${g.name}`, value: g.value.toFixed(3), unit: 'MT' })),
    ]
    exportToCSV(rows, `dashboard-${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}`, [
      { key: 'metric', label: 'Metric' },
      { key: 'value', label: 'Value' },
      { key: 'unit', label: 'Unit' },
    ])
  }

  const reconciled = !isLoading && data.overDispatched.length === 0

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        title="Dashboard"
        titleAccent={<Leaf aria-hidden="true" className="h-5 w-5 text-[#65A30D]" />}
        subtitle="Real-time scrap inventory, movement, and weighbridge metrics"
        className="mb-0"
        actions={
          showMoney ? (
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex h-[38px] cursor-pointer items-center gap-2 rounded-lg bg-[#0F5132] px-4 text-sm font-medium text-white shadow-sm hover:bg-[#0B3D26]"
            >
              <Download aria-hidden="true" className="h-4 w-4" />
              Export Report
            </button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label="Inward Today"
          value={mt(k.totalInwardToday)}
          unit="MT"
          icon={<PackageOpen className="h-4 w-4" />}
          scene="in"
          tone="green"
          note={`${plural(k.inwardTripsToday, 'vehicle')} weighed in${dayChange(k.totalInwardToday, k.totalInwardYesterday) ? ` · ${dayChange(k.totalInwardToday, k.totalInwardYesterday)}` : ''}`}
          loading={isLoading}
        />
        <Kpi
          label="Dispatch Today"
          value={mt(k.totalOutwardToday)}
          unit="MT"
          icon={<Truck className="h-4 w-4" />}
          scene="out"
          tone="blue"
          note={`${plural(k.outwardTripsToday, 'vehicle')} dispatched${dayChange(k.totalOutwardToday, k.totalOutwardYesterday) ? ` · ${dayChange(k.totalOutwardToday, k.totalOutwardYesterday)}` : ''}`}
          loading={isLoading}
        />
        <Kpi
          label="Yard Stock"
          value={mt(k.currentStock)}
          unit="MT"
          icon={<Warehouse className="h-4 w-4" />}
          scene="yard"
          tone="purple"
          note="Total inward minus total dispatch"
          loading={isLoading}
        />
        {showMoney ? (
          <Kpi
            label="Pending Bills"
            value={String(k.pendingBills)}
            unit="pending"
            icon={<FileText className="h-4 w-4" />}
            scene="bill"
            tone="amber"
            note="Waiting for a rate or payment"
            to="/inventory?tab=bills"
            loading={isLoading}
          />
        ) : (
          <Kpi
            label="Trucks Today"
            value={String(k.activeLorriesToday)}
            icon={<Truck className="h-4 w-4" />}
            scene="bill"
            tone="amber"
            note="Inward and dispatch"
            loading={isLoading}
          />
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

      {!isLoading && data.overDispatched.length > 0 && (
        <div role="note" className="flex gap-3 rounded-xl border border-[#F3D9A4] bg-[#FEF7E6] px-4 py-3 text-[13px] text-[#7A4A0B]">
          <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Stock does not add up for some grades</p>
            <p className="mt-0.5">
              More was sent out than received for {data.overDispatched.map((g) => `${g.name} (${g.shortBy} MT)`).join(', ')}. Yard stock already subtracts this. Check the entries before relying on it.
            </p>
          </div>
        </div>
      )}
      {reconciled && (
        <div role="note" className="flex gap-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-[13px] text-[#065F46]">
          <CircleCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Stock reconciles</p>
            <p className="mt-0.5">Every grade has received at least as much as it has dispatched.</p>
          </div>
        </div>
      )}
    </div>
  )
}

export default Dashboard
