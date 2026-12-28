import { Fragment, useState, useEffect, useMemo, useCallback } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  ArrowUpDown,
  X,
} from 'lucide-react'
import { format, startOfMonth } from 'date-fns'
import { toast } from 'sonner'
import { supabase } from '@/services/supabaseClient'
import {
  fetchRateDifferenceDetails,
  recordBillPayment,
  type RateDifferenceDetailRow,
} from '@/services/reportService'
import { exportToCSV } from '@lib/exportCSV'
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
  type PartyDealGroup,
} from '@lib/rateDifference'
import { cn } from '@lib/utils'
import { StatusText } from '@components/ui/StatusDot'
import { PageHeader } from '@components/ui/PageHeader'
import { DateRangePicker } from '@components/ui/DateRangePicker'

// Tab definitions
type ReportTab = 'party' | 'item' | 'matrix' | 'sheet'

/** Rupees, or "Not rated" when there is no agreed rate behind the figure. */
const rupees = (n: number | null, digits = 2) =>
  n === null ? NOT_RATED : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: digits })}`
const invoiceRate = (n: number | null) => (n === null ? '—' : `₹${n.toFixed(2)}`)
/** Why this load cannot be paid yet. */
const whyNot = (row: RateDifferenceDetailRow) => (row.bill_rate === null ? SETTLE_NEEDS_INVOICE_RATE : SETTLE_NEEDS_RATE)
const rate = (n: number | null) => (n === null ? NOT_RATED : `₹${n.toFixed(2)}`)

export function RateDifferenceReport() {
  const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const startOfMonthIST = format(startOfMonth(new Date()), 'yyyy-MM-dd')

  const [loading, setLoading] = useState(true)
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
  const [payAmount, setPayAmount] = useState<number | string>('')
  const [payMode, setPayMode] = useState<string>('Bank Transfer / RTGS')
  const [payRef, setPayRef] = useState<string>('')
  const [isSubmittingPay, setIsSubmittingPay] = useState(false)

  // Fetch report data
  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [rows, pRes] = await Promise.all([
        fetchRateDifferenceDetails(),
        supabase.from('parties').select('id, name, code').order('name'),
      ])

      setItems(rows)
      if (pRes.data) setPartiesList(pRes.data)

      // Extract unique item names
      const uniqueItems = Array.from(new Set(rows.map((r) => r.item_name).filter(Boolean)))
      setItemsList(uniqueItems)
    } catch (err: any) {
      console.error('Error fetching sauda report:', err)
      toast.error('Failed to load report data from Supabase', {
        description: err.message,
      })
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

  // Toggle Accordion
  const togglePartyExpand = (partyId: string) => {
    setExpandedParties((prev) => ({
      ...prev,
      [partyId]: !prev[partyId],
    }))
  }

  // Open Payment Modal
  const openPayModal = (item: RateDifferenceDetailRow) => {
    if (item.total_amount === null || item.balance_amount === null) {
      toast.error(whyNot(item))
      return
    }
    setPaymentModalRow(item)
    setPayAmount(Math.abs(item.balance_amount || item.total_amount))   // over-billed loads are negative; payments are not
    setPayMode('Bank Transfer / RTGS')
    setPayRef('')
  }

  // Submit Payment Settlement
  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!paymentModalRow) return

    const amountNum = Number(payAmount)
    if (isNaN(amountNum) || amountNum <= 0) {
      toast.error('Please enter a valid payment amount')
      return
    }

    setIsSubmittingPay(true)
    try {
      await recordBillPayment(paymentModalRow.bill_id, {
        amountPaidNow: amountNum,
        paymentMode: payMode,
        paymentReference: payRef,
        currentPaid: paymentModalRow.paid_amount,
        totalAmount: paymentModalRow.total_amount,
      })

      toast.success(
        `Payment of ₹${amountNum.toLocaleString('en-IN')} recorded for ${paymentModalRow.party_name}`
      )
      setPaymentModalRow(null)
      loadData()
    } catch (err: any) {
      console.error('Error submitting payment:', err)
      toast.error('Failed to record payment', { description: err.message })
    } finally {
      setIsSubmittingPay(false)
    }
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

  const lab = 'mb-1 block text-sm font-medium text-slate-700'
  const inp =
    'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30'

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
          {dateFrom && dateTo ? `${dateFrom} to ${dateTo}` : 'All dates'} · printed {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}
        </p>
      </div>

      <div className="no-print">
        <PageHeader
          title="Rate difference report"
          subtitle="What is owed to each supplier, and what has been paid."
          actions={
            <>
              <button type="button" onClick={loadData} disabled={loading} className="h-[38px] cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60">
                Refresh
              </button>
              <button type="button" onClick={handlePrint} className="h-[38px] cursor-pointer rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50">
                Print
              </button>
              <button type="button" onClick={handleExportCSV} className="h-[38px] cursor-pointer rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700">
                Export CSV
              </button>
            </>
          }
        />
      </div>

      <p className="text-sm tabular-nums text-slate-700">
        {kpis.totalQty.toFixed(3)} MT across {filteredItems.length} deals · to pay ₹{kpis.totalPayable.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · paid ₹{kpis.totalPaid.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · <strong className={kpis.netBalance > 0 ? 'text-red-700' : 'text-slate-900'}>balance ₹{kpis.netBalance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
        {kpis.highDiffCount > 0 && <> · <span className="text-red-700">{kpis.highDiffCount} with a difference of ₹1,000 or more</span></>}
        {kpis.unratedCount > 0 && <> · <strong>{excludedNote(kpis.unratedCount)} of the amounts</strong></>}
      </p>

      <div className="no-print flex flex-wrap items-end gap-4">
        <DateRangePicker value={{ from: dateFrom, to: dateTo }} onChange={(r) => { setDateFrom(r.from); setDateTo(r.to) }} />
        <div className="w-52">
          <label htmlFor="rd-party" className={lab}>Supplier</label>
          <select id="rd-party" value={selectedParty} onChange={(e) => setSelectedParty(e.target.value)} className={inp}>
            <option value="all">All suppliers</option>
            {partiesList.map((p) => (
              <option key={p.id} value={p.id}>{p.name} {p.code ? `(${p.code})` : ''}</option>
            ))}
          </select>
        </div>
        <div className="w-44">
          <label htmlFor="rd-item" className={lab}>Grade</label>
          <select id="rd-item" value={selectedItem} onChange={(e) => setSelectedItem(e.target.value)} className={inp}>
            <option value="all">All grades</option>
            {itemsList.map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </div>
        <div className="w-40">
          <label htmlFor="rd-status" className={lab}>Payment</label>
          <select id="rd-status" value={selectedStatus} onChange={(e) => setSelectedStatus(e.target.value)} className={inp}>
            <option value="all">All</option>
            <option value="pending">Pending</option>
            <option value="partial">Part paid</option>
            <option value="paid">Paid</option>
          </select>
        </div>
        <div className="w-56">
          <label htmlFor="rd-search" className={lab}>Search</label>
          <input id="rd-search" type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Supplier, grade or lorry" className={inp} />
        </div>
      </div>

      <div role="tablist" aria-label="Report view" className="no-print flex gap-1 border-b border-slate-200">
        {([
          ['party', 'By supplier'],
          ['item', 'By grade'],
          ['matrix', 'Supplier × grade'],
          ['sheet', 'All deals'],
        ] as const).map(([key, text]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeTab === key}
            onClick={() => setActiveTab(key)}
            className={cn(
              '-mb-px h-9 cursor-pointer border-b-2 px-3 text-sm',
              activeTab === key ? 'border-indigo-600 font-semibold text-slate-900' : 'border-transparent text-slate-600 hover:text-slate-900'
            )}
          >
            {text}
          </button>
        ))}
      </div>

      {/* =========================================================================
          TAB CONTENT AREA
      ========================================================================= */}
      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin text-slate-600 mb-2" aria-hidden="true" />
          <p className="text-[13px] font-semibold">Loading…</p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="py-16 text-center rounded-md bg-white border border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">No deals in this range</h3>
          <p className="text-[13px] text-slate-500 mt-1">
            Change the dates or clear the filters.
          </p>
        </div>
      ) : (
        <>
          {/* ===================================================================
              TAB 1: PARTY-WISE DRILL-DOWN (Default)
          =================================================================== */}
          {activeTab === 'party' && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px] border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold">
                      <th className="py-3 px-3 w-10 text-center">#</th>
                      <th className="py-3 px-4">Party Name</th>
                      <th className="py-3 px-3 text-right">Deals</th>
                      <th className="py-3 px-3 text-right">Total Qty (MT)</th>
                      <th className="py-3 px-4 text-right">Total Payable (₹)</th>
                      <th className="py-3 px-4 text-right">Paid (₹)</th>
                      <th className="py-3 px-4 text-right">Net Balance (₹)</th>
                      <th className="py-3 px-4 text-center no-print">Actions</th>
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
                            <td className="py-3.5 px-3 text-center">
                              <button
                                type="button"
                                className="p-1 rounded text-slate-400 hover:text-slate-700"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="h-4 w-4 text-slate-600" />
                                ) : (
                                  <ChevronRight className="h-4 w-4" />
                                )}
                              </button>
                            </td>
                            <td className="py-3.5 px-4 font-semibold text-slate-900">
                              <div className="flex items-center gap-2">
                                <span>{group.partyName}</span>
                                {group.partyCode && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                                    {group.partyCode}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono text-slate-600">
                              {group.totalDeals}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono font-semibold text-slate-900">
                              {group.totalQty.toFixed(3)}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900">
                              {rupees(group.unratedCount === group.totalDeals ? null : group.totalPayable)}
                              {group.unratedCount > 0 && group.unratedCount < group.totalDeals && (
                                <div className="font-sans text-[11px] font-normal text-slate-500">{excludedNote(group.unratedCount)}</div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono text-slate-900 font-semibold">
                              {rupees(group.unratedCount === group.totalDeals ? null : group.totalPaid)}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-semibold">
                              <span
                                className={cn(
                                  group.netBalance > 0
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-zinc-600 dark:text-zinc-400'
                                )}
                              >
                                {rupees(group.unratedCount === group.totalDeals ? null : group.netBalance)}
                              </span>
                            </td>
                            <td
                              className="py-3.5 px-4 text-center no-print"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => copyWhatsAppStatement(group)}
                                  className="h-7 cursor-pointer rounded-md border border-slate-300 bg-white px-2.5 text-[13px] font-medium text-slate-800 hover:bg-slate-50"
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
                              <td colSpan={8} className="p-3 pl-12 pr-4">
                                <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                                  <table className="w-full text-left text-[11px]">
                                    <thead>
                                      <tr className="bg-slate-100/70 text-slate-500 font-semibold border-b border-slate-200">
                                        <th className="py-2 px-3">Date</th>
                                        <th className="py-2 px-3">Item / Scrap Grade</th>
                                        <th className="py-2 px-3">Lorry no.</th>
                                        <th className="py-2 px-3 text-right">Qty (MT)</th>
                                        <th className="py-2 px-3 text-right">Invoice rate</th>
                                        <th className="py-2 px-3 text-right">Agreed rate</th>
                                        <th className="py-2 px-3 text-right">Diff (₹)</th>
                                        <th className="py-2 px-3 text-right">Total Amount (₹)</th>
                                        <th className="py-2 px-3 text-center">Status</th>
                                        <th className="py-2 px-3 text-center no-print">Action</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {group.rows.map((row) => (
                                        <tr
                                          key={row.bill_id}
                                          className="hover:bg-slate-50/50 transition-colors"
                                        >
                                          <td className="py-2 px-3 font-mono text-slate-600">
                                            {row.bill_date}
                                          </td>
                                          <td className="py-2 px-3 font-semibold text-slate-900">
                                            {row.item_name}
                                          </td>
                                          <td className="py-2 px-3 font-mono text-slate-500">
                                            {row.lorry_no || '-'}
                                          </td>
                                          <td className="py-2 px-3 text-right font-mono font-semibold">
                                            {row.qty.toFixed(3)}
                                          </td>
                                          <td className="py-2 px-3 text-right font-mono text-slate-600">
                                            {invoiceRate(row.bill_rate)}
                                          </td>
                                          <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900">
                                            {rate(row.sauda_rate)}
                                          </td>
                                          <td className="py-2 px-3 text-right font-mono font-semibold">
                                            {row.difference === null ? NOT_RATED : <span
                                              className={cn(
                                                'px-1.5 py-0.5 rounded text-[10px]',
                                                isHighDiff(row)
                                                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 border border-rose-200'
                                                  : row.difference < 0
                                                    ? 'bg-blue-50 text-blue-700'
                                                    : 'text-zinc-900 dark:text-zinc-100'
                                              )}
                                            >
                                              {row.difference >= 0 ? '+' : ''}₹{row.difference.toFixed(2)}
                                              {isHighDiff(row) && ' (high)'}
                                            </span>}
                                          </td>
                                          <td className="py-2 px-3 text-right font-mono font-semibold text-slate-900">
                                            {rupees(row.total_amount)}
                                          </td>
                                          <td className="py-2 px-3 text-center">
                                            <StatusText label={row.payment_status === 'paid' ? 'Paid' : row.payment_status === 'partial' ? 'Part paid' : 'Pending'} tone={row.payment_status === 'paid' ? 'success' : row.payment_status === 'partial' ? 'warning' : 'neutral'} />
                                          </td>
                                          <td className="py-2 px-3 text-center no-print">
                                            {row.payment_status !== 'paid' ? (
                                              <button
                                                type="button"
                                                onClick={() => openPayModal(row)}
                                                disabled={row.total_amount === null}
                                                title={row.total_amount === null ? whyNot(row) : undefined}
                                                className="h-7 cursor-pointer rounded-md border border-slate-300 bg-white px-2.5 text-[13px] font-medium text-slate-800 hover:bg-slate-50"
                                              >
                                                Record payment
                                              </button>
                                            ) : (
                                              <span className="text-[13px] text-slate-600">Paid</span>
                                            )}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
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
                      <td colSpan={2} className="py-3 px-4 text-slate-900">
                        Grand Totals ({partyGroups.length} Parties)
                      </td>
                      <td className="py-3 px-3 text-right font-mono">{filteredItems.length}</td>
                      <td className="py-3 px-3 text-right font-mono">{kpis.totalQty.toFixed(3)}</td>
                      <td className="py-3 px-4 text-right font-mono text-slate-900">
                        ₹{kpis.totalPayable.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-900">
                        ₹{kpis.totalPaid.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                      <td className={cn('py-3 px-4 text-right font-mono', kpis.netBalance > 0 ? 'text-red-700' : 'text-slate-900')}>
                        ₹{kpis.netBalance.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                      <td className="no-print"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* ===================================================================
              TAB 2: ITEM-WISE SUMMARY
          =================================================================== */}
          {activeTab === 'item' && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px] border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold">
                      <th className="py-3 px-4">Item Name / Scrap Grade</th>
                      <th className="py-3 px-3 text-center">HSN Code</th>
                      <th className="py-3 px-3 text-right">Deals</th>
                      <th className="py-3 px-4 text-right">Total Qty (MT)</th>
                      <th className="py-3 px-4 text-right">Avg Invoice rate (₹)</th>
                      <th className="py-3 px-4 text-right">Wtd Avg Agreed rate (₹)</th>
                      <th className="py-3 px-4 text-right">Wtd Avg Diff (₹/kg)</th>
                      <th className="py-3 px-4 text-right">Total Diff Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {itemSummaries.map((item) => (
                      <tr
                        key={item.itemName}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {item.itemName}
                        </td>
                        <td className="py-3 px-3 text-center font-mono text-slate-500">
                          {item.hsnCode}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-slate-600">
                          {item.totalDeals}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900">
                          {item.totalQty.toFixed(3)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-600">
                          {invoiceRate(item.avgBillRate)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900">
                          {rate(item.weightedAvgSaudaRate)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold">
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded text-[11px]',
                              Math.abs(item.weightedAvgDiff ?? 0) >= 1000
                                ? 'bg-rose-50 text-rose-700 font-bold border border-rose-200'
                                : 'text-zinc-900 dark:text-zinc-100'
                            )}
                          >
                            {rate(item.weightedAvgDiff)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900">
                          {rupees(item.unratedCount === item.totalDeals ? null : item.totalDiffAmount)}
                          {item.unratedCount > 0 && item.unratedCount < item.totalDeals && (
                            <div className="font-sans text-[11px] font-normal text-slate-500">{excludedNote(item.unratedCount)}</div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-100 font-semibold border-t-2 border-slate-300">
                      <td colSpan={2} className="py-3 px-4 text-slate-900">
                        Total Across All Items
                      </td>
                      <td className="py-3 px-3 text-right font-mono">{filteredItems.length}</td>
                      <td className="py-3 px-4 text-right font-mono">{kpis.totalQty.toFixed(3)}</td>
                      <td colSpan={2}></td>
                      <td className="py-3 px-4 text-right font-mono">
                        {rate(kpis.weightedAvgDiff)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-900">
                        ₹{kpis.totalPayable.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* ===================================================================
              TAB 3: PARTY × ITEM MATRIX (Pivot View)
          =================================================================== */}
          {activeTab === 'matrix' && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px] border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold">
                      <th className="py-3 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                        Party Name
                      </th>
                      {matrixData.distinctItems.map((item) => (
                        <th key={item} className="py-3 px-4 text-right min-w-[130px]">
                          {item}
                        </th>
                      ))}
                      <th className="py-3 px-4 text-right font-semibold bg-slate-50 text-slate-900 border-l border-slate-200 min-w-[140px]">
                        Row Total Payable (₹)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {matrixData.rows.map((pRow) => (
                      <tr
                        key={pRow.partyName}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-3 px-4 font-semibold text-slate-900 sticky left-0 bg-white z-10 border-r border-slate-200">
                          {pRow.partyName}
                        </td>
                        {matrixData.distinctItems.map((item) => {
                          const cell = pRow.items[item]
                          return (
                            <td key={item} className="py-3 px-4 text-right font-mono">
                              {cell ? (
                                <div>
                                  <span className="font-semibold text-slate-900">
                                    {rupees(cell.rated === 0 ? null : cell.payable, 0)}
                                  </span>
                                  <div className="text-[10px] text-slate-400 font-medium">
                                    {cell.qty.toFixed(3)} MT
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-300">-</span>
                              )}
                            </td>
                          )
                        })}
                        <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 bg-slate-50 border-l border-slate-200">
                          <div>
                            <span>{rupees(pRow.rowRated === 0 ? null : pRow.rowTotalPayable)}</span>
                            <div className="text-xs text-slate-600">
                              {pRow.rowTotalQty.toFixed(3)} MT
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {/* Matrix Grand Column Totals Footer */}
                  <tfoot>
                    <tr className="bg-slate-100 font-semibold border-t-2 border-slate-300">
                      <td className="py-3 px-4 text-slate-900 sticky left-0 bg-slate-100 z-10 border-r border-slate-200">
                        Column Totals
                      </td>
                      {matrixData.distinctItems.map((item) => {
                        const col = matrixData.columnTotals[item]
                        return (
                          <td key={item} className="py-3 px-4 text-right font-mono">
                            <div>
                              <span>{rupees(col.rated === 0 ? null : col.payable, 0)}</span>
                              <div className="text-[10px] text-slate-500">{col.qty.toFixed(3)} MT</div>
                            </div>
                          </td>
                        )
                      })}
                      <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 bg-slate-50 border-l border-slate-200">
                        <div>
                          <span>{rupees(matrixData.grandRated === 0 ? null : matrixData.grandPayable)}</span>
                          <div className="text-xs text-slate-600">
                            {matrixData.grandQty.toFixed(3)} MT
                          </div>
                        </div>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* ===================================================================
              TAB 4: DETAILED SHEET VIEW (Excel Table)
          =================================================================== */}
          {activeTab === 'sheet' && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px] border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold">
                      <th
                        onClick={() => handleSort('bill_date')}
                        className="py-3 px-3 cursor-pointer select-none hover:text-slate-900"
                      >
                        <div className="flex items-center gap-1">
                          <span>Date</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('party_name')}
                        className="py-3 px-3 cursor-pointer select-none hover:text-slate-900"
                      >
                        <div className="flex items-center gap-1">
                          <span>Party Name</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('item_name')}
                        className="py-3 px-3 cursor-pointer select-none hover:text-slate-900"
                      >
                        <div className="flex items-center gap-1">
                          <span>Item</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('qty')}
                        className="py-3 px-3 text-right cursor-pointer select-none hover:text-slate-900"
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span>Qty</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('bill_rate')}
                        className="py-3 px-2 text-right cursor-pointer select-none hover:text-slate-900"
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span>Invoice rate</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('sauda_rate')}
                        className="py-3 px-2 text-right cursor-pointer select-none hover:text-slate-900"
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span>Agreed rate</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('difference')}
                        className="py-3 px-2 text-right cursor-pointer select-none hover:text-slate-900"
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span>Difference</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('total_amount')}
                        className="py-3 px-2 text-right cursor-pointer select-none hover:text-slate-900"
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span>Total Amount</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('paid_amount')}
                        className="py-3 px-2 text-right cursor-pointer select-none hover:text-slate-900"
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span>Paid</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </div>
                      </th>
                      <th
                        onClick={() => handleSort('balance_amount')}
                        className="py-3 px-2 text-right cursor-pointer select-none hover:text-slate-900"
                      >
                        <div className="flex items-center justify-end gap-1">
                          <span>Balance</span>
                          <ArrowUpDown className="h-3 w-3" />
                        </div>
                      </th>
                      <th className="py-3 px-2 text-center">Status</th>
                      <th className="py-3 px-2 text-center no-print">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {sortedSheetRows.map((row) => (
                      <tr
                        key={row.bill_id}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-2.5 px-2 font-mono text-slate-500 whitespace-nowrap">
                          {row.bill_date}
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
                          ₹{row.paid_amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </td>
                        <td className={cn('py-2.5 px-2 text-right font-mono font-semibold', row.balance_amount !== null && row.balance_amount > 0 ? 'text-red-700' : 'text-slate-900')}>
                          {rupees(row.balance_amount)}
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <StatusText label={row.payment_status === 'paid' ? 'Paid' : row.payment_status === 'partial' ? 'Part paid' : 'Pending'} tone={row.payment_status === 'paid' ? 'success' : row.payment_status === 'partial' ? 'warning' : 'neutral'} />
                        </td>
                        <td className="py-2.5 px-2 text-center no-print">
                          {row.payment_status !== 'paid' ? (
                            <button
                              type="button"
                              onClick={() => openPayModal(row)}
                              disabled={row.total_amount === null}
                              title={row.total_amount === null ? whyNot(row) : undefined}
                              className="h-7 cursor-pointer rounded-md border border-slate-300 bg-white px-2.5 text-[13px] font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              Record payment
                            </button>
                          ) : (
                            <span className="text-[13px] text-slate-600">Paid</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {/* Sticky Footer Totals */}
                  <tfoot>
                    <tr className="bg-slate-100 font-semibold border-t-2 border-slate-300">
                      <td colSpan={3} className="py-3 px-2 text-slate-900">
                        Total ({sortedSheetRows.length} Deals)
                      </td>
                      <td className="py-3 px-2 text-right font-mono">{kpis.totalQty.toFixed(3)}</td>
                      <td colSpan={3}></td>
                      <td className="py-3 px-2 text-right font-mono text-slate-900">
                        ₹{kpis.totalPayable.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-2 text-right font-mono text-slate-900">
                        ₹{kpis.totalPaid.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                      <td className={cn('py-3 px-2 text-right font-mono', kpis.netBalance > 0 ? 'text-red-700' : 'text-slate-900')}>
                        ₹{kpis.netBalance.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </td>
                      <td colSpan={2} className="no-print"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* =========================================================================
          INLINE "RECORD PAYMENT / SETTLE" MODAL
      ========================================================================= */}
      {paymentModalRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs max-w-md w-full overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <h3 className="text-lg font-semibold text-slate-900">Record payment</h3>
              <button type="button" onClick={() => setPaymentModalRow(null)} aria-label="Close" className="rounded-md p-1 text-slate-600 hover:bg-slate-100 cursor-pointer">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleConfirmPayment} className="space-y-4 p-5">
              {/* Summary Banner */}
              <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200/80 space-y-2 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Supplier</span>
                  <span className="font-semibold text-slate-900">
                    {paymentModalRow.party_name}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">Grade</span>
                  <span className="font-semibold text-slate-700">
                    {paymentModalRow.item_name} ({paymentModalRow.qty.toFixed(3)} MT)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 font-medium">To pay</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {rupees(paymentModalRow.total_amount)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-200">
                  <span className="text-slate-500 font-semibold">Balance</span>
                  <span className="font-mono font-semibold text-red-600">
                    {rupees(paymentModalRow.balance_amount)}
                  </span>
                </div>
              </div>

              {/* Amount Paying Now */}
              <div>
                <label className="block text-[13px] font-semibold text-slate-700 mb-1.5">
                  Amount paying now (₹)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[13px] font-semibold text-slate-400">
                    ₹
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full pl-8 pr-3.5 py-2.5 text-sm rounded-md border border-slate-200 bg-white text-slate-900 font-semibold focus:outline-none focus:border-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-600/30"
                  />
                </div>
              </div>

              {/* Payment Mode */}
              <div>
                <label className="block text-[13px] font-semibold text-slate-700 mb-1.5">
                  Payment mode
                </label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-[13px] font-semibold rounded-md border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-600/30"
                >
                  <option value="Bank Transfer / RTGS">Bank Transfer / RTGS</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Cash">Cash</option>
                </select>
              </div>

              {/* Reference / UTR No */}
              <div>
                <label className="block text-[13px] font-semibold text-slate-700 mb-1.5">
                  UTR or cheque no.
                </label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="e.g. UTR123456789 or Cheque #004521"
                  className="w-full px-3.5 py-2 text-[13px] rounded-md border border-slate-200 bg-white text-slate-900 focus:outline-none focus:border-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-600/30"
                />
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPaymentModalRow(null)}
                  disabled={isSubmittingPay}
                  className="px-4 py-2 text-[13px] font-semibold rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPay}
                  className="inline-flex items-center gap-2 px-5 py-2 text-[13px] font-semibold rounded-md bg-indigo-600 hover:bg-indigo-700 text-white transition cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingPay ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Record payment</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export default RateDifferenceReport
