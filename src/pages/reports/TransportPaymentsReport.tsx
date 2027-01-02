import { useMemo, useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Download, FileText, Plus, Printer, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@components/ui/PageHeader'
import { DateRangePicker } from '@components/ui/DateRangePicker'
import { ErrorState } from '@components/ui/ErrorState'
import { EmptyState } from '@components/ui/EmptyState'
import { Skeleton } from '@components/ui/Skeleton'
import { SearchableSelect } from '@components/inventory/SearchableSelect'
import { FreightDialog } from '@components/reports/payables/FreightDialog'
import { PayeePaymentDialog, ReversePaymentDialog } from '@components/reports/payables/PaymentDialogs'
import { btn, Chip, field, filterBar, headRow, Kpi, laptopOnly, linkBtn, Notice, primaryBtn, SearchBox, Stack, sub, tableBox, td, tdr, th, thr, Unknown, useAddress, wideOnly } from '@components/reports/payables/parts'
import { exportToCSV } from '@lib/exportCSV'
import { formatISTDate, getISTTodayDateString } from '@lib/dateUtils'
import { CardTable } from '@components/ui/CardTable'
import { cn } from '@lib/utils'
import { basisText, count, oneOf, pastDate, rupees, tonnes, TRANSPORT_CSV, transportCsv, TRIP_CSV, tripCsv, tripStateText, uuidOrNull } from '@lib/payables'
import { downloadStatement } from '@lib/transportStatement'
import { useAuthStore } from '@store/authStore'
import { fetchPayees, fetchTransportSummary, fetchTripLedger, type TransportQuery } from '@/services/payablesService'
import type { TransporterPayment, TransportSummary, TripLedger, TripRow, TripState } from '../../types/payables'

const HOW = 'Pending = freight + hamali + weighment − trip advance − payments, for trips we pay for. A payment covers the trips you choose first, then the oldest. Age counts from the trip date.'

export function TransportPaymentsReport() {
  const isAdmin = useAuthStore((s) => s.user?.role) === 'admin'
  const client = useQueryClient()
  const a = useAddress()
  const [paying, setPaying] = useState<{ id: string; name: string } | 'choose' | null>(null)

  const to = pastDate(a.get('to')) ?? getISTTodayDateString()
  const start = pastDate(a.get('from'))
  const from = start && start <= to ? start : null
  const transporter = uuidOrNull(a.get('transporter'))
  const needsWork = a.get('view') === 'missing'
  const q: TransportQuery = { from, to, direction: oneOf(a.get('dir'), ['Inward', 'Dispatch'] as const), status: oneOf(a.get('status'), ['PENDING', 'PART', 'PAID'] as const), search: a.get('q') ?? '' }

  const payees = useQuery({ queryKey: ['payables', 'payees', 'transporter'], queryFn: () => fetchPayees('transporter'), enabled: isAdmin })
  const options = useMemo(() => [{ value: 'all', label: 'All transporters' }, ...(payees.data ?? []).map((p) => ({ value: p.id, label: p.name, sublabel: p.sub }))], [payees.data])
  const refresh = () => void client.invalidateQueries({ queryKey: ['payables'] })

  const filters = (
    <div role="search" aria-label="Report filters" className={filterBar}>
      <div className="w-full sm:w-60">
        <p className="mb-1 text-sm font-medium text-slate-800">Transporter</p>
        <SearchableSelect options={options} value={transporter ?? 'all'} onChange={(v) => a.set({ transporter: v === 'all' ? null : v, view: null })} placeholder="All transporters" searchPlaceholder="Search transporter" />
      </div>
      <DateRangePicker label="Trip dates" value={from ? { from, to } : null} onChange={(r) => a.set({ from: r.from, to: r.to })} onClear={() => a.set({ from: null, to: null })} />
      {!transporter && (
        <>
          <label className="w-full text-sm font-medium text-slate-800 sm:w-auto">
            Direction
            <select className={cn(field, 'mt-1 block font-normal sm:w-auto')} value={q.direction ?? ''} onChange={(e) => a.set({ dir: e.target.value })}>
              <option value="">Both</option><option value="Inward">Inward</option><option value="Dispatch">Dispatch</option>
            </select>
          </label>
          {!needsWork && (
            <label className="w-full text-sm font-medium text-slate-800 sm:w-auto">
              Status
              <select className={cn(field, 'mt-1 block font-normal sm:w-auto')} value={q.status ?? ''} onChange={(e) => a.set({ status: e.target.value })}>
                <option value="">All</option><option value="PENDING">Pending</option><option value="PART">Part paid</option><option value="PAID">Paid</option>
              </select>
            </label>
          )}
          <SearchBox label="Search lorry" value={q.search} onChange={(v) => a.set({ q: v })} />
        </>
      )}
      <button type="button" onClick={a.clear} disabled={!a.any} className={btn}><RotateCcw className="h-4 w-4" aria-hidden="true" /> Reset</button>
    </div>
  )

  return (
    <div className="space-y-4">
      {transporter || needsWork
        ? <Trips key={transporter ?? 'missing'} id={transporter} q={q} enabled={isAdmin} filters={filters} onBack={() => a.set({ transporter: null, view: null })} onPay={setPaying} onChanged={refresh} />
        : <Summary q={q} enabled={isAdmin} filters={filters} onOpen={(id) => a.set({ transporter: id })} onMissing={() => a.set({ view: 'missing' })} onPay={() => setPaying('choose')} />}
      {paying && <PayeePaymentDialog kind="transporter" payee={paying === 'choose' ? null : paying} onClose={() => setPaying(null)} onSaved={refresh} />}
    </div>
  )
}

const period = (q: { from: string | null; to: string }) => (q.from ? `${formatISTDate(q.from)} to ${formatISTDate(q.to)}` : `Up to ${formatISTDate(q.to)}`)

function Summary({ q, enabled, filters, onOpen, onMissing, onPay }: { q: TransportQuery; enabled: boolean; filters: ReactNode; onOpen: (id: string) => void; onMissing: () => void; onPay: () => void }) {
  const report = useQuery({ queryKey: ['payables', 'transport', q], queryFn: () => fetchTransportSummary(q), enabled, staleTime: 0, placeholderData: keepPreviousData })
  const s = report.data
  // Trips exist but none has freight we pay: the sums are not known, so they are not shown as 0.
  const unknown = s !== undefined && s.totals.trips === 0 && s.missing.trips > 0
  const sum = (n: number) => (unknown ? <Unknown why="No freight entered yet" /> : rupees(n))
  return (
    <>
      <PageHeader
        title="Transport Payments"
        subtitle={`Freight we owe each transporter. ${period(q)}`}
        actions={
          <div className="no-print flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => s && exportToCSV(transportCsv(s), `transport_payments_${q.to}`, TRANSPORT_CSV)} disabled={!s} className={btn}><Download className="h-4 w-4" aria-hidden="true" /> Export CSV</button>
            <button type="button" onClick={() => window.print()} disabled={!s} className={btn}><Printer className="h-4 w-4" aria-hidden="true" /> Print</button>
            <button type="button" onClick={onPay} className={primaryBtn}><Plus className="h-4 w-4" aria-hidden="true" /> Record payment</button>
          </div>
        }
      />
      {filters}
      {report.error ? <ErrorState error={report.error} onRetry={() => void report.refetch()} title="Could not load the report" />
        : !s ? <Skeleton className="h-64" />
        : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
              <Kpi label="Trips we pay for" value={s.totals.trips} />
              <Kpi label="MT hauled" value={tonnes(s.totals.mt)} />
              <Kpi label="Freight" value={sum(s.totals.freight)} />
              <Kpi label="Hamali + weighment" value={sum(s.totals.hamali + s.totals.weighment)} />
              <Kpi label="Trip advance" value={sum(s.totals.trip_advance)} />
              <Kpi label="Paid" value={sum(s.totals.paid)} />
              <Kpi label="Pending" value={sum(s.totals.open_balance)} accent={s.totals.open_balance > 0 ? 'text-amber-800' : undefined} note={s.totals.older_open > 0 ? `+ ${rupees(s.totals.older_open)} from before` : undefined} />
            </div>
            <Attention s={s} onShow={onMissing} />
            {s.rows.length === 0 ? <EmptyState title="No freight to show" description="No trip in these filters has freight that we pay and a transporter." /> : <TransporterTable s={s} from={q.from} onOpen={onOpen} dim={report.isPlaceholderData} />}
            <p className="text-[13px] text-slate-600">{HOW}</p>
          </>
        )}
    </>
  )
}

/** Trips that belong to no total above. Shown so they are never missed. */
function Attention({ s, onShow }: { s: TransportSummary; onShow: () => void }) {
  const open = s.missing.trips + s.unassigned.trips > 0
  return (
    <>
      {open && (
        <Notice>
          {s.missing.trips > 0 && <span>{count(s.missing.trips, 'trip')} ({tonnes(s.missing.mt)} MT) with no freight entered.</span>}
          {s.unassigned.trips > 0 && <span>{count(s.unassigned.trips, 'trip')} we pay for, {rupees(s.unassigned.open_balance)}, with no transporter.</span>}
          <span>Not in the totals.</span>
          <button type="button" onClick={onShow} className={cn(btn, 'no-print')}>Show these trips</button>
        </Notice>
      )}
      {s.not_ours.trips > 0 && <p className="text-sm text-slate-600">{count(s.not_ours.trips, 'trip')} ({tonnes(s.not_ours.mt)} MT) paid by the supplier or customer {s.not_ours.trips === 1 ? 'is' : 'are'} not counted.</p>}
    </>
  )
}

function TransporterTable({ s, from, onOpen, dim }: { s: TransportSummary; from: string | null; onOpen: (id: string) => void; dim: boolean }) {
  const t = s.totals
  const money = (r: TransportSummary['totals'] | TransportSummary['rows'][number], avg: ReactNode) => (
    <>
      <td className={tdr}>{r.trips}</td>
      <td className={tdr}>{tonnes(r.mt)}</td>
      <td className={tdr}>{avg}</td>
      <td className={tdr}>{rupees(r.freight)}</td>
      <td className={tdr}>{rupees(r.hamali)}</td>
      <td className={tdr}>{rupees(r.weighment)}</td>
      <td className={tdr}>{rupees(r.trip_advance)}</td>
      <td className={tdr}>{rupees(r.paid)}</td>
      <td className={cn(tdr, 'font-semibold')}>
        {rupees(r.open_balance)}
        {r.older_open > 0 && <span className={cn(sub, 'text-amber-800')}>+ {rupees(r.older_open)} from before{from && ` ${formatISTDate(from)}`}</span>}
        {(r.extra_paid ?? 0) > 0 && <span className={sub}>Advance {rupees(r.extra_paid ?? 0)}</span>}
      </td>
      <td className={cn(tdr, wideOnly)}>{rupees(r.to_15)}</td>
      <td className={cn(tdr, wideOnly)}>{rupees(r.to_30)}</td>
      <td className={cn(tdr, wideOnly, r.over_30 > 0 && 'text-red-700')}>{rupees(r.over_30)}</td>
      <td className={cn(tdr, wideOnly)}>{r.oldest_days === null ? '—' : count(r.oldest_days, 'day')}</td>
      <td className={cn(tdr, laptopOnly)}>
        <Stack items={[['0–15', rupees(r.to_15)], ['16–30', rupees(r.to_30)], ['Over 30', <span key="a" className={r.over_30 > 0 ? 'text-red-700' : undefined}>{rupees(r.over_30)}</span>], ['Oldest', r.oldest_days === null ? '—' : count(r.oldest_days, 'day')]]} />
      </td>
    </>
  )
  return (
    <div className={cn(tableBox, dim && 'opacity-60')}>
      <CardTable>
        <thead className={headRow}>
          <tr>
            <th scope="col" className={th}>Transporter</th>
            {['Trips', 'MT', 'Avg ₹/MT', 'Freight', 'Hamali', 'Weighment', 'Trip advance', 'Paid', 'Pending'].map((x) => <th key={x} scope="col" className={thr}>{x}</th>)}
            {['0–15 days', '16–30 days', 'Over 30 days', 'Oldest unpaid'].map((x) => <th key={x} scope="col" className={cn(thr, wideOnly)}>{x}</th>)}
            <th scope="col" className={cn(thr, laptopOnly)}>Days unpaid</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {s.rows.map((r) => (
            <tr key={r.transporter_id} className="group hover:bg-slate-50">
              <td className={cn(td, 'sticky left-0 z-10 min-w-40 bg-white group-hover:bg-slate-50 print:static')}><button type="button" onClick={() => onOpen(r.transporter_id)} className={cn(linkBtn, 'print-keep')}>{r.transporter}</button></td>
              {money(r, r.avg_per_mt === null ? '—' : rupees(r.avg_per_mt))}
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold"><tr><td className={td}>All {count(t.transporters, 'transporter')}</td>{money(t, t.mt > 0 ? rupees(t.freight / t.mt) : '—')}</tr></tfoot>
      </CardTable>
    </div>
  )
}

const TONE: Record<TripState, 'warn' | 'plain' | 'recover' | 'pay' | 'ok'> = { NO_FREIGHT: 'warn', NO_TRANSPORTER: 'warn', NOT_OURS: 'plain', PENDING: 'warn', PART: 'warn', PAID: 'ok' }

/** One transporter's trips and payments, or (id null) the trips that still need a transporter or freight. */
function Trips({ id, q, enabled, filters, onBack, onPay, onChanged }: { id: string | null; q: TransportQuery; enabled: boolean; filters: ReactNode; onBack: () => void; onPay: (p: { id: string; name: string }) => void; onChanged: () => void }) {
  const [freightOf, setFreightOf] = useState<TripRow | null>(null)
  const [reversing, setReversing] = useState<TransporterPayment | null>(null)
  const [making, setMaking] = useState(false)
  const ledger = useQuery({ queryKey: ['payables', 'trips', id, q.from, q.to], queryFn: () => fetchTripLedger(id, q.from, q.to), enabled, staleTime: 0 })
  const l = ledger.data
  // The list without a transporter follows the same direction and lorry filters as the count that led here.
  const trips = (l?.trips ?? []).filter((t) => id !== null || ((!q.direction || t.direction === q.direction) && (t.lorry_no ?? '').toLowerCase().includes(q.search.toLowerCase())))
  const who = l?.transporter
  const statement = async (from: TripLedger) => {
    setMaking(true)
    try { await downloadStatement(from) } catch (e) { toast.error(e instanceof Error ? e.message : 'The statement could not be made') } finally { setMaking(false) }
  }
  return (
    <>
      <button type="button" onClick={onBack} className={cn(linkBtn, 'no-print inline-flex items-center gap-1 text-sm')}><ArrowLeft className="h-4 w-4" aria-hidden="true" /> All transporters</button>
      <PageHeader
        title={id ? who?.name ?? 'Transporter' : 'Trips needing a transporter or freight'}
        subtitle={[who?.city, period(q)].filter(Boolean).join(' · ')}
        actions={l && (
          <div className="no-print flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => exportToCSV(tripCsv(trips), `trips_${who?.name ?? 'needing_details'}_${q.to}`, TRIP_CSV)} disabled={trips.length === 0} className={btn}><Download className="h-4 w-4" aria-hidden="true" /> Export CSV</button>
            {who && <button type="button" onClick={() => void statement(l)} disabled={making} className={btn}><FileText className="h-4 w-4" aria-hidden="true" /> Statement PDF</button>}
            {who && <button type="button" onClick={() => onPay({ id: who.id, name: who.name })} className={primaryBtn}><Plus className="h-4 w-4" aria-hidden="true" /> Record payment</button>}
          </div>
        )}
      />
      {filters}
      {ledger.error ? <ErrorState error={ledger.error} onRetry={() => void ledger.refetch()} title="Could not load the trips" />
        : !l ? <Skeleton className="h-64" />
        : (
          <>
            {who && l.opening !== null && l.closing !== null && (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                <Kpi label="Brought forward" value={rupees(l.opening)} note={q.from ? `Before ${formatISTDate(q.from)}` : 'From the start'} />
                <Kpi label={l.closing < 0 ? 'Advance with the transporter' : 'Balance to pay'} value={rupees(Math.abs(l.closing))} note={`As on ${formatISTDate(l.to)}`} />
              </div>
            )}
            {id === null && <p className="text-sm text-slate-600">To set a transporter, edit the entry in Operations. Freight is entered here.</p>}
            {trips.length === 0 ? <EmptyState title="No trips" description={id ? 'This transporter has no trips in these dates.' : 'Every trip in these filters has a transporter and freight.'} /> : <TripTable trips={trips} onFreight={setFreightOf} />}
            {l.payments.length > 0 && <Payments list={l.payments} onReverse={setReversing} />}
            <p className="text-[13px] text-slate-600">{HOW}</p>
          </>
        )}
      {freightOf && <FreightDialog trip={freightOf} onClose={() => setFreightOf(null)} onSaved={onChanged} />}
      {reversing && <ReversePaymentDialog kind="transporter" payment={reversing} onClose={() => setReversing(null)} onSaved={onChanged} />}
    </>
  )
}

function TripTable({ trips, onFreight }: { trips: TripRow[]; onFreight: (t: TripRow) => void }) {
  return (
    <div className={tableBox}>
      <CardTable>
        <thead className={headRow}>
          <tr>
            {['Date', 'Lorry', 'Party'].map((x) => <th key={x} scope="col" className={th}>{x}</th>)}
            <th scope="col" className={cn(th, wideOnly)}>Status</th>
            {['MT', 'Freight'].map((x) => <th key={x} scope="col" className={thr}>{x}</th>)}
            {['Hamali', 'Weighment', 'Advance'].map((x) => <th key={x} scope="col" className={cn(thr, wideOnly)}>{x}</th>)}
            <th scope="col" className={cn(thr, laptopOnly)}>Other charges, advance</th>
            {['Paid', 'Balance'].map((x) => <th key={x} scope="col" className={thr}>{x}</th>)}
            <th scope="col" data-card="actions" className={cn(th, 'no-print sticky right-0 bg-slate-50')}><span className="sr-only">Freight</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {trips.map((t) => {
            // Somebody else pays: no money of ours. Nothing entered: one cell says so, never 0.
            const money = (n: number | null) => (t.payer !== 'US' || n === null ? '—' : rupees(n))
            const status = <Chip tone={TONE[t.state]}>{tripStateText(t)}</Chip>
            const nothing = 'Not available until freight is entered'
            return (
              <tr key={`${t.direction}-${t.trip_id}`} className="group hover:bg-slate-50">
                <td className={cn(td, 'whitespace-nowrap tabular-nums')}>{formatISTDate(t.date)}<span className={sub}>{t.direction}</span></td>
                <td className={cn(td, 'font-id whitespace-nowrap')}>
                  {t.lorry_no ?? '—'}
                  <span className={cn(laptopOnly, 'mt-1 font-sans')}>{status}</span>
                </td>
                <td className={cn(td, 'min-w-40')}>{t.party ?? '—'}<span className={sub}>{t.grade ?? 'No grade'}</span></td>
                <td className={cn(td, wideOnly)}>{status}</td>
                <td className={tdr}>{tonnes(t.mt)}</td>
                {t.payer === null ? (
                  <>
                    <td className={cn(tdr, wideOnly, 'text-amber-800')} colSpan={6}>{nothing}</td>
                    <td className={cn(tdr, laptopOnly, 'text-amber-800')} colSpan={4}>{nothing}</td>
                  </>
                ) : (
                  <>
                    <td className={tdr}>{money(t.freight)}{t.payer === 'US' && t.rate !== null && t.basis && <span className={sub}>{rupees(t.rate)} {basisText(t.basis)}</span>}</td>
                    <td className={cn(tdr, wideOnly)}>{money(t.hamali)}</td>
                    <td className={cn(tdr, wideOnly)}>{money(t.weighment)}</td>
                    <td className={cn(tdr, wideOnly)}>{money(t.advance)}</td>
                    <td className={cn(tdr, laptopOnly)}><Stack items={[['Hamali', money(t.hamali)], ['Weighment', money(t.weighment)], ['Advance', money(t.advance)]]} /></td>
                    <td className={tdr}>{money(t.paid)}</td>
                    <td className={cn(tdr, 'font-semibold')}>{money(t.open_balance)}{(t.open_balance ?? 0) > 0 && <span className={cn(sub, t.age_days > 30 && 'text-red-700')}>{count(t.age_days, 'day')}</span>}</td>
                  </>
                )}
                <td className={cn(td, 'no-print sticky right-0 whitespace-nowrap bg-white group-hover:bg-slate-50')}><button type="button" onClick={() => onFreight(t)} aria-label={`${t.freight_id ? 'Edit' : 'Enter'} freight for ${t.lorry_no ?? 'this trip'}`} className={btn}>{t.freight_id ? 'Edit' : 'Enter'}</button></td>
              </tr>
            )
          })}
        </tbody>
      </CardTable>
    </div>
  )
}

function Payments({ list, onReverse }: { list: TransporterPayment[]; onReverse: (p: TransporterPayment) => void }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-slate-900">Payments</h2>
      <div className={tableBox}>
        <CardTable>
          <thead className={headRow}><tr>{['Date', 'Entry', 'Mode', 'UTR or cheque no.'].map((x) => <th key={x} scope="col" className={th}>{x}</th>)}<th scope="col" className={thr}>Amount</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((p) => (
              <tr key={p.id}>
                <td className={cn(td, 'whitespace-nowrap tabular-nums')}>{formatISTDate(p.date)}</td>
                <td className={td}>
                  <span className={cn(p.reversed && 'text-slate-600 line-through')}>{p.kind === 'REVERSAL' ? 'Payment reversed' : 'Payment'}</span>
                  {p.note && <span className={sub}>{p.note}</span>}
                  {p.kind === 'PAYMENT' && !p.reversed && <button type="button" onClick={() => onReverse(p)} aria-label={`Reverse ${rupees(p.amount)}`} className="no-print ml-2 cursor-pointer inline-flex h-11 items-center text-[13px] font-medium text-red-700 hover:underline md:h-7">Reverse</button>}
                </td>
                <td className={td}>{p.payment_mode}</td>
                <td className={cn(td, 'font-id')}>{p.utr ?? '—'}</td>
                <td className={tdr}>{rupees(p.kind === 'REVERSAL' ? -p.amount : p.amount)}</td>
              </tr>
            ))}
          </tbody>
        </CardTable>
      </div>
    </section>
  )
}
