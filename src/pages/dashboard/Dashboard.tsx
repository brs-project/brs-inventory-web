import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CircleCheck, Download, FileText, Info, Leaf, Truck, Warehouse } from 'lucide-react'
import { PageHeader } from '@components/ui/PageHeader'
import { InwardOutwardChart } from '@components/dashboard/InwardOutwardChart'
import { QualityPieChart } from '@components/dashboard/QualityPieChart'
import { DirectorOverview } from '@components/dashboard/DirectorOverview'
import { useDashboard } from '@hooks/useDashboard'
import { useAuth } from '@hooks/useAuth'
import { canSeeMoney, STOCK_REPORT_ROLES } from '@lib/permissions'
import { exportToCSV } from '@lib/exportCSV'
import { formatStockMt } from '@lib/stockSummary'

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

/** Small 16px inbound lorry icon for the Inward Today card header. */
function InwardIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 7h9v6H2zM11 9h3.5l2.5 2.5V13h-6" />
      <circle cx="5.5" cy="14.5" r="1.5" />
      <circle cx="14" cy="14.5" r="1.5" />
      <path d="M6.5 2.5v3.5m-1.8-1.5L6.5 6l1.8-1.5" />
    </svg>
  )
}

/** Small 16px outbound lorry icon for the Dispatch Today card header. */
function OutboundIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7h9v6H3zM12 9h3.5l2.5 2.5V13h-6" />
      <circle cx="6.5" cy="14.5" r="1.5" />
      <circle cx="15" cy="14.5" r="1.5" />
      <path d="M7.5 5.5V2M5.7 3.8 7.5 2l1.8 1.8" />
    </svg>
  )
}

type SceneKind = 'in' | 'out' | 'yard' | 'bill' | 'trucks'

/** Subtle line-art illustration anchored in the bottom-right corner, clear of all text. */
function Scene({ kind, color }: { kind: SceneKind; color: string }) {
  const truckArt = (facing: 'in' | 'out') => (
    <g transform={facing === 'in' ? 'translate(96 0) scale(-1 1)' : undefined}>
      {/* Cargo body */}
      <rect x="8" y="22" width="46" height="24" rx="2" fill={color} fillOpacity="0.22" stroke={color} strokeWidth="1.75" />
      <path d="M16 22v24M32 22v24" stroke={color} strokeWidth="1.3" strokeOpacity="0.7" />
      {/* Cab */}
      <path d="M54 27h16l10 8v11H54V27z" fill={color} fillOpacity="0.32" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M58 30h9l6 5h-15v-5z" fill="#fff" fillOpacity="0.65" stroke={color} strokeWidth="1.2" strokeLinejoin="round" />
      {/* Chassis & wheels */}
      <path d="M6 46h76" stroke={color} strokeWidth="1.6" />
      <circle cx="22" cy="49" r="5" fill="#fff" fillOpacity="0.85" stroke={color} strokeWidth="1.75" />
      <circle cx="22" cy="49" r="1.8" fill={color} />
      <circle cx="42" cy="49" r="5" fill="#fff" fillOpacity="0.85" stroke={color} strokeWidth="1.75" />
      <circle cx="42" cy="49" r="1.8" fill={color} />
      <circle cx="69" cy="49" r="5" fill="#fff" fillOpacity="0.85" stroke={color} strokeWidth="1.75" />
      <circle cx="69" cy="49" r="1.8" fill={color} />
    </g>
  )

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 96 60"
      className="pointer-events-none absolute bottom-2.5 right-3 h-[44px] w-[70px] opacity-[0.27]"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === 'in' && (
        <>
          {truckArt('in')}
          <path d="M30 8v9m-4-3.5L30 17.5l4-4" stroke={color} strokeWidth="1.8" />
        </>
      )}
      {(kind === 'out' || kind === 'trucks') && (
        <>
          {truckArt('out')}
          {kind === 'out' && <path d="M2 27h8M4 33h6" stroke={color} strokeWidth="1.6" />}
        </>
      )}
      {kind === 'yard' && (
        <>
          <path d="M10 26 48 10l38 16v26H10V26z" fill={color} fillOpacity="0.18" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
          <path d="M6 27 48 9l42 18" stroke={color} strokeWidth="1.85" />
          <rect x="28" y="32" width="40" height="20" rx="1" fill="#fff" fillOpacity="0.55" stroke={color} strokeWidth="1.5" />
          <path d="M28 38h40M28 44h40M6 52h84" stroke={color} strokeWidth="1.4" />
        </>
      )}
      {kind === 'bill' && (
        <>
          <rect x="30" y="10" width="42" height="44" rx="3" fill={color} fillOpacity="0.18" stroke={color} strokeWidth="1.5" />
          <path d="M24 6h32l10 10v34a2 2 0 0 1-2 2H24a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z" fill="#fff" fillOpacity="0.65" stroke={color} strokeWidth="1.75" strokeLinejoin="round" />
          <path d="M56 6v10h10M30 24h24M30 32h28M30 40h18" stroke={color} strokeWidth="1.65" />
        </>
      )}
    </svg>
  )
}

type Tone = 'in' | 'out' | 'yard' | 'bill'

const TONES: Record<Tone, { bg: string; border: string; bar: string; barTo: string; iconFg: string }> = {
  in: {
    bg: 'linear-gradient(135deg, #FFFFFF 0%, #F3FBF7 52%, #E8F6EE 100%)',
    border: '#CDE7D8',
    bar: '#16A34A',
    barTo: '#10B981',
    iconFg: '#15803D',
  },
  out: {
    bg: 'linear-gradient(135deg, #FFFFFF 0%, #F2FAFC 52%, #E6F5F9 100%)',
    border: '#C7E5EE',
    bar: '#0284C7',
    barTo: '#0EA5E9',
    iconFg: '#0369A1',
  },
  yard: {
    bg: 'linear-gradient(135deg, #FFFFFF 0%, #F5F6FC 52%, #ECEEFB 100%)',
    border: '#D4D8F3',
    bar: '#4F46E5',
    barTo: '#6366F1',
    iconFg: '#4338CA',
  },
  bill: {
    bg: 'linear-gradient(135deg, #FFFFFF 0%, #FFFDF7 52%, #FEF7E6 100%)',
    border: '#F3DFB3',
    bar: '#D97706',
    barTo: '#F59E0B',
    iconFg: '#B45309',
  },
}

function Kpi({
  label,
  value,
  unit,
  note,
  noteTone = 'muted',
  to,
  icon,
  tone,
  scene,
  loading,
}: {
  label: string
  value: string
  unit?: string
  note?: string
  noteTone?: 'muted' | 'amber'
  to?: string
  icon: ReactNode
  tone: Tone
  scene: SceneKind
  loading: boolean
}) {
  const t = TONES[tone]
  const body = (
    <div
      className="relative h-full overflow-hidden rounded-xl border p-5 pb-6 shadow-sm shadow-slate-900/5 transition-shadow"
      style={{ background: t.bg, borderColor: t.border }}
    >
      <Scene kind={scene} color={t.bar} />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-1"
        style={{ background: `linear-gradient(90deg, ${t.bar} 0%, ${t.barTo} 100%)` }}
      />
      <div className="relative z-10 flex items-center gap-2 text-[13px] font-semibold text-[#1E293B]">
        <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center" style={{ color: t.iconFg }}>
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </div>
      {loading ? (
        <div className="relative z-10 mt-3 h-8 w-28 animate-pulse rounded-sm bg-slate-200/60" />
      ) : (
        <p className="relative z-10 mt-2.5 whitespace-nowrap text-[26px] font-bold leading-tight tracking-tight tabular-nums text-slate-900 2xl:text-[28px]">
          {value}
          {unit && (
            <span
              className={`ml-1.5 ${
                unit === 'MT'
                  ? 'text-sm font-semibold text-slate-600'
                  : 'text-[20px] font-bold text-slate-800 2xl:text-[22px]'
              }`}
            >
              {unit}
            </span>
          )}
        </p>
      )}
      <p
        className={`relative z-10 mt-1.5 min-h-4 max-w-[calc(100%-4.5rem)] text-xs font-medium tabular-nums ${
          noteTone === 'amber' ? 'text-[#B45309]' : 'text-[#64748B]'
        }`}
      >
        {loading ? '' : note}
      </p>
    </div>
  )
  return to ? (
    <Link to={to} className="block rounded-xl transition-shadow hover:shadow-md focus-visible:outline-none">
      {body}
    </Link>
  ) : (
    body
  )
}

export function Dashboard() {
  const { data, stock, isLoading } = useDashboard()
  const { user } = useAuth()
  const showMoney = canSeeMoney(user?.role)
  const canCheckStock = STOCK_REPORT_ROLES.some((r) => r === user?.role)
  const k = data.kpis
  const mt = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

  const withStock = stock.grades.filter((g) => g.closingMt !== 0)
  const belowZero = stock.grades.filter((g) => g.closingMt < 0)

  const handleExport = () => {
    const rows = [
      { metric: 'Inward today', value: k.totalInwardToday.toFixed(3), unit: 'MT' },
      { metric: 'Dispatch today', value: k.totalOutwardToday.toFixed(3), unit: 'MT' },
      { metric: 'Yard stock', value: stock.totalMt === null ? 'Not available' : stock.totalMt.toFixed(3), unit: 'MT' },
      { metric: 'Pending bills', value: k.pendingBills === null ? 'Not available' : String(k.pendingBills), unit: 'bills' },
      ...withStock.map((g) => ({ metric: `Stock: ${g.gradeName}`, value: g.closingMt.toFixed(3), unit: 'MT' })),
    ]
    exportToCSV(rows, `dashboard-${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}`, [
      { key: 'metric', label: 'Metric' },
      { key: 'value', label: 'Value' },
      { key: 'unit', label: 'Unit' },
    ])
  }

  const charts = (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <InwardOutwardChart data={data.dailyTrend} isLoading={isLoading} />
      </div>
      <div>
        <QualityPieChart data={withStock} totalMt={stock.totalMt} isLoading={stock.isLoading} error={stock.error} onRetry={stock.retry} />
      </div>
    </div>
  )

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
              className="inline-flex h-[38px] cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-[#0F5132] hover:border-[#0F5132] hover:bg-[#ECF6F1]"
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
          icon={<InwardIcon />}
          tone="in"
          scene="in"
          note={`${plural(k.inwardTripsToday, 'vehicle')} weighed`}
          to="/inventory?tab=inward"
          loading={isLoading}
        />
        <Kpi
          label="Dispatch Today"
          value={mt(k.totalOutwardToday)}
          unit="MT"
          icon={<OutboundIcon />}
          tone="out"
          scene="out"
          note={`${plural(k.outwardTripsToday, 'vehicle')} dispatched`}
          to="/inventory?tab=dispatch"
          loading={isLoading}
        />
        <Kpi
          label="Yard Stock"
          value={stock.totalMt === null ? 'Not available' : formatStockMt(stock.totalMt)}
          unit={stock.totalMt === null ? undefined : 'MT'}
          icon={<Warehouse className="h-4 w-4" />}
          tone="yard"
          scene="yard"
          note={stock.totalMt === null ? 'Stock could not be read' : 'Total of all grades'}
          to={canCheckStock ? '/reports/stock-reconciliation' : undefined}
          loading={stock.isLoading}
        />
        {showMoney ? (
          <Kpi
            label="Pending Bills"
            value={k.pendingBills === null ? 'Not available' : String(k.pendingBills)}
            unit={k.pendingBills === null ? undefined : 'pending'}
            icon={<FileText className="h-4 w-4" />}
            tone="bill"
            scene="bill"
            note={k.pendingBills === null ? 'Bills could not be read' : k.pendingBills > 0 ? 'Awaiting settlement' : 'All bills settled'}
            noteTone="amber"
            to="/bills"
            loading={isLoading}
          />
        ) : (
          <Kpi
            label="Trucks Today"
            value={String(k.activeLorriesToday)}
            icon={<Truck className="h-4 w-4" />}
            tone="bill"
            scene="trucks"
            note="Inward and dispatch"
            loading={isLoading}
          />
        )}
      </div>

      {user?.role === 'admin' ? <DirectorOverview>{charts}</DirectorOverview> : charts}

      {belowZero.length > 0 && (
        <div role="note" className="flex gap-3 rounded-xl border border-[#F3D9A4] bg-[#FEF7E6] px-4 py-3 text-[13px] text-[#7A4A0B]">
          <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Some grades are below zero</p>
            <p className="mt-0.5">
              More was sent out than the records show coming in: {belowZero.map((g) => `${g.gradeName} (${formatStockMt(g.closingMt)} MT)`).join(', ')}. Yard stock already subtracts this. Check the entries before relying on it.
            </p>
          </div>
        </div>
      )}
      {stock.totalMt !== null && belowZero.length === 0 && (
        <div role="note" className="flex gap-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-[13px] text-[#065F46]">
          <CircleCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">No grade is below zero</p>
            <p className="mt-0.5">Opening stock, inward entries and adjustments cover every dispatch.</p>
          </div>
        </div>
      )}
    </div>
  )
}

export default Dashboard
