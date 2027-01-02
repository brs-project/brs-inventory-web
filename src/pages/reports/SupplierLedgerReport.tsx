import { useMemo, useState } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Download, Plus, Printer, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@components/ui/PageHeader'
import { ErrorState } from '@components/ui/ErrorState'
import { EmptyState } from '@components/ui/EmptyState'
import { Skeleton } from '@components/ui/Skeleton'
import { SearchableSelect } from '@components/inventory/SearchableSelect'
import { PayeePaymentDialog, ReversePaymentDialog } from '@components/reports/payables/PaymentDialogs'
import { btn, Chip, field, filterBar, headRow, Kpi, laptopOnly, laptopWrap, linkBtn, Notice, primaryBtn, SearchBox, SortButton, SortTh, Stack, sub, tableBox, td, tdr, th, thr, Unknown, useAddress, wideOnly } from '@components/reports/payables/parts'
import { exportToCSV } from '@lib/exportCSV'
import { formatISTDate, getISTTodayDateString } from '@lib/dateUtils'
import { BILL_TYPE_FILTER_LABEL, BILL_TYPE_REASON_LABEL } from '@lib/rateVariance'
import { CardTable } from '@components/ui/CardTable'
import { Pagination } from '@components/ui/Pagination'
import { cn } from '@lib/utils'
import { atInvoiceText, count, isAtInvoiceRate, KIND_LABEL, ledgerUnknown, MOVE_REASON, noRateText, oneOf, owedUnknown, pastDate, plain2, rupees, SUPPLIER_CSV, SUPPLIER_LEDGER_CSV, supplierCsv, supplierLedgerCsv, tonnes, unknownWhy, usesInvoiceRate, uuidOrNull } from '@lib/payables'
import { useAuthStore } from '@store/authStore'
import { fetchAllSupplierRows, fetchGrades, fetchPayees, fetchSupplierAging, fetchSupplierLedger, type SupplierQuery } from '@/services/payablesService'
import type { LedgerEntry, MovedPayment, SupplierAging, SupplierLedger, SupplierSort } from '../../types/payables'

const PAGE = 25
const TYPES = ['NC', 'C', 'NOT_SET', 'NO_ENTRY', 'BLANK'] as const
const BUCKETS = ['0-15', '16-30', '30+'] as const
const SORTS: SupplierSort[] = ['party_name', 'mt', 'invoice_value', 'agreed_value', 'paid', 'open_balance', 'over_30', 'oldest_days']
const how = (invoiceRates: boolean) => `Net payable = agreed value${invoiceRates ? ' (invoice value where no rate is agreed)' : ''} − payments − rate difference paid + rate difference received. A payment covers the bills you choose first, then the oldest. Anything left is an advance. Age counts from the bill date; over 30 days is overdue.`

export function SupplierLedgerReport() {
  const isAdmin = useAuthStore((s) => s.user?.role) === 'admin'
  const client = useQueryClient()
  const a = useAddress()
  const [paying, setPaying] = useState<{ id: string; name: string } | 'choose' | null>(null)

  const supplier = uuidOrNull(a.get('supplier'))
  const asOn = pastDate(a.get('asOn')) ?? getISTTodayDateString()
  const payees = useQuery({ queryKey: ['payables', 'payees', 'supplier'], queryFn: () => fetchPayees('supplier'), enabled: isAdmin })
  const options = useMemo(() => [{ value: 'all', label: 'All suppliers' }, ...(payees.data ?? []).map((p) => ({ value: p.id, label: p.name, sublabel: p.sub }))], [payees.data])
  const refresh = () => void client.invalidateQueries({ queryKey: ['payables'] })

  const shared = (
    <>
      <div className="w-full sm:w-60">
        <p className="mb-1 text-sm font-medium text-slate-800">Supplier</p>
        <SearchableSelect options={options} value={supplier ?? 'all'} onChange={(v) => a.set({ supplier: v === 'all' ? null : v, from: null })} placeholder="All suppliers" searchPlaceholder="Search supplier" />
      </div>
      <label className="w-full text-sm font-medium text-slate-800 sm:w-auto">
        As on
        <input type="date" max={getISTTodayDateString()} value={asOn} onChange={(e) => a.set({ asOn: pastDate(e.target.value) })} className={cn(field, 'mt-1 block font-normal sm:w-auto')} />
      </label>
    </>
  )
  return (
    <div className="space-y-4">
      {supplier
        ? <OneSupplier key={supplier} id={supplier} asOn={asOn} enabled={isAdmin} address={a} filters={shared} onPay={setPaying} onChanged={refresh} />
        : <AllSuppliers asOn={asOn} enabled={isAdmin} address={a} filters={shared} onPay={() => setPaying('choose')} />}
      {paying && <PayeePaymentDialog kind="supplier" payee={paying === 'choose' ? null : paying} onClose={() => setPaying(null)} onSaved={refresh} />}
    </div>
  )
}

type Address = ReturnType<typeof useAddress>
interface ViewProps { asOn: string; enabled: boolean; address: Address; filters: React.ReactNode }

function AllSuppliers({ asOn, enabled, address: a, filters, onPay }: ViewProps & { onPay: () => void }) {
  const [exporting, setExporting] = useState(false)
  const q: SupplierQuery = {
    asOn, gradeId: uuidOrNull(a.get('grade')), billType: oneOf(a.get('type'), TYPES), bucket: oneOf(a.get('bucket'), BUCKETS), onlyOpen: a.get('open') === '1', search: a.get('q') ?? '',
    sort: oneOf(a.get('sort'), SORTS) ?? 'open_balance', desc: a.get('dir') !== 'asc',
  }
  const page = Math.max(1, Number.parseInt(a.get('page') ?? '1', 10) || 1)
  const grades = useQuery({ queryKey: ['payables', 'grades'], queryFn: fetchGrades, enabled })
  const report = useQuery({ queryKey: ['payables', 'aging', q, page], queryFn: () => fetchSupplierAging(q, PAGE, (page - 1) * PAGE), enabled, staleTime: 0, placeholderData: keepPreviousData })
  const total = report.data?.totals.parties ?? 0
  const sortBy = (s: SupplierSort) => a.set({ sort: s, dir: q.sort === s && q.desc ? 'asc' : null })

  const exportCsv = async () => {
    setExporting(true)
    try {
      exportToCSV(supplierCsv(await fetchAllSupplierRows(q)), `supplier_payables_as_on_${asOn}`, SUPPLIER_CSV)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Supplier Ledger"
        subtitle={`What we owe each supplier at the agreed rate${report.data && usesInvoiceRate(report.data.totals) ? ', or the invoice rate where none is agreed' : ''}, as on ${formatISTDate(asOn)}`}
        actions={
          <div className="no-print flex flex-wrap items-center gap-2">
            <button type="button" onClick={exportCsv} disabled={exporting || total === 0} className={btn}><Download className="h-4 w-4" aria-hidden="true" /> {exporting ? 'Exporting…' : 'Export CSV'}</button>
            <button type="button" onClick={() => window.print()} disabled={total === 0} className={btn}><Printer className="h-4 w-4" aria-hidden="true" /> Print</button>
            <button type="button" onClick={onPay} className={primaryBtn}><Plus className="h-4 w-4" aria-hidden="true" /> Record payment</button>
          </div>
        }
      />
      <div role="search" aria-label="Report filters" className={filterBar}>
        {filters}
        <label className="w-full text-sm font-medium text-slate-800 sm:w-auto">
          Grade
          <select className={cn(field, 'mt-1 block font-normal sm:w-auto')} value={q.gradeId ?? ''} onChange={(e) => a.set({ grade: e.target.value })}>
            <option value="">All grades</option>
            {(grades.data ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
        <label className="w-full text-sm font-medium text-slate-800 sm:w-auto">
          Bill type
          <select className={cn(field, 'mt-1 block font-normal sm:w-auto')} value={q.billType ?? ''} onChange={(e) => a.set({ type: e.target.value })}>
            <option value="">All</option>
            {TYPES.map((t) => <option key={t} value={t}>{BILL_TYPE_FILTER_LABEL[t]}</option>)}
          </select>
        </label>
        <label className="w-full text-sm font-medium text-slate-800 sm:w-auto">
          Unpaid for
          <select className={cn(field, 'mt-1 block font-normal sm:w-auto')} value={q.bucket ?? ''} onChange={(e) => a.set({ bucket: e.target.value })}>
            <option value="">Any age</option>
            <option value="0-15">0–15 days</option>
            <option value="16-30">16–30 days</option>
            <option value="30+">Over 30 days</option>
          </select>
        </label>
        <SearchBox label="Search name, code or city" value={q.search} onChange={(v) => a.set({ q: v })} />
        <label className="flex h-11 cursor-pointer items-center gap-2 text-sm text-slate-800 md:h-9">
          <input type="checkbox" className="h-4 w-4 accent-primary" checked={q.onlyOpen} onChange={(e) => a.set({ open: e.target.checked ? '1' : null })} /> Only outstanding
        </label>
        <button type="button" onClick={a.clear} disabled={!a.any} className={btn}><RotateCcw className="h-4 w-4" aria-hidden="true" /> Reset</button>
      </div>

      {report.error ? <ErrorState error={report.error} onRetry={() => void report.refetch()} title="Could not load the report" />
        : !report.data ? <Skeleton className="h-64" />
        : (
          <>
            <Totals data={report.data} />
            <LeftOut checks={report.data.checks} />
            {total === 0 ? <EmptyState title="No suppliers for these filters" description="Clear a filter or choose a later date." /> : (
              <>
                <SupplierTable data={report.data} sort={q.sort} desc={q.desc} onSort={sortBy} onOpen={(id) => a.set({ supplier: id, from: null })} dim={report.isPlaceholderData} />
                <Pagination page={page} pageSize={PAGE} total={total} noun={total === 1 ? 'supplier' : 'suppliers'} onPage={(p) => a.set({ page: String(p) })} />
              </>
            )}
            <p className="text-[13px] text-slate-600">{how(usesInvoiceRate(report.data.totals))}</p>
          </>
        )}
    </>
  )
}

const missing = (n: number, what: string) => `${count(n, 'bill')} without an ${what} rate`

/** Under Net payable: the part at the invoice rate, then the bills that have no amount. */
function owedNote(r: { no_agreed_rate: number; no_rate?: number; at_invoice?: number; open_balance: number }): string {
  if (r.no_rate === undefined) return r.no_agreed_rate > 0 ? `Leaves out ${missing(r.no_agreed_rate, 'agreed')}` : ''
  return [atInvoiceText(r.at_invoice, r.open_balance), r.no_rate > 0 && noRateText(r.no_rate)].filter(Boolean).join(' · ')
}
const AtInvoice = ({ part, of }: { part: number | undefined; of: number }) => (part ? <span className={cn(sub, laptopWrap)}>{atInvoiceText(part, of)}</span> : null)

function Totals({ data: { totals: t } }: { data: SupplierAging }) {
  const why = usesInvoiceRate(t) ? 'No bill here has an agreed or invoice rate' : 'No bill here has an agreed rate'
  const owed = (n: number) => (owedUnknown(t) ? <Unknown why={why} /> : rupees(n))
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Kpi label="Net payable" value={owed(t.open_balance)} note={owedNote(t) || count(t.open_bills, 'unpaid bill')} />
      <Kpi label="Overdue (over 30 days)" value={owed(t.over_30)} accent={t.over_30 > 0 ? 'text-red-700' : undefined} note={[atInvoiceText(t.at_invoice_over_30, t.over_30), t.oldest_days !== null && `Oldest ${count(t.oldest_days, 'day')}`].filter(Boolean).join(' · ') || undefined} />
      <Kpi label="Advance with suppliers" value={t.advance === null ? '—' : rupees(t.advance)} note={t.advance === null ? 'Not split by grade, type or age' : 'Not taken off the net payable'} />
      <Kpi label="Rate difference to pay" value={rupees(t.diff_to_pay)} accent="text-blue-700" note={`Paid ${rupees(t.diff_paid)}`} />
      <Kpi label="Rate difference to recover" value={rupees(t.diff_to_recover)} accent="text-red-700" note={`Received ${rupees(t.diff_received)}`} />
    </div>
  )
}

function LeftOut({ checks: c }: { checks: SupplierAging['checks'] }) {
  if (c.dispatch_bills + c.customer_bills === 0) return null
  const parts = [c.dispatch_bills > 0 && count(c.dispatch_bills, 'dispatch bill'), c.customer_bills > 0 && `${count(c.customer_bills, 'bill')} of buyers only (${c.customers.join(', ')})`].filter(Boolean)
  return <Notice><span>{parts.join(' and ')} {c.dispatch_bills + c.customer_bills === 1 ? 'is' : 'are'} left out of these figures. If a buyer is also a supplier, change the party type in Masters.</span></Notice>
}

function SupplierTable({ data, sort, desc, onSort, onOpen, dim }: { data: SupplierAging; sort: SupplierSort; desc: boolean; onSort: (s: SupplierSort) => void; onOpen: (id: string) => void; dim: boolean }) {
  const head = (s: SupplierSort, label: string, left = false, className?: string) => <SortTh label={label} active={sort === s} desc={desc} onSort={() => onSort(s)} left={left} className={className} />
  const inAges = sort === 'over_30' || sort === 'oldest_days'
  const t = data.totals
  const line = (r: Omit<SupplierAging['totals'], 'parties'>) => {
    const unknown = owedUnknown(r)
    const owed = (n: number, part?: number) => (unknown ? <Unknown why={unknownWhy(r)} /> : <>{rupees(n)}<AtInvoice part={part} of={n} /></>)
    const value = (n: number | null, gone: number, what: string) => (
      <>
        {n !== null ? rupees(n) : r.bills > 0 ? <Unknown why={`No ${what} rate`} /> : '—'}
        {gone > 0 && <span className={cn(sub, 'whitespace-normal text-amber-800')}>{missing(gone, what)}</span>}
      </>
    )
    const oldest = r.oldest_days === null ? '—' : count(r.oldest_days, 'day')
    return (
      <>
        <td className={tdr}>
          {tonnes(r.mt)}
          <span className={sub}>C {tonnes(r.c_mt)}</span>
          <span className={sub}>NC {tonnes(r.nc_mt)}</span>
          {r.not_set_mt > 0 && <span className={cn(sub, 'text-amber-800')}>Not set {tonnes(r.not_set_mt)}</span>}
        </td>
        <td className={tdr}>{value(r.invoice_value, r.no_invoice_rate, 'invoice')}</td>
        <td className={tdr}>{value(r.agreed_value, r.no_agreed_rate, 'agreed')}</td>
        <td className={tdr}>
          <span className="flex flex-col items-end gap-1">
            {r.diff_to_pay > 0 && <Chip tone="pay">Pay {rupees(r.diff_to_pay)}</Chip>}
            {r.diff_to_recover > 0 && <Chip tone="recover">Recover {rupees(r.diff_to_recover)}</Chip>}
            {r.diff_to_pay === 0 && r.diff_to_recover === 0 && '—'}
          </span>
        </td>
        <td className={tdr}>
          {unknown && r.paid === 0 ? '—' : rupees(r.paid)}
          {r.diff_paid > 0 && <span className={cn(sub, laptopWrap)}>Diff paid {rupees(r.diff_paid)}</span>}
          {r.diff_received > 0 && <span className={cn(sub, laptopWrap)}>Diff received {rupees(r.diff_received)}</span>}
        </td>
        <td className={cn(tdr, 'font-semibold')}>
          {owed(r.open_balance, r.at_invoice)}
          {(r.advance ?? 0) > 0 && <span className={sub}>Advance {rupees(r.advance ?? 0)}</span>}
        </td>
        <td className={cn(tdr, wideOnly)}>{owed(r.to_15, r.at_invoice_15)}</td>
        <td className={cn(tdr, wideOnly)}>{owed(r.to_30, r.at_invoice_30)}</td>
        <td className={cn(tdr, wideOnly, r.over_30 > 0 && 'text-red-700')}>{owed(r.over_30, r.at_invoice_over_30)}</td>
        <td className={cn(tdr, wideOnly)}>{oldest}</td>
        <td className={cn(tdr, laptopOnly)}>
          {unknown ? <>{owed(0)}<span className={sub}>Oldest {oldest}</span></> : <Stack items={[['0–15', owed(r.to_15, r.at_invoice_15)], ['16–30', owed(r.to_30, r.at_invoice_30)], ['Over 30', <span key="a" className={r.over_30 > 0 ? 'text-red-700' : undefined}>{owed(r.over_30, r.at_invoice_over_30)}</span>], ['Oldest', oldest]]} />}
        </td>
      </>
    )
  }
  return (
    <div className={cn(tableBox, dim && 'opacity-60')}>
      <CardTable>
        <thead className={headRow}>
          <tr>
            {head('party_name', 'Supplier', true)}
            {head('mt', 'MT')}
            {head('invoice_value', 'Invoice value')}
            {head('agreed_value', 'Agreed value')}
            <th scope="col" className={thr}>Rate difference</th>
            {head('paid', 'Paid')}
            {head('open_balance', 'Net payable')}
            <th scope="col" className={cn(thr, wideOnly)}>0–15 days</th>
            <th scope="col" className={cn(thr, wideOnly)}>16–30 days</th>
            {head('over_30', 'Over 30 days', false, wideOnly)}
            {head('oldest_days', 'Oldest unpaid', false, wideOnly)}
            <th scope="col" aria-sort={inAges ? (desc ? 'descending' : 'ascending') : 'none'} className={cn(thr, laptopOnly)}>
              Days unpaid
              <span className="flex justify-end gap-2 text-[13px]">
                <SortButton label="Over 30" active={sort === 'over_30'} desc={desc} onSort={() => onSort('over_30')} />
                <SortButton label="Oldest" active={sort === 'oldest_days'} desc={desc} onSort={() => onSort('oldest_days')} />
              </span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {data.rows.map((r) => (
            <tr key={r.party_id} className="group hover:bg-slate-50">
              <td className={cn(td, 'min-w-40 sticky left-0 z-10 bg-white group-hover:bg-slate-50 print:static')}>
                <button type="button" onClick={() => onOpen(r.party_id)} className={cn(linkBtn, 'print-keep')}>{r.party_name}</button>
                <span className={sub}>{[r.code, r.city, count(r.bills, 'bill')].filter(Boolean).join(' · ')}</span>
              </td>
              {line(r)}
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
          <tr><td className={td}>All {count(t.parties, 'supplier')}<span className={sub}>{count(t.bills, 'bill')}</span></td>{line(t)}</tr>
        </tfoot>
      </CardTable>
    </div>
  )
}

function OneSupplier({ id, asOn, enabled, address: a, filters, onPay, onChanged }: ViewProps & { id: string; onPay: (p: { id: string; name: string }) => void; onChanged: () => void }) {
  const [reversing, setReversing] = useState<Reversing | null>(null)
  const from = pastDate(a.get('from'))
  const start = from && from <= asOn ? from : null
  const q = useQuery({ queryKey: ['payables', 'supplier-ledger', id, start, asOn], queryFn: () => fetchSupplierLedger(id, start, asOn), enabled, staleTime: 0 })
  const l = q.data
  return (
    <>
      <button type="button" onClick={() => a.set({ supplier: null, from: null })} className={cn(linkBtn, 'no-print inline-flex items-center gap-1 text-sm')}><ArrowLeft className="h-4 w-4" aria-hidden="true" /> All suppliers</button>
      <PageHeader
        title={l?.party.name ?? 'Supplier Ledger'}
        subtitle={[l?.party.code, l?.party.city, start ? `${formatISTDate(start)} to ${formatISTDate(asOn)}` : `Up to ${formatISTDate(asOn)}`].filter(Boolean).join(' · ')}
        actions={l && (
          <div className="no-print flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => exportToCSV(supplierLedgerCsv(l), `supplier_ledger_${l.party.name}_${asOn}`, SUPPLIER_LEDGER_CSV)} className={btn}><Download className="h-4 w-4" aria-hidden="true" /> Export CSV</button>
            <button type="button" onClick={() => window.print()} className={btn}><Printer className="h-4 w-4" aria-hidden="true" /> Print</button>
            <button type="button" onClick={() => onPay({ id, name: l.party.name })} className={primaryBtn}><Plus className="h-4 w-4" aria-hidden="true" /> Record payment</button>
          </div>
        )}
      />
      <div role="search" aria-label="Report filters" className={filterBar}>
        {filters}
        <label className="w-full text-sm font-medium text-slate-800 sm:w-auto">
          From (optional)
          <input type="date" max={asOn} value={start ?? ''} onChange={(e) => a.set({ from: pastDate(e.target.value) })} className={cn(field, 'mt-1 block font-normal sm:w-auto')} />
        </label>
      </div>
      {q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Could not load the ledger" />
        : !l ? <Skeleton className="h-64" />
        : <Ledger l={l} onReverse={setReversing} />}
      {reversing && <ReversePaymentDialog kind="supplier" payment={reversing} moved={reversing.moved} onClose={() => setReversing(null)} onSaved={onChanged} />}
    </>
  )
}

interface Reversing { id: string; amount: number; date: string; moved?: number }

/** unknown: the reason, when no bill has an amount yet */
function Balance({ n, unknown }: { n: number; unknown?: string }) {
  if (unknown) return <Unknown why={unknown} />
  return <>{rupees(n)}{n < 0 && <span className={sub}>Advance</span>}</>
}

function Ledger({ l, onReverse }: { l: SupplierLedger; onReverse: (p: Reversing) => void }) {
  const edge = (label: string, date: string | null, n: number, unknown?: string) => (
    <tr className="bg-slate-50 font-semibold">
      <td className={cn(td, 'whitespace-nowrap tabular-nums')}>{date ? formatISTDate(date) : ''}</td>
      <td className={td} colSpan={6}>{label}</td>
      <td className={tdr}><Balance n={n} unknown={unknown} /></td>
      <td />
    </tr>
  )
  const unknown = ledgerUnknown(l)
  const owedWhy = unknown.owed ? unknownWhy(l) : undefined
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Kpi label="Net payable" value={owedWhy ? <Unknown why={owedWhy} /> : rupees(l.open_balance)} note={owedNote(l) || undefined} />
        <Kpi label="Advance" value={rupees(l.advance)} />
        <Kpi label="Net payable less advance" value={owedWhy ? <Unknown why={owedWhy} /> : rupees(l.closing)} note={!owedWhy && l.closing < 0 ? 'The supplier holds our money' : undefined} />
      </div>
      <div className={tableBox}>
        <CardTable>
          <thead className={headRow}>
            <tr>
              <th scope="col" className={th}>Date</th>
              <th scope="col" className={th}>Entry</th>
              <th scope="col" className={thr}>MT</th>
              <th scope="col" className={thr}>Agreed rate (₹/kg)</th>
              <th scope="col" className={thr}>Invoice value</th>
              <th scope="col" className={thr}>Adds</th>
              <th scope="col" className={thr}>Reduces</th>
              <th scope="col" className={thr}>Balance</th>
              <th scope="col" className={thr}>Due on this bill</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {edge('Opening balance', l.from, l.opening, unknown.opening ? owedWhy : undefined)}
            {l.entries.map((e, i) => <EntryRow key={`${e.kind}-${e.id}-${i}`} e={e} why={unknownWhy(l)} balanceWhy={owedWhy} onReverse={onReverse} />)}
            {edge('Closing balance', l.to, l.closing, owedWhy)}
          </tbody>
        </CardTable>
      </div>
      {!!l.moved?.length && <Moved rows={l.moved} onReverse={onReverse} />}
      <p className="text-[13px] text-slate-600">{how(usesInvoiceRate(l))}</p>
    </>
  )
}

/** Money paid for one bill that now pays others, or is an advance. */
function Moved({ rows, onReverse }: { rows: MovedPayment[]; onReverse: (p: Reversing) => void }) {
  const source = (m: MovedPayment) =>
    m.reason === 'NO_BILL' ? 'No bill chosen' : m.reason === 'BILL_DELETED' ? 'Deleted bill' : (
      <><span className="font-id">{m.lorry_no ?? 'No lorry'}</span>{m.bill_date && <span className={sub}>{formatISTDate(m.bill_date)}</span>}</>
    )
  return (
    <section aria-label="Payments moved off a bill" className="space-y-2">
      <h2 className="text-base font-semibold text-slate-900">Payments moved off a bill</h2>
      <p className="text-[13px] text-slate-600">This money now pays the next unpaid bills, oldest first. Anything left is the advance.</p>
      <div className={tableBox}>
        <CardTable>
          <thead className={headRow}>
            <tr>
              <th scope="col" className={th}>Paid for bill</th>
              <th scope="col" className={thr}>Moved</th>
              <th scope="col" className={th}>Why</th>
              <th scope="col" className={th}>Date</th>
              <th scope="col" className={th}>Payment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((m, i) => (
              <tr key={`${m.bill_id}-${m.payments[0]?.id}-${i}`} className="hover:bg-slate-50">
                <td className={td}>{source(m)}</td>
                <td className={tdr}>{rupees(m.amount)}</td>
                <td className={td}>{MOVE_REASON[m.reason]}</td>
                <td className={cn(td, 'whitespace-nowrap tabular-nums')}>{m.on_day ? formatISTDate(m.on_day) : <Unknown why="The day was not recorded" />}</td>
                <td className={td}>
                  {m.payments.map((p) => (
                    <span key={p.id} className="block tabular-nums">
                      {rupees(p.amount)} · {formatISTDate(p.date)}
                      <span className={sub}>{p.payment_mode}{p.payment_mode && p.utr && ' · '}{p.utr && <span className="font-id">{p.utr}</span>}</span>
                      <button type="button" onClick={() => onReverse({ id: p.id, amount: p.amount, date: p.date, moved: m.amount })} aria-label={`Reverse ${rupees(p.amount)} of ${formatISTDate(p.date)}`} className="no-print cursor-pointer inline-flex h-11 items-center text-[13px] font-medium text-red-700 hover:underline md:h-7">Reverse</button>
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </CardTable>
      </div>
    </section>
  )
}

function EntryRow({ e, why: noAmount, balanceWhy, onReverse }: { e: LedgerEntry; why: string; balanceWhy?: string; onReverse: (p: Reversing) => void }) {
  const bill = e.kind === 'BILL'
  const invoiceRate = isAtInvoiceRate(e) && <span className={sub}>at invoice rate</span>
  const figure = (n: number | null | undefined, why: string, fmt: (n: number) => string = rupees) => (!bill ? '' : n === null || n === undefined ? <Unknown why={why} /> : fmt(n))
  return (
    <tr className="hover:bg-slate-50">
      <td className={cn(td, 'whitespace-nowrap tabular-nums')}>{formatISTDate(e.date)}</td>
      <td className={td}>
        <span className={cn('font-medium text-slate-900', e.reversed && 'text-slate-600 line-through')}>{KIND_LABEL[e.kind]}</span>
        {e.lorry_no && <span> · <span className="font-id">{e.lorry_no}</span></span>}
        {e.bill_id && <span className={sub}>{e.grade ?? 'No grade'} · {e.bill_type ?? <span className="text-amber-800">Not set{e.bill_type_reason && ` (${BILL_TYPE_REASON_LABEL[e.bill_type_reason]})`}</span>}</span>}
        {(e.payment_mode || e.utr) && <span className={sub}>{e.payment_mode}{e.payment_mode && e.utr && ' · '}{e.utr && <span className="font-id">{e.utr}</span>}</span>}
        {e.note && <span className={sub}>{e.note}</span>}
        {bill && !!e.diff_value && <span className="mt-1 block"><Chip tone={e.diff_value > 0 ? 'pay' : 'recover'}>{e.diff_value > 0 ? 'Pay' : 'Recover'} {rupees(Math.abs(e.diff_value))}</Chip></span>}
        {e.kind === 'PAYMENT' && !e.reversed && <button type="button" onClick={() => onReverse({ id: e.id, amount: Math.abs(e.change ?? 0), date: e.date })} aria-label={`Reverse ${rupees(Math.abs(e.change ?? 0))}`} className="no-print cursor-pointer inline-flex h-11 items-center text-[13px] font-medium text-red-700 hover:underline md:h-7">Reverse</button>}
      </td>
      <td className={tdr}>{bill && e.mt !== undefined ? tonnes(e.mt) : ''}</td>
      <td className={tdr}>{bill && e.agreed_rate == null ? <span className="text-amber-800">No agreed rate</span> : figure(e.agreed_rate, '', plain2)}</td>
      <td className={tdr}>{figure(e.invoice_value, 'No invoice rate')}</td>
      <td className={tdr}>{e.change === null ? <Unknown why={noAmount} /> : e.change > 0 ? <>{rupees(e.change)}{invoiceRate}</> : ''}</td>
      <td className={tdr}>{e.change !== null && e.change < 0 ? rupees(-e.change) : ''}</td>
      <td className={tdr}><Balance n={e.balance} unknown={balanceWhy} /></td>
      <td className={tdr}>
        {figure(e.open_balance, noAmount)}
        {(e.open_balance ?? 0) > 0 && invoiceRate}
        {bill && (e.open_balance ?? 0) > 0 && <span className={cn(sub, (e.age_days ?? 0) > 30 && 'text-red-700')}>{count(e.age_days ?? 0, 'day')}</span>}
      </td>
    </tr>
  )
}
