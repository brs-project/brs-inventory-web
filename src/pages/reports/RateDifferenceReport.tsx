import { Fragment, useState, useEffect, useMemo, useCallback } from 'react'
import {
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import { format, startOfMonth } from 'date-fns'
import { toast } from 'sonner'
import { supabase } from '@/services/supabaseClient'
import {
  fetchRateDifferenceDetails,
  type RateDifferenceDetailRow,
} from '@/services/reportService'
import { exportToCSV } from '@lib/exportCSV'
import { formatISTDate } from '@lib/dateUtils'
import { errorText } from '@lib/errorText'
import { ErrorState } from '@components/ui/ErrorState'
import { NOT_RATED, SETTLE_NEEDS_INVOICE_RATE, SETTLE_NEEDS_RATE, excludedNote } from '@lib/agreedRate'
import {
  buildPartyItemMatrix,
  compareDeals,
  dealExportRows,
  groupDealsByParty,
  isHighDiff,
  statementLines,
  summarizeDeals,
  summarizeDealsByItem,
  type MatrixCell,
  type PartyDealGroup,
} from '@lib/rateDifference'
import { CardTable } from '@components/ui/CardTable'
import { LoadingState } from '@components/ui/LoadingState'
import { SortButton } from '@components/ui/SortButton'
import { ariaSort } from '@lib/sort'
import { Tabs } from '@components/ui/Tabs'
import { button, iconButton, input } from '@components/ui/styles'
import { cn } from '@lib/utils'
import { RecordPaymentModal } from '@components/billing/RecordPaymentModal'
import { StatusText } from '@components/ui/StatusDot'
import { PageHeader } from '@components/ui/PageHeader'
import { DateRangePicker } from '@components/ui/DateRangePicker'

// Tab definitions
type ReportTab = 'party' | 'item' | 'matrix' | 'sheet'

/** Rupees, or "Not rated" when there is no agreed rate behind the figure. */
const rupees = (n: number | null) =>
  n === null ? NOT_RATED : `₹${money(n)}`
const invoiceRate = (n: number | null) => (n === null ? '—' : `₹${n.toFixed(2)}`)
/** Why this load cannot be paid yet. */
const whyNot = (row: RateDifferenceDetailRow) => (row.bill_rate === null ? SETTLE_NEEDS_INVOICE_RATE : SETTLE_NEEDS_RATE)
const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const rate = (n: number | null) => (n === null ? NOT_RATED : `₹${n.toFixed(2)}`)

/** Money out and money in, one above the other: never one netted figure. */
const TwoTotals = ({ out, amount, back, amountBack }: { out: string; amount: number; back: string; amountBack: number }) => (
  <>
    <div className="whitespace-nowrap"><span className="font-sans text-[13px] font-normal text-slate-600">{out}</span> {rupees(amount)}</div>
    <div className="whitespace-nowrap"><span className="font-sans text-[13px] font-normal text-slate-600">{back}</span> {rupees(amountBack)}</div>
  </>
)
const CellMoney = ({ cell }: { cell: MatrixCell }) =>
  cell.rated === 0 ? <>{NOT_RATED}</> : <TwoTotals out="To pay" amount={cell.toPay} back="To receive" amountBack={cell.toReceive} />

export function RateDifferenceReport() {
  const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const startOfMonthIST = format(startOfMonth(new Date()), 'yyyy-MM-dd')

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [items, setItems] = useState<RateDifferenceDetailRow[]>([])
  const [partiesList, setPartiesList] = useState<{ id: string; name: string; code?: string }[]>([])
  const [itemsList, setItemsList] = useState<string[]>([])

  // Top Filters
  const [activeTab, setActiveTab] = useState<ReportTab>('party')
  const [selectedParty, setSelectedParty] = useState<string>('all')
  const [selectedItem, setSelectedItem] = useState<string>('all')
  const [selectedStatus, setSelectedStatus] = useState<string>('all')
  const [dateFrom, setDateFrom] = useState<string>(startOfMonthIST)
  const [dateTo, setDateTo] = useState<string>(todayIST)
  const [searchQuery, setSearchQuery] = useState<string>('')

  // Party Drill-down accordion state
  const [expandedParties, setExpandedParties] = useState<Record<string, boolean>>({})

  // Sheet View Sorting State
  const [sortField, setSortField] = useState<keyof RateDifferenceDetailRow>('bill_date')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc')

  // Payment Settlement Modal State
  const [paymentModalRow, setPaymentModalRow] = useState<RateDifferenceDetailRow | null>(null)

  // Fetch report data
  const loadData = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [rows, pRes] = await Promise.all([
        fetchRateDifferenceDetails(),
        supabase.from('parties').select('id, name, code').order('name'),
      ])

      if (pRes.error) throw pRes.error

      setItems(rows)
      setPartiesList(pRes.data ?? [])

      // Extract unique item names
      const uniqueItems = Array.from(new Set(rows.map((r) => r.item_name).filter(Boolean)))
      setItemsList(uniqueItems)
    } catch (err) {
      console.error('Error fetching sauda report:', err)
      setLoadError(errorText(err, 'Check your connection and try again.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Filtered dataset
  const filteredItems = useMemo(() => {
    return items.filter((row) => {
      // Date range check
      if (dateFrom && row.bill_date < dateFrom) return false
      if (dateTo && row.bill_date > dateTo) return false

      // Party filter
      if (selectedParty !== 'all' && row.party_id !== selectedParty) return false

      // Item filter
      if (selectedItem !== 'all' && row.item_name !== selectedItem) return false

      // Status filter
      if (selectedStatus !== 'all' && row.payment_status !== selectedStatus) return false

      // Free text search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim()
        const match =
          row.party_name.toLowerCase().includes(q) ||
          (row.party_code && row.party_code.toLowerCase().includes(q)) ||
          row.item_name.toLowerCase().includes(q) ||
          (row.lorry_no && row.lorry_no.toLowerCase().includes(q)) ||
          (row.notes && row.notes.toLowerCase().includes(q)) ||
          row.bill_date.includes(q)
        if (!match) return false
      }

      return true
    })
  }, [items, dateFrom, dateTo, selectedParty, selectedItem, selectedStatus, searchQuery])

  // Top 4 Summary KPI Cards
  const kpis = useMemo(() => summarizeDeals(filteredItems), [filteredItems])

  // Tab 1: Party-wise aggregated groups
  const partyGroups = useMemo(() => groupDealsByParty(filteredItems), [filteredItems])

  // Tab 2: Item-wise aggregated summary
  const itemSummaries = useMemo(() => summarizeDealsByItem(filteredItems), [filteredItems])

  // Tab 3: Party x Item Pivot Matrix
  const matrixData = useMemo(() => buildPartyItemMatrix(filteredItems), [filteredItems])

  // Tab 4: Sorted Detailed Sheet Rows
  const sortedSheetRows = useMemo(
    () => [...filteredItems].sort((a, b) => compareDeals(a, b, sortField, sortDirection)),
    [filteredItems, sortField, sortDirection]
  )

  const handleSort = (field: keyof RateDifferenceDetailRow) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
  }

  const sortOf = (field: keyof RateDifferenceDetailRow) => (sortField === field ? sortDirection : false)

  // Toggle Accordion
  const togglePartyExpand = (partyId: string) => {
    setExpandedParties((prev) => ({
      ...prev,
      [partyId]: !prev[partyId],
    }))
  }

  // Copy WhatsApp Settlement Summary
  const copyWhatsAppStatement = (group: PartyDealGroup) => {
    const lines = statementLines(group, dateFrom, dateTo)

    navigator.clipboard.writeText(lines.join('\n')).then(
      () => toast.success(`WhatsApp statement copied for ${group.partyName}`),
      () => toast.error('Failed to copy to clipboard')
    )
  }

  // Print Statement trigger
  const handlePrint = () => {
    window.print()
  }

  // Export to CSV
  const handleExportCSV = () => {
    if (filteredItems.length === 0) {
      toast.warning('No data to export')
      return
    }

    const exportData = dealExportRows(filteredItems)

    exportToCSV(exportData, `Rate_Difference_Statement_${dateFrom}_to_${dateTo}`)
  }

  const lab = 'mb-1 block text-sm font-medium text-slate-800'
  const inp = input(false, 'md:h-9')

  return (
    <div className="space-y-4 max-w-full print:p-0">
      {/* Print Specific CSS */}
      <style>{`
        @media print {
          nav, aside, header, .no-print { display: none !important; }
          .print-full-width { width: 100% !important; max-width: 100% !important; margin: 0 !important; }
          table { width: 100% !important; border-collapse: collapse !important; font-size: 10px !important; }
          th, td { padding: 4px 6px !important; border: 1px solid #e2e8f0 !important; }
          body { background: white !important; font-size: 11px !important; }
        }
      `}</style>

      <div className="hidden print:block">
        <p className="text-[13pt] font-semibold">BRS Metals Enterprise</p>
        <p className="text-[16pt] font-semibold">Rate difference report</p>
        <p className="text-[10pt] tabular-nums">
          {dateFrom && dateTo ? `${formatISTDate(dateFrom)} to ${formatISTDate(dateTo)}` : 'All dates'} · printed {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}
        </p>
      </div>

      <div className="no-print">
        <PageHeader
          title="Rate difference report"
          subtitle="What is owed to each supplier, and what has been paid."
          actions={
            <>
              <button type="button" onClick={loadData} disabled={loading} className={button()}>
                Refresh
              </button>
              <button type="button" onClick={handlePrint} disabled={!!loadError} className={button()}>
                Print
              </button>
              <button type="button" onClick={handleExportCSV} disabled={!!loadError} className={button()}>
                Export CSV
              </button>
            </>
          }
        />
      </div>

      {!loadError && <p className="text-sm tabular-nums text-slate-700">
        {kpis.totalQty.toFixed(3)} MT across {filteredItems.length} deals · <strong>To pay ₹{money(kpis.toPay)}</strong> · <strong>To receive ₹{money(kpis.toReceive)}</strong> · paid ₹{money(kpis.paid)} · received ₹{money(kpis.received)}
        {kpis.highDiffCount > 0 && <> · <span className="text-red-700">{kpis.highDiffCount} with a difference of ₹1,000 or more</span></>}
        {kpis.unratedCount > 0 && <> · <strong>{excludedNote(kpis.unratedCount)} of the amounts</strong></>}
      </p>}

      <div className="no-print flex flex-wrap items-end gap-4">
        <DateRangePicker value={{ from: dateFrom, to: dateTo }} onChange={(r) => { setDateFrom(r.from); setDateTo(r.to) }} />
        <div className="w-full sm:w-52">
          <label htmlFor="rd-party" className={lab}>Supplier</label>
          <select id="rd-party" value={selectedParty} onChange={(e) => setSelectedParty(e.target.value)} className={inp}>
            <option value="all">All suppliers</option>
            {partiesList.map((p) => (
              <option key={p.id} value={p.id}>{p.name} {p.code ? `(${p.code})` : ''}</option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-44">
          <label htmlFor="rd-item" className={lab}>Grade</label>
          <select id="rd-item" value={selectedItem} onChange={(e) => setSelectedItem(e.target.value)} className={inp}>
            <option value="all">All grades</option>
            {itemsList.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-40">
          <label htmlFor="rd-status" className={lab}>Payment</label>
          <select id="rd-status" value={selectedStatus} onChange={(e) => setSelectedStatus(e.target.value)} className={inp}>
            <option value="all">All</option>
            <option value="pending">Pending</option>
            <option value="partial">Part paid</option>
            <option value="paid">Paid</option>
          </select>
        </div>
        <div className="w-full sm:w-56">
          <label htmlFor="rd-search" className={lab}>Search</label>
          <input id="rd-search" type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Supplier, grade or lorry" className={inp} />
        </div>
      </div>

      <Tabs
        label="Report view"
        active={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'party', label: 'By supplier' },
          { id: 'item', label: 'By grade' },
          { id: 'matrix', label: 'Supplier × grade' },
          { id: 'sheet', label: 'All deals' },
        ]}
      />

      {/* =========================================================================
          TAB CONTENT AREA
      ========================================================================= */}
      {loading ? (
        <LoadingState />
      ) : loadError ? (
        <ErrorState title="Could not load the report" error={loadError} onRetry={loadData} />
      ) : filteredItems.length === 0 ? (
        <div className="py-16 text-center rounded-md bg-white border border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">No deals in this range</h3>
          <p className="text-[13px] text-slate-600 mt-1">
            Change the dates or clear the filters.
          </p>
        </div>
      ) : (
        <>
          {/* ===================================================================
              TAB 1: PARTY-WISE DRILL-DOWN (Default)
          =================================================================== */}
          {activeTab === 'party' && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <CardTable>
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                      <th data-card="corner" className="py-2.5 px-2.5 w-10 text-center">#</th>
                      <th data-card="title" className="py-2.5 px-2.5">Party Name</th>
                      <th className="py-2.5 px-2.5 text-right">Deals</th>
                      <th className="py-2.5 px-2.5 text-right">Total Qty (MT)</th>
                      <th className="py-2.5 px-2.5 text-right">Paid (₹)</th>
                      <th className="py-2.5 px-2.5 text-right">Received (₹)</th>
                      <th className="py-2.5 px-2.5 text-right">To pay (₹)</th>
                      <th className="py-2.5 px-2.5 text-right">To receive (₹)</th>
                      <th data-card="actions" className="py-2.5 px-2.5 text-right no-print sticky right-0 bg-slate-50">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {partyGroups.map((group) => {
                      const isExpanded = !!expandedParties[group.partyId]
                      return (
                        <Fragment key={group.partyId}>
                          {/* Master Party Row */}
                          <tr
                            onClick={() => togglePartyExpand(group.partyId)}
                            className="hover:bg-slate-50 cursor-pointer transition-colors font-medium"
                          >
                            <td className="py-2 px-2.5 text-center">
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                aria-label={`Deals of ${group.partyName}`}
                                className={iconButton('md:h-8 md:w-8')}
                              >
                                {isExpanded ? (
                                  <ChevronDown className="h-4 w-4 text-slate-600" />
                                ) : (
                                  <ChevronRight className="h-4 w-4" />
                                )}
                              </button>
                            </td>
                            <td className="py-2 px-2.5 font-semibold text-slate-900">
                              <div className="flex items-center gap-2">
                                <span>{group.partyName}</span>
                                {group.partyCode && (
                                  <span className="whitespace-nowrap text-[13px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                                    {group.partyCode}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono text-slate-600">
                              {group.totalDeals}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900">
                              {group.totalQty.toFixed(3)}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900">
                              {rupees(group.unratedCount === group.totalDeals ? null : group.paid)}
                              {group.unratedCount > 0 && group.unratedCount < group.totalDeals && (
                                <div className="font-sans text-[13px] font-normal text-slate-600">{excludedNote(group.unratedCount)}</div>
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono text-slate-900 font-semibold">
                              {rupees(group.unratedCount === group.totalDeals ? null : group.received)}
                            </td>
                            <td className={cn('py-2 px-2.5 text-right font-mono font-semibold', group.toPay > 0 ? 'text-red-700' : 'text-slate-900')}>
                              {rupees(group.unratedCount === group.totalDeals ? null : group.toPay)}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900">
                              {rupees(group.unratedCount === group.totalDeals ? null : group.toReceive)}
                            </td>
                            <td
                              className="py-2 px-2.5 text-right no-print sticky right-0 bg-white"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => copyWhatsAppStatement(group)}
                                  className={button('outline', 'px-3')}
                                  title="Copy clean WhatsApp summary"
                                >
                                  <span>Copy for WhatsApp</span>
                                </button>
                              </div>
                            </td>
                          </tr>

                          {/* Inline Sub-Table Accordion */}
                          {isExpanded && (
                            <tr className="bg-slate-50/70">
                              <td colSpan={9} className="p-3 pl-12 pr-4">
                                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                                  <CardTable>
                                    <thead>
                                      <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                                        <th className="py-2 px-2.5">Date</th>
                                        <th className="py-2 px-2.5">Item / Scrap Grade</th>
                                        <th className="py-2 px-2.5">Lorry no.</th>
                                        <th className="py-2 px-2.5 text-right">Qty (MT)</th>
                                        <th className="py-2 px-2.5 text-right">Invoice rate</th>
                                        <th className="py-2 px-2.5 text-right">Agreed rate</th>
                                        <th className="py-2 px-2.5 text-right">Diff (₹)</th>
                                        <th className="py-2 px-2.5 text-right">Total Amount (₹)</th>
                                        <th className="py-2 px-2.5 text-right">Balance (₹)</th>
                                        <th className="py-2 px-2.5 text-center">Status</th>
                                        <th data-card="actions" className="py-2 px-2.5 text-right no-print sticky right-0 bg-slate-50">Action</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {group.rows.map((row) => (
                                        <tr
                                          key={row.bill_id}
                                          className="hover:bg-slate-50/50 transition-colors"
                                        >
                                          <td className="py-2 px-2.5 font-mono text-slate-600 whitespace-nowrap">
                                            {formatISTDate(row.bill_date)}
                                          </td>
                                          <td className="py-2 px-2.5 font-semibold text-slate-900">
                                            {row.item_name}
                                          </td>
                                          <td className="py-2 px-2.5 font-mono text-slate-600">
                                            {row.lorry_no || '—'}
                                          </td>
                                          <td className="py-2 px-2.5 text-right font-mono font-semibold">
                                            {row.qty.toFixed(3)}
                                          </td>
                                          <td className="py-2 px-2.5 text-right font-mono text-slate-600">
                                            {invoiceRate(row.bill_rate)}
                                          </td>
                                          <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900">
                                            {rate(row.sauda_rate)}
                                          </td>
                                          <td className="py-2 px-2.5 text-right font-mono font-semibold">
                                            {row.difference === null ? NOT_RATED : <span
                                              className={cn(
                                                'px-1.5 py-0.5 rounded text-[13px]',
                                                isHighDiff(row)
                                                  ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                                  : row.difference < 0
                                                    ? 'bg-blue-50 text-blue-700'
                                                    : 'text-slate-900'
                                              )}
                                            >
                                              {row.difference >= 0 ? '+' : ''}₹{row.difference.toFixed(2)}
                                              {isHighDiff(row) && ' (high)'}
                                            </span>}
                                          </td>
                                          <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900">
                                            {rupees(row.total_amount)}
                                          </td>
                                          <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-900">
                                            {rupees(row.balance_amount)}
                                          </td>
                                          <td className="py-2 px-2.5 text-center">
                                            <StatusText label={row.payment_status === 'paid' ? 'Paid' : row.payment_status === 'partial' ? 'Part paid' : 'Pending'} tone={row.payment_status === 'paid' ? 'success' : 'warning'} />
                                          </td>
                                          <td className="py-2 px-2.5 text-right no-print sticky right-0 bg-white">
                                            {row.payment_status === 'paid' ? (
                                              <span className="text-[13px] text-slate-600">Paid</span>
                                            ) : row.total_amount === null ? (
                                              <span className="text-[13px] text-slate-600" title={whyNot(row)}>—</span>
                                            ) : (
                                              <button
                                                type="button"
                                                onClick={() => setPaymentModalRow(row)}
                                                className={button('outline', 'px-3')}
                                              >
                                                Record payment
                                              </button>
                                            )}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </CardTable>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                  {/* Sticky Grand Totals Row */}
                  <tfoot>
                    <tr className="bg-slate-100 font-semibold border-t-2 border-slate-300">
                      <td colSpan={2} className="py-2.5 px-2.5 text-slate-900">
                        Grand Totals ({partyGroups.length} Parties)
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono">{filteredItems.length}</td>
                      <td className="py-2.5 px-2.5 text-right font-mono">{kpis.totalQty.toFixed(3)}</td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-slate-900">
                        ₹{money(kpis.paid)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-slate-900">
                        ₹{money(kpis.received)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-slate-900">
                        ₹{money(kpis.toPay)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-slate-900">
                        ₹{money(kpis.toReceive)}
                      </td>
                      <td className="no-print"></td>
                    </tr>
                  </tfoot>
                </CardTable>
              </div>
            </div>
          )}

          {/* ===================================================================
              TAB 2: ITEM-WISE SUMMARY
          =================================================================== */}
          {activeTab === 'item' && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <CardTable>
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                      <th className="py-2.5 px-2.5">Item Name / Scrap Grade</th>
                      <th className="py-2.5 px-2.5 text-center">HSN Code</th>
                      <th className="py-2.5 px-2.5 text-right">Deals</th>
                      <th className="py-2.5 px-2.5 text-right">Total Qty (MT)</th>
                      <th className="py-2.5 px-2.5 text-right">Avg Invoice rate (₹)</th>
                      <th className="py-2.5 px-2.5 text-right">Wtd Avg Agreed rate (₹)</th>
                      <th className="py-2.5 px-2.5 text-right">Wtd Avg Diff (₹/kg)</th>
                      <th className="py-2.5 px-2.5 text-right">To pay (₹)</th>
                      <th className="py-2.5 px-2.5 text-right">To receive (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {itemSummaries.map((item) => (
                      <tr
                        key={item.itemName}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-2.5 px-2.5 font-semibold text-slate-900">
                          {item.itemName}
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-mono text-slate-600">
                          {item.hsnCode}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono text-slate-600">
                          {item.totalDeals}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono font-semibold text-slate-900">
                          {item.totalQty.toFixed(3)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono text-slate-600">
                          {invoiceRate(item.avgBillRate)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono font-semibold text-slate-900">
                          {rate(item.weightedAvgSaudaRate)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono font-semibold">
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded text-[13px]',
                              Math.abs(item.weightedAvgDiff ?? 0) >= 1000
                                ? 'bg-rose-50 text-rose-700 font-bold border border-rose-200'
                                : 'text-slate-900'
                            )}
                          >
                            {rate(item.weightedAvgDiff)}
                          </span>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono font-semibold text-slate-900">
                          {rupees(item.unratedCount === item.totalDeals ? null : item.toPay)}
                          {item.unratedCount > 0 && item.unratedCount < item.totalDeals && (
                            <div className="font-sans text-[13px] font-normal text-slate-600">{excludedNote(item.unratedCount)}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono font-semibold text-slate-900">
                          {rupees(item.unratedCount === item.totalDeals ? null : item.toReceive)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-semibold border-t-2 border-slate-300">
                      <td colSpan={2} className="py-2.5 px-2.5 text-slate-900">
                        Total Across All Items
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono">{filteredItems.length}</td>
                      <td className="py-2.5 px-2.5 text-right font-mono">{kpis.totalQty.toFixed(3)}</td>
                      <td colSpan={2}></td>
                      <td className="py-2.5 px-2.5 text-right font-mono">
                        {rate(kpis.weightedAvgDiff)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-slate-900">
                        ₹{money(kpis.toPay)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono text-slate-900">
                        ₹{money(kpis.toReceive)}
                      </td>
                    </tr>
                  </tfoot>
                </CardTable>
              </div>
            </div>
          )}

          {/* ===================================================================
              TAB 3: PARTY × ITEM MATRIX (Pivot View)
          =================================================================== */}
          {activeTab === 'matrix' && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <CardTable>
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                      <th className="py-2.5 px-2.5 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                        Party Name
                      </th>
                      {matrixData.distinctItems.map((item) => (
                        <th key={item} className="py-2.5 px-2.5 text-right min-w-[130px]">
                          {item}
                        </th>
                      ))}
                      <th className="py-2.5 px-2.5 text-right font-semibold bg-slate-50 text-slate-900 border-l border-slate-200 min-w-[140px]">
                        Row total (₹)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {matrixData.rows.map((pRow) => (
                      <tr
                        key={pRow.partyName}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-2.5 px-2.5 font-semibold text-slate-900 sticky left-0 bg-white z-10 border-r border-slate-200">
                          {pRow.partyName}
                        </td>
                        {matrixData.distinctItems.map((item) => {
                          const cell = pRow.items[item]
                          return (
                            <td key={item} className="py-2.5 px-2.5 text-right font-mono">
                              {cell ? (
                                <div>
                                  <div className="font-semibold text-slate-900">
                                    <CellMoney cell={cell} />
                                  </div>
                                  <div className="text-[13px] text-slate-600 font-medium">
                                    {cell.qty.toFixed(3)} MT
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-600">—</span>
                              )}
                            </td>
                          )
                        })}
                        <td className="py-2.5 px-2.5 text-right font-mono font-semibold text-slate-900 bg-slate-50 border-l border-slate-200">
                          <div>
                            <CellMoney cell={pRow.total} />
                            <div className="text-[13px] text-slate-600">
                              {pRow.total.qty.toFixed(3)} MT
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {/* Matrix Grand Column Totals Footer */}
                  <tfoot>
                    <tr className="bg-slate-100 font-semibold border-t-2 border-slate-300">
                      <td className="py-2.5 px-2.5 text-slate-900 sticky left-0 bg-slate-100 z-10 border-r border-slate-200">
                        Column Totals
                      </td>
                      {matrixData.distinctItems.map((item) => {
                        const col = matrixData.columnTotals[item]
                        return (
                          <td key={item} className="py-2.5 px-2.5 text-right font-mono">
                            <div>
                              <CellMoney cell={col} />
                              <div className="text-[13px] text-slate-600">{col.qty.toFixed(3)} MT</div>
                            </div>
                          </td>
                        )
                      })}
                      <td className="py-2.5 px-2.5 text-right font-mono font-semibold text-slate-900 bg-slate-50 border-l border-slate-200">
                        <div>
                          <CellMoney cell={matrixData.grand} />
                          <div className="text-[13px] text-slate-600">
                            {matrixData.grand.qty.toFixed(3)} MT
                          </div>
                        </div>
                      </td>
                    </tr>
                  </tfoot>
                </CardTable>
              </div>
            </div>
          )}

          {/* ===================================================================
              TAB 4: DETAILED SHEET VIEW (Excel Table)
          =================================================================== */}
          {activeTab === 'sheet' && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <CardTable>
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                      <th scope="col" aria-sort={ariaSort(sortOf('bill_date'))} className="px-2 py-2.5">
                        <SortButton dir={sortOf('bill_date')} onClick={() => handleSort('bill_date')}>Date</SortButton>
                      </th>
                      <th scope="col" aria-sort={ariaSort(sortOf('party_name'))} className="px-2 py-2.5">
                        <SortButton dir={sortOf('party_name')} onClick={() => handleSort('party_name')}>Party Name</SortButton>
                      </th>
                      <th scope="col" aria-sort={ariaSort(sortOf('item_name'))} className="px-2 py-2.5">
                        <SortButton dir={sortOf('item_name')} onClick={() => handleSort('item_name')}>Item</SortButton>
                      </th>
                      <th scope="col" aria-sort={ariaSort(sortOf('qty'))} className="px-2 py-2.5 text-right">
                        <SortButton dir={sortOf('qty')} onClick={() => handleSort('qty')}>Qty</SortButton>
                      </th>
                      <th scope="col" aria-sort={ariaSort(sortOf('bill_rate'))} className="px-2 py-2.5 text-right">
                        <SortButton dir={sortOf('bill_rate')} onClick={() => handleSort('bill_rate')}>Invoice rate</SortButton>
                      </th>
                      <th scope="col" aria-sort={ariaSort(sortOf('sauda_rate'))} className="px-2 py-2.5 text-right">
                        <SortButton dir={sortOf('sauda_rate')} onClick={() => handleSort('sauda_rate')}>Agreed rate</SortButton>
                      </th>
                      <th scope="col" aria-sort={ariaSort(sortOf('difference'))} className="px-2 py-2.5 text-right">
                        <SortButton dir={sortOf('difference')} onClick={() => handleSort('difference')}>Difference</SortButton>
                      </th>
                      <th scope="col" aria-sort={ariaSort(sortOf('total_amount'))} className="px-2 py-2.5 text-right">
                        <SortButton dir={sortOf('total_amount')} onClick={() => handleSort('total_amount')}>Total Amount</SortButton>
                      </th>
                      <th scope="col" aria-sort={ariaSort(sortOf('paid_amount'))} className="px-2 py-2.5 text-right">
                        <SortButton dir={sortOf('paid_amount')} onClick={() => handleSort('paid_amount')}>Paid</SortButton>
                      </th>
                      <th scope="col" aria-sort={ariaSort(sortOf('balance_amount'))} className="px-2 py-2.5 text-right">
                        <SortButton dir={sortOf('balance_amount')} onClick={() => handleSort('balance_amount')}>Balance</SortButton>
                      </th>
                      <th className="py-2.5 px-2 text-center">Status</th>
                      <th data-card="actions" className="py-2.5 px-2 text-right no-print sticky right-0 bg-slate-50">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {sortedSheetRows.map((row) => (
                      <tr
                        key={row.bill_id}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-2.5 px-2 font-mono text-slate-600 whitespace-nowrap">
                          {formatISTDate(row.bill_date)}
                        </td>
                        <td className="py-2.5 px-2 font-semibold text-slate-900 whitespace-nowrap">
                          {row.party_name}
                        </td>
                        <td className="py-2.5 px-2 text-slate-700 whitespace-nowrap">
                          {row.item_name}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold">
                          {row.qty.toFixed(3)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-600">
                          {invoiceRate(row.bill_rate)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-900">
                          {rate(row.sauda_rate)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono">
                          {row.difference === null ? NOT_RATED : <span className={isHighDiff(row) ? 'text-red-700' : 'text-slate-900'}>
                            {row.difference >= 0 ? '+' : '−'}₹{Math.abs(row.difference).toFixed(2)}
                            {isHighDiff(row) && ' (high)'}
                          </span>}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-900">
                          {rupees(row.total_amount)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-slate-900 font-semibold">
                          ₹{money(row.paid_amount)}
                        </td>
                        <td className={cn('py-2.5 px-2 text-right font-mono font-semibold', row.balance_amount !== null && row.balance_amount > 0 ? 'text-red-700' : 'text-slate-900')}>
                          {rupees(row.balance_amount)}
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <StatusText label={row.payment_status === 'paid' ? 'Paid' : row.payment_status === 'partial' ? 'Part paid' : 'Pending'} tone={row.payment_status === 'paid' ? 'success' : 'warning'} />
                        </td>
                        <td className="py-2.5 px-2 text-right no-print sticky right-0 bg-white">
                          {row.payment_status === 'paid' ? (
                            <span className="text-[13px] text-slate-600">Paid</span>
                          ) : row.total_amount === null ? (
                            <span className="text-[13px] text-slate-600" title={whyNot(row)}>—</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPaymentModalRow(row)}
                              className={button('outline', 'px-3')}
                            >
                              Record payment
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {/* Sticky Footer Totals */}
                  <tfoot>
                    <tr className="bg-slate-100 font-semibold border-t-2 border-slate-300">
                      <td colSpan={3} className="py-2.5 px-2 text-slate-900">
                        Total ({sortedSheetRows.length} Deals)
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono">{kpis.totalQty.toFixed(3)}</td>
                      <td colSpan={3}></td>
                      <td></td>
                      <td className="py-2.5 px-2 text-right font-mono text-slate-900">
                        <TwoTotals out="Paid" amount={kpis.paid} back="Received" amountBack={kpis.received} />
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono text-slate-900">
                        <TwoTotals out="To pay" amount={kpis.toPay} back="To receive" amountBack={kpis.toReceive} />
                      </td>
                      <td colSpan={2} className="no-print"></td>
                    </tr>
                  </tfoot>
                </CardTable>
              </div>
            </div>
          )}
        </>
      )}

      <RecordPaymentModal
        open={paymentModalRow !== null}
        onClose={() => setPaymentModalRow(null)}
        bill={paymentModalRow && { id: paymentModalRow.bill_id, label: `${paymentModalRow.item_name} (${paymentModalRow.qty.toFixed(3)} MT)`, supplier: paymentModalRow.party_name }}
        onSaved={() => { toast.success('Payment recorded.'); void loadData() }}
      />
    </div>
  )
}

export default RateDifferenceReport
