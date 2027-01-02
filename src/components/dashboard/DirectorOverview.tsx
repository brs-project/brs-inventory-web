import { useId, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, CircleAlert, CircleCheck, Info } from 'lucide-react'
import { DateRangePicker } from '@components/ui/DateRangePicker'
import { ErrorState } from '@components/ui/ErrorState'
import { button } from '@components/ui/styles'
import { Skeleton } from '@components/ui/Skeleton'
import { headRow, linkBtn, td, tdr, th, thr, Unknown, useAddress } from '@components/reports/payables/parts'
import { formatISTDate, getISTTodayDateString } from '@lib/dateUtils'
import { ATTENTION, attentionLink, attentionWhat, checkLink, CHECKS, monthLabel, periodFromAddress, PERIODS, supplierLink, transportLink, TYPE_LABEL, varianceLink, type Period } from '@lib/directorOverview'
import { atInvoiceText, count, noRateText, rupees, tonnes, usesInvoiceRate } from '@lib/payables'
import { NO_COST, noValueReason, signedMt } from '@lib/stockReconciliation'
import { formatStockMt } from '@lib/stockSummary'
import { cn } from '@lib/utils'
import { DIRECTOR_OVERVIEW_KEY, fetchDirectorOverview } from '@/services/directorOverviewService'
import { fetchStockReconciliation } from '@/services/stockReconciliationService'
import type { AttentionItem, BooksCheck, DirectorOverview as Overview, TopRow } from '../../types/directorOverview'
import { PayableTrendChart } from './PayableTrendChart'

const box = 'rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-900/5'
const NO_AGREED = 'None of these bills has an agreed rate'
const signed = (n: number) => `${n > 0 ? '+' : ''}${rupees(n)}`

/** The small "i". Its text opens on hover, tap or keyboard focus, inside the card, so it never runs off the screen. */
function How({ name, children }: { name: string; children: string }) {
  const id = useId()
  return (
    <>
      <button type="button" aria-label={`How ${name} is worked out`} aria-describedby={id} className="peer absolute right-1 top-1 z-10 cursor-help flex h-11 w-11 items-center justify-center rounded-full text-slate-600 md:h-9 md:w-9 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <Info className="h-4 w-4" aria-hidden="true" />
      </button>
      <span id={id} role="tooltip" className="pointer-events-none invisible absolute inset-x-3 top-11 z-20 rounded-lg bg-slate-900 px-3 py-2 text-[13px] font-normal leading-relaxed text-white shadow-lg peer-hover:visible peer-focus:visible">{children}</span>
    </>
  )
}

function Card({ title, value, caption, notes, how, to, accent }: { title: string; value: ReactNode; caption: string; notes?: (string | false)[]; how: string; to: string; accent?: string }) {
  return (
    <div role="group" aria-label={title} className={cn(box, 'relative transition-shadow hover:shadow-md')}>
      <How name={title}>{how}</How>
      <p className="pr-10 text-[13px] font-semibold text-slate-800">{title}</p>
      {/* The link covers the whole card */}
      <Link to={to} className={cn('mt-1.5 block text-xl font-bold tabular-nums tracking-tight text-slate-900 after:absolute after:inset-0 after:rounded-xl focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary', accent)}>{value}</Link>
      <p className="mt-1 text-[13px] text-slate-600">{caption}</p>
      {notes?.map((n) => n && <p key={n} className="mt-0.5 text-[13px] tabular-nums text-slate-600">{n}</p>)}
    </div>
  )
}

function Panel({ title, note, how, children, className }: { title: string; note?: string; how?: string; children: ReactNode; className?: string }) {
  return (
    <section role="group" aria-label={title} className={cn(box, 'relative min-w-0', className)}>
      {how && <How name={title}>{how}</How>}
      <h2 className="pr-10 text-base font-bold text-slate-900">{title}</h2>
      {note && <p className="mt-0.5 text-[13px] text-slate-600">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

/** Admin only: the database refuses everybody else, and nothing is asked for unless this is on the page. */
export function DirectorOverview({ children }: { children: ReactNode }) {
  const address = useAddress()
  const p = periodFromAddress(address.get, getISTTodayDateString())
  const q = useQuery({ queryKey: [...DIRECTOR_OVERVIEW_KEY, p.from, p.to], queryFn: () => fetchDirectorOverview(p.from, p.to), staleTime: 0 })
  const o = q.data
  return (
    <>
      <PeriodBar period={p} onChange={address.set} />
      {q.error && !o ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Could not load the money overview" />
        : !o ? <Loading />
        : <><Cards o={o} /><Breakdown o={o} /></>}
      {children}
      <StockValue />
      {o && <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3"><Attention o={o} /><Books o={o} /></div>}
    </>
  )
}

function Loading() {
  return (
    <div role="status" aria-label="Loading the money overview" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-32" />)}
    </div>
  )
}

function PeriodBar({ period, onChange }: { period: Period; onChange: (patch: Record<string, string | null>) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Period" className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
        {PERIODS.map((x) => (
          <button
            key={x.kind}
            type="button"
            aria-pressed={period.kind === x.kind}
            onClick={() => onChange({ period: x.kind === 'mtd' ? null : x.kind, from: null, to: null })}
            className={cn('h-11 cursor-pointer rounded-md px-3 text-sm md:h-9 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-primary', period.kind === x.kind ? 'bg-primary text-white' : 'text-slate-700 hover:bg-slate-100')}
          >
            {x.label}
          </button>
        ))}
      </div>
      <DateRangePicker compact label="Custom dates" value={{ from: period.from, to: period.to }} onChange={(r) => onChange({ period: 'custom', from: r.from, to: r.to })} />
    </div>
  )
}

function Cards({ o }: { o: Overview }) {
  const { purchases: b, variance: v, payable, freight } = o
  const net = v.to_pay - v.to_recover
  const none = b.bills === 0
  const uncompared = !none && v.bills_compared === 0
  const range = o.from === o.to ? formatISTDate(o.to) : `${formatISTDate(o.from)} to ${formatISTDate(o.to)}`
  const others = o.not_purchases.bills > 0 && `The report also lists ${count(o.not_purchases.bills, 'customer or dispatch bill')}`
  const compared = `${count(v.bills_compared, 'bill')} with both rates`
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Card title="Purchase Value" to={varianceLink(o.from, o.to)} value={b.invoice_value === null ? <Unknown why="None of these bills has an invoice rate" /> : rupees(b.invoice_value)}
        caption={none ? 'No bills in this period' : `At the invoice rate, ${count(b.bills, 'bill')}, ${tonnes(b.mt)} MT`} notes={[b.no_invoice_rate > 0 && `${b.no_invoice_rate} without an invoice rate, not included`, others]}
        how={`Invoice rate × net kg, added up over supplier bills dated ${range}.`} />
      <Card title="Agreed Value" to={varianceLink(o.from, o.to)} value={b.agreed_value === null ? <Unknown why={NO_AGREED} /> : rupees(b.agreed_value)}
        caption={none ? 'No bills in this period' : uncompared ? 'No bill has both rates to compare' : `${signed(net)} against the invoices, ${compared}`} notes={[b.no_agreed_rate > 0 && `${b.no_agreed_rate} without an agreed rate`]}
        how={`Agreed rate × net kg, added up over the same bills. The comparison uses only bills that have both rates.`} />
      <Card title="Paid to Suppliers" to={supplierLink({ asOn: o.to, sort: 'paid' })} value={rupees(o.paid.suppliers)}
        caption="Payments made in this period" notes={[`Rate difference: paid ${rupees(o.paid.diff_paid)}, received ${rupees(o.paid.diff_received)}`]}
        how="Supplier payments less reversals, each on its own date. Rate difference payments are shown apart. The ledger it opens shows everything paid up to the last day." />
      <Card title="Net Supplier Payable" to={supplierLink({ asOn: o.to, open: '1' })} value={owedUnknown(o) ? <Unknown why={noAmount(o)} /> : rupees(payable.open_balance)}
        caption={`${count(payable.open_bills, 'unpaid bill')} as on ${formatISTDate(o.to)}`} notes={[payable.advance > 0 && `Advance ${rupees(payable.advance)}, not deducted`, ...(payable.no_rate === undefined
          ? [payable.no_agreed_rate > 0 && `${count(payable.no_agreed_rate, 'bill')} without an agreed rate, not included`]
          : [atInvoiceText(payable.at_invoice, payable.open_balance), payable.no_rate > 0 && noRateText(payable.no_rate)])]}
        how={`Agreed value${usesInvoiceRate(payable) ? ' (invoice value where no rate is agreed)' : ''} − payments − rate difference paid + rate difference received, for every bill up to the last day, however old.`} />
      <Card title="Freight Pending" to={transportLink({ to: o.to })} value={freight.trips === 0 && freight.no_freight_trips > 0 ? <Unknown why="No trip has freight and a transporter yet" /> : rupees(freight.pending)}
        caption={`To transporters as on ${formatISTDate(o.to)}`} notes={[freight.no_transporter_trips > 0 && `${rupees(freight.no_transporter_amount)} more has no transporter`, freight.no_freight_trips > 0 && `${count(freight.no_freight_trips, 'trip')} without freight, not included`]}
        how="Freight + hamali + weighment − advance − paid, for trips we pay for." />
      <Card title="Net Rate Variance" to={varianceLink(o.from, o.to, { sort: 'variance_amount', dir: 'asc' })} accent={uncompared ? undefined : net < 0 ? 'text-red-700' : net > 0 ? 'text-blue-700' : undefined}
        value={uncompared ? <Unknown why="No bill has both an agreed and an invoice rate" /> : signed(net)}
        caption={uncompared ? 'Needs an agreed and an invoice rate' : `Recover ${rupees(-v.to_recover)} · Pay ${rupees(v.to_pay)}`} notes={[others]}
        how="(Agreed rate − invoice rate) × net kg. Minus means over-billed: recover from the supplier. Plus means under-billed: pay the balance." />
    </div>
  )
}
const owedUnknown = (o: Overview) => o.payable.bills > 0 && (o.payable.no_rate ?? o.payable.no_agreed_rate) === o.payable.bills
const noAmount = (o: Overview) => (usesInvoiceRate(o.payable) ? 'None of these bills has an agreed or invoice rate' : NO_AGREED)

function trendNote(m: Overview['trend'][number] | undefined): string {
  if (!m) return ''
  const gap = m.no_rate ?? m.no_agreed_rate
  const atInvoice = m.no_agreed_rate - gap
  return [atInvoice > 0 && `${count(atInvoice, 'bill is', 'bills are')} counted at the invoice rate.`, gap > 0 && `${count(gap, 'bill has', 'bills have')} no ${m.no_rate === undefined ? 'agreed rate' : 'rate yet'}, so payable is lower than it should be.`].filter(Boolean).join(' ')
}

const BUCKET = {
  '0-15': { label: '0–15 days', color: '#047857' },
  '16-30': { label: '16–30 days', color: '#D97706' },
  '30+': { label: 'Over 30 days', color: '#B91C1C' },
} as const

function Breakdown({ o }: { o: Overview }) {
  const total = o.aging.reduce((t, a) => t + a.amount, 0)
  const latest = o.trend[o.trend.length - 1]
  const trend = owedUnknown(o) ? o.trend.map((m) => ({ ...m, payable: null })) : o.trend
  return (
    <>
      <Panel title="Payable by age" note={`Unpaid at the agreed rate${usesInvoiceRate(o.payable) ? ', or the invoice rate where none is agreed,' : ''} as on ${formatISTDate(o.to)}. Days count from the bill date.`}>
        {owedUnknown(o) ? <p className="text-sm"><Unknown why={noAmount(o)} />: {noAmount(o).toLowerCase()}.</p> : (
          <>
            {total > 0 && (
              <div aria-hidden="true" className="mb-3 flex h-4 gap-0.5 overflow-hidden rounded">
                {o.aging.map((a) => a.amount > 0 && <span key={a.bucket} title={`${BUCKET[a.bucket].label}: ${rupees(a.amount)}`} style={{ flexGrow: a.amount, flexBasis: 4, background: BUCKET[a.bucket].color }} />)}
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {o.aging.map((a) => (
                <Link key={a.bucket} to={supplierLink({ asOn: o.to, bucket: a.bucket })} className="rounded-lg px-2 py-1.5 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                  <span className="flex items-center gap-1.5 text-[13px] text-slate-600"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ background: BUCKET[a.bucket].color }} />{BUCKET[a.bucket].label}</span>
                  <span className="mt-0.5 block font-semibold tabular-nums text-slate-900">{rupees(a.amount)}</span>
                  {!!a.at_invoice && <span className="block text-[13px] tabular-nums text-slate-600">{atInvoiceText(a.at_invoice, a.amount)}</span>}
                  <span className="block text-[13px] tabular-nums text-slate-600">{count(a.bills, 'bill')}</span>
                </Link>
              ))}
            </div>
          </>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Top title="Top suppliers by payable" rows={o.top_suppliers} oldest="oldest bill" empty={owedUnknown(o) ? `Not available: ${noAmount(o).toLowerCase()}.` : 'Nothing to pay.'} to={(id) => supplierLink({ supplier: id, asOn: o.to })} />
        <Top title="Top transporters by freight" rows={o.top_transporters} oldest="oldest trip" empty="No freight pending." to={(id) => transportLink({ transporter: id, to: o.to })} />
      </div>

      <Panel title="Bill type" note="Supplier bills in this period.">
        {o.purchases.bills === 0 ? <p className="text-sm text-slate-600">No bills in this period.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className={headRow}><th scope="col" className={th}>Type</th><th scope="col" className={thr}>Bills</th><th scope="col" className={thr}>MT</th><th scope="col" className={thr}>Invoice value</th><th scope="col" className={thr}>Agreed value</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {o.types.map((t) => (
                  <tr key={t.type}>
                    <td className={td}><Link className={linkBtn} to={varianceLink(o.from, o.to, { type: t.type })}>{TYPE_LABEL[t.type]}</Link></td>
                    <td className={tdr}>{t.bills}</td>
                    <td className={tdr}>{tonnes(t.mt)}</td>
                    <td className={tdr}>{t.invoice_value === null ? <Unknown why="None of these bills has an invoice rate" /> : rupees(t.invoice_value)}<Missing n={t.invoice_value === null ? 0 : t.no_invoice_rate} /></td>
                    <td className={tdr}>{t.agreed_value === null ? <Unknown why={NO_AGREED} /> : rupees(t.agreed_value)}<Missing n={t.agreed_value === null ? 0 : t.no_agreed_rate} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Six months" note={`Up to ${formatISTDate(o.to)}. ${trendNote(latest)}`}
        how={`Purchase value and payments of each month, and what was still owed at the agreed rate${usesInvoiceRate(o.payable) ? ', or the invoice rate where none is agreed,' : ''} when the month ended.`}>
        <PayableTrendChart data={trend} />
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-medium text-primary underline-offset-2 hover:underline">Show the figures</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className={headRow}><th scope="col" className={th}>Month</th><th scope="col" className={thr}>Purchase value</th><th scope="col" className={thr}>Paid</th><th scope="col" className={thr}>Payable at month end</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {trend.map((m) => (
                  <tr key={m.month}>
                    <td className={td}>{monthLabel(m.month)}</td>
                    <td className={tdr}>{m.invoice_value === null ? <Unknown why="No bill of this month has an invoice rate" /> : rupees(m.invoice_value)}</td>
                    <td className={tdr}>{rupees(m.paid)}</td>
                    <td className={tdr}>{m.payable === null ? <Unknown why={noAmount(o)} /> : rupees(m.payable)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Panel>
    </>
  )
}
const Missing = ({ n }: { n: number }) => (n > 0 ? <span className="block text-[13px] text-slate-600">{n} without a rate</span> : null)

function Top({ title, rows, oldest, empty, to }: { title: string; rows: TopRow[]; oldest: string; empty: string; to: (id: string) => string }) {
  return (
    <Panel title={title}>
      {rows.length === 0 ? <p className="text-sm text-slate-600">{empty}</p> : (
        <ol className="divide-y divide-slate-100">
          {rows.map((r) => (
            <li key={r.id}>
              <Link to={to(r.id)} className="flex items-baseline justify-between gap-3 rounded px-1 py-2 text-sm hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                <span className="min-w-0"><span className="block truncate font-medium text-slate-900">{r.name}</span>{r.oldest_days !== null && <span className="block text-[13px] tabular-nums text-slate-600">{oldest} {count(r.oldest_days, 'day')}</span>}</span>
                <span className="shrink-0 font-semibold tabular-nums text-slate-900">{rupees(r.amount)}{!!r.at_invoice && <span className="block text-right text-[13px] font-normal text-slate-600">{atInvoiceText(r.at_invoice, r.amount)}</span>}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  )
}

function StockValue() {
  const q = useQuery({ queryKey: ['dashboard-metrics-live', 'stock-cost'], queryFn: fetchStockReconciliation, staleTime: 0 })
  const r = q.data
  return (
    <Panel title="Stock value by grade" note="Closing stock now × average agreed purchase rate.">
      {q.error && !r ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Stock value not available" /> : !r?.totals ? <Skeleton className="h-32" /> : r.rows.length === 0 ? <p className="text-sm text-slate-600">No grades yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className={headRow}><th scope="col" className={th}>Grade</th><th scope="col" className={thr}>MT</th><th scope="col" className={thr}>Average cost (₹/kg)</th><th scope="col" className={thr}>Value</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {r.rows.map((g) => (
                <tr key={g.grade_id}>
                  <td className={td}><Link className={linkBtn} to="/reports/stock-reconciliation">{g.grade_name}</Link></td>
                  <td className={cn(tdr, g.computed_mt < 0 && 'text-red-700')}>{formatStockMt(g.computed_mt)}</td>
                  <td className={tdr}>{g.avg_cost === null ? <Unknown why={NO_COST} /> : rupees(g.avg_cost)}</td>
                  <td className={tdr}>{g.stock_value === null ? <><Unknown why={noValueReason(g)} /><span aria-hidden="true" className="block text-[13px] text-slate-600">{noValueReason(g)}</span></> : rupees(g.stock_value)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 font-semibold">
                <td className={td}>All grades</td>
                <td className={tdr}>{formatStockMt(r.totals.computed_mt)}</td>
                <td className={tdr} />
                <td className={tdr}>{r.totals.stock_value === null ? <Unknown why="No grade can be valued" /> : rupees(r.totals.stock_value)}{r.totals.stock_value !== null && (r.totals.not_valued ?? 0) > 0 && <span className="block text-[13px] font-normal text-slate-600">{count(r.totals.not_valued ?? 0, 'grade')} not valued</span>}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Panel>
  )
}

function Attention({ o }: { o: Overview }) {
  const waiting = o.attention.filter((a) => a.count > 0)
  const clear = o.attention.filter((a) => a.count === 0)
  return (
    <Panel title="Needs attention" note={`Everything up to ${formatISTDate(o.to)}, however old. Stock is as of now.`} className="lg:col-span-2">
      {waiting.length === 0 ? <p className="flex items-center gap-2 text-sm text-emerald-800"><CircleCheck className="h-4 w-4" aria-hidden="true" /> Nothing needs attention.</p> : (
        <>
          <ul className="divide-y divide-slate-100">{waiting.map((a) => <AttentionRow key={a.key} a={a} what={attentionWhat(a.key, usesInvoiceRate(o.payable))} to={attentionLink(a.key, o.to)} />)}</ul>
          <p className="mt-3 text-[13px] text-slate-600">Counts are supplier bills. Rate Variance also lists customer and dispatch bills, so it can show more.</p>
          {clear.length > 0 && <p className="mt-1 text-[13px] text-slate-600">Clear: {clear.map((a) => ATTENTION[a.key].clear).join(', ')}.</p>}
        </>
      )}
    </Panel>
  )
}

function AttentionRow({ a, what, to }: { a: AttentionItem; what: string; to: string }) {
  const t = ATTENTION[a.key]
  const inMt = a.key === 'STOCK' || a.key === 'TRIP_NO_FREIGHT'
  return (
    <li aria-label={t.title} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
      <span className="w-10 shrink-0 text-right text-lg font-bold tabular-nums text-slate-900">{a.count}</span>
      <span className="min-w-0 flex-1 basis-44"><span className="block font-medium text-slate-900">{t.title}</span><span className="block text-[13px] text-slate-600">{what}{a.no_value > 0 && a.amount !== null ? `. ${a.no_value} of them ${a.no_value === 1 ? 'has' : 'have'} no rate, not included` : ''}</span></span>
      <span className="text-right font-semibold tabular-nums text-slate-900">
        {a.key === 'STOCK' ? `${tonnes(a.mt)} MT` : a.amount === null ? <Unknown why={a.key === 'TRIP_NO_FREIGHT' ? 'Freight has not been entered' : 'None of these bills has a rate'} /> : rupees(a.amount)}
        {inMt && a.key !== 'STOCK' && <span className="block text-[13px] font-normal text-slate-600">{tonnes(a.mt)} MT</span>}
      </span>
      <Link to={to} aria-label={`Open: ${t.title}`} className={button('outline', 'px-3')}>Open <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></Link>
    </li>
  )
}

function Books({ o }: { o: Overview }) {
  const bad = o.checks.filter((c) => !c.ok).length
  return (
    <Panel title="Books check" note={bad === 0 ? `All ${o.checks.length} agree.` : `${bad} of ${o.checks.length} ${bad === 1 ? 'does' : 'do'} not agree.`}>
      <div className="divide-y divide-slate-100">{o.checks.map((c) => <Check key={`${c.key}-${c.ok}`} c={c} to={checkLink(c.key, o.to)} />)}</div>
    </Panel>
  )
}

function Check({ c, to }: { c: BooksCheck; to: string }) {
  const t = CHECKS[c.key]
  const show = (n: number) => (t.unit === 'MT' ? `${formatStockMt(n)} MT` : rupees(n))
  const gap = Math.round((c.right - c.left) * 1000) / 1000
  return (
    <details open={!c.ok} className="py-2.5 text-sm">
      <summary className="flex cursor-pointer list-none items-start gap-2 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        {c.ok ? <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" /> : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />}
        <span className="font-medium text-slate-900">{t.title}<span className={cn('block text-[13px] font-normal', c.ok ? 'text-emerald-800' : 'text-red-700')}>{c.ok ? 'Agrees' : 'Does not agree'}</span></span>
      </summary>
      <dl className="mt-2 space-y-1 pl-6 text-[13px] text-slate-600">
        <div className="flex justify-between gap-3"><dt>{t.left}</dt><dd className="shrink-0 tabular-nums text-slate-900">{show(c.left)}</dd></div>
        <div className="flex justify-between gap-3"><dt>{t.right}</dt><dd className="shrink-0 tabular-nums text-slate-900">{show(c.right)}</dd></div>
        {!c.ok && <div className="flex justify-between gap-3 font-semibold text-red-700"><dt>Difference</dt><dd className="shrink-0 tabular-nums">{t.unit === 'MT' ? `${signedMt(gap)} MT` : signed(gap)}</dd></div>}
      </dl>
      <p className="mt-2 pl-6 text-[13px] text-slate-600">{t.why} <Link className={linkBtn} to={to}>Open the report</Link></p>
    </details>
  )
}
