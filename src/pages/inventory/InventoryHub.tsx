import { useState, useMemo, useEffect, useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { format } from 'date-fns'
import {
  Search,
  Eye,
  Printer,
  Edit3,
} from 'lucide-react'
import { supabase } from '@/services/supabaseClient'
import { useAuth } from '@hooks/useAuth'
import { canSeeMoney, canEnterWeights } from '@lib/permissions'
import { useInventory } from '@hooks/useInventory'
import { useDispatch } from '@hooks/useDispatch'
import { getISTTodayDateString } from '@lib/dateUtils'
import { exportToCSV } from '@lib/exportCSV'
import { cn } from '@lib/utils'
import { QuickSettleModal, type BillSettlementItem } from '@components/inventory/hub/QuickSettleModal'
import { DispatchGatePassModal, type DispatchGatePassItem } from '@components/inventory/hub/DispatchGatePassModal'
import { PrintableWeighbridgeSlip } from '@components/inventory/inward/PrintableWeighbridgeSlip'
import type { SavedWeighbridgeRecord, YardLot } from '@components/inventory/inward/types'

const PREDEFINED_BAYS: YardLot[] = ['Main Yard', 'Bay 1', 'Bay 2', 'Open Lot']

function getFirstDayOfMonthIST(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}-01`
}

function formatDDMMM(dateStr: string | null | undefined): string {
  if (!dateStr) return '—'
  try {
    const d = new Date(dateStr)
    return isNaN(d.getTime()) ? '—' : format(d, 'dd-MMM')
  } catch {
    return '—'
  }
}


/** Status as a coloured dot plus one plain word. */
function StatusDot({ tone, word }: { tone: 'green' | 'amber' | 'blue' | 'grey'; word: string }) {
  const dot = { green: 'bg-emerald-500', amber: 'bg-amber-500', blue: 'bg-sky-500', grey: 'bg-slate-400' }[tone]
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-slate-700">
      <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden="true" />
      {word}
    </span>
  )
}

export function InventoryHub() {
  const { user } = useAuth()
  const todayIST = useMemo(() => getISTTodayDateString(), [])

  // RBAC permissions check
  // Operators and viewers never see rates; only roles that enter weights get the entry buttons.
  const isOperator = !canSeeMoney(user?.role)
  const canEnter = canEnterWeights(user?.role)

  // Tab State: 1 = Inward, 2 = Dispatch, 3 = Bill & Under-Billing
  const [searchParams, setSearchParams] = useSearchParams()
  const tabFromUrl = searchParams.get('tab')
  const activeTab: 1 | 2 | 3 = tabFromUrl === 'dispatch' ? 2 : tabFromUrl === 'bills' ? 3 : 1
  const setActiveTab = (t: 1 | 2 | 3) => setSearchParams({ tab: t === 2 ? 'dispatch' : t === 3 ? 'bills' : 'inward' }, { replace: true })

  // Guard: if Operator somehow hits tab 3, reset to tab 1
  useEffect(() => {
    if (isOperator && activeTab === 3) {
      setActiveTab(1)
    }
  }, [isOperator, activeTab])

  // Filters State
  const [dateFrom, setDateFrom] = useState<string>(getFirstDayOfMonthIST())
  const [dateTo, setDateTo] = useState<string>(todayIST)
  const [searchQuery, setSearchQuery] = useState<string>('')

  // Modals state
  const [slipModalOpen, setSlipModalOpen] = useState(false)
  const [selectedSlipRecord, setSelectedSlipRecord] = useState<SavedWeighbridgeRecord | null>(null)

  const [gatePassModalOpen, setGatePassModalOpen] = useState(false)
  const [selectedGatePass, setSelectedGatePass] = useState<DispatchGatePassItem | null>(null)

  const [settleModalOpen, setSettleModalOpen] = useState(false)
  const [selectedSettlementItem, setSelectedSettlementItem] = useState<BillSettlementItem | null>(null)

  // Data Hooks
  const { transactions: inwardTransactions, isLoading: isInwardLoading } = useInventory()
  const { dispatches, isLoading: isDispatchLoading } = useDispatch()

  // Bill Settlements Data
  const [billSettlements, setBillSettlements] = useState<BillSettlementItem[]>([])
  const [isSettlementsLoading, setIsSettlementsLoading] = useState(true)

  const loadSettlements = useCallback(async () => {
    setIsSettlementsLoading(true)
    try {
      const { data, error } = await supabase
        .from('bill_settlements')
        .select('*, parties(name, code, gstin, city), quality_grades(name, hsn_code)')
        .order('bill_date', { ascending: false })

      if (error) {
        console.error('Error fetching settlements:', error)
      } else {
        setBillSettlements(data as unknown as BillSettlementItem[] || [])
      }
    } catch (err) {
      console.error('Error loading settlements:', err)
    } finally {
      setIsSettlementsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isOperator) {
      loadSettlements()
    }
  }, [isOperator, loadSettlements])

  // Reset Filters
  // =========================================================================
  // 1. FILTERED INWARDS DATA & RUNNING STOCK
  // =========================================================================
  const filteredInwards = useMemo(() => {
    let rows = [...inwardTransactions]

    // Date range filter
    if (dateFrom) {
      rows = rows.filter((r) => r.transaction_date >= dateFrom)
    }
    if (dateTo) {
      rows = rows.filter((r) => r.transaction_date <= dateTo)
    }

    // Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim()
      rows = rows.filter((r) => {
        const lorry = (r.lorry_number || r.vehicle_in_id || '').toLowerCase()
        const partyName = (r.parties?.party_name || '').toLowerCase()
        const partyCode = (r.parties?.party_code || '').toLowerCase()
        const quality = (r.qualities?.quality_name || '').toLowerCase()
        const bill = (r.bill_number || '').toLowerCase()
        return (
          lorry.includes(q) ||
          partyName.includes(q) ||
          partyCode.includes(q) ||
          quality.includes(q) ||
          bill.includes(q)
        )
      })
    }

    // Status filter

    // Sort chronologically ascending to calculate true running yard balance, then reverse for display
    const sortedAsc = [...rows].sort((a, b) =>
      new Date(a.transaction_date).getTime() - new Date(b.transaction_date).getTime()
    )

    const withRunningStock = sortedAsc.reduce<
      Array<(typeof sortedAsc)[number] & { runningStock: number; assignedBay: YardLot }>
    >((acc, r, idx) => {
      const prevTotal = acc.length > 0 ? acc[acc.length - 1].runningStock : 0
      const inWt = Number(r.inward_weight || 0)
      const outWt = Number(r.outward_weight || 0)
      const currentTotal = Math.round((prevTotal + inWt - outWt) * 1000) / 1000
      const bay = PREDEFINED_BAYS[idx % PREDEFINED_BAYS.length]
      acc.push({
        ...r,
        runningStock: currentTotal,
        assignedBay: bay,
      })
      return acc
    }, [])

    return withRunningStock.reverse()
  }, [inwardTransactions, dateFrom, dateTo, searchQuery])

  // =========================================================================
  // 2. FILTERED DISPATCHES DATA
  // =========================================================================
  const filteredDispatches = useMemo(() => {
    let rows = [...dispatches]

    if (dateFrom) {
      rows = rows.filter((d) => d.dispatch_date >= dateFrom)
    }
    if (dateTo) {
      rows = rows.filter((d) => d.dispatch_date <= dateTo)
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim()
      rows = rows.filter((d) => {
        const lorry = (d.lorry_number || '').toLowerCase()
        const party = (d.parties?.party_name || '').toLowerCase()
        const quality = (d.qualities?.quality_name || '').toLowerCase()
        const bill = (d.dispatch_bill_number || d.bill_number || '').toLowerCase()
        const trans = (d.transporter || '').toLowerCase()
        return (
          lorry.includes(q) ||
          party.includes(q) ||
          quality.includes(q) ||
          bill.includes(q) ||
          trans.includes(q)
        )
      })
    }


    return rows
  }, [dispatches, dateFrom, dateTo, searchQuery])

  // =========================================================================
  // 3. FILTERED BILL & UNDER-BILLING DATA
  // =========================================================================
  const filteredSettlements = useMemo(() => {
    let rows = [...billSettlements]

    if (dateFrom) {
      rows = rows.filter((s) => s.bill_date >= dateFrom)
    }
    if (dateTo) {
      rows = rows.filter((s) => s.bill_date <= dateTo)
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim()
      rows = rows.filter((s) => {
        const lorry = (s.lorry_no || '').toLowerCase()
        const party = (s.parties?.name || '').toLowerCase()
        const code = (s.parties?.code || '').toLowerCase()
        const quality = (s.quality_grades?.name || '').toLowerCase()
        const utr = (s.bank_utr || '').toLowerCase()
        return (
          lorry.includes(q) ||
          party.includes(q) ||
          code.includes(q) ||
          quality.includes(q) ||
          utr.includes(q)
        )
      })
    }


    return rows
  }, [billSettlements, dateFrom, dateTo, searchQuery])

  // Live Count Badges
  const inwardCount = filteredInwards.length
  const dispatchCount = filteredDispatches.length
  const pendingBillCount = useMemo(() => {
    return billSettlements.filter(
      (s) => !s.bill_rate || s.bill_rate <= 0 || s.payment_status === 'pending'
    ).length
  }, [billSettlements])

  // Export CSV Handler
  const handleExportActiveTab = () => {
    if (activeTab === 1) {
      const rows = filteredInwards.map((r) => ({
        date: formatDDMMM(r.transaction_date),
        from: r.parties?.party_code || '—',
        quality: r.qualities?.quality_name || 'Scrap',
        inward_lorry: r.lorry_number || r.vehicle_in_id || '—',
        inward_weight: Number(r.inward_weight || 0).toFixed(3),
        outward_lorry: r.vehicle_out_id || '—',
        outward_weight: Number(r.outward_weight || 0).toFixed(3),
        party_name: r.parties?.party_name || '—',
        bill_no: r.bill_number || '—',
        godown_stock: `${r.assignedBay} (${r.runningStock.toFixed(3)} MT)`,
        status: r.status === 'completed' ? 'Received' : r.status,
      }))
      exportToCSV(rows, `Inward_Sheet_${todayIST}.csv`, [
        { key: 'date', label: 'Date' },
        { key: 'from', label: 'From' },
        { key: 'quality', label: 'Quality' },
        { key: 'inward_lorry', label: 'Lorry no.' },
        { key: 'inward_weight', label: 'Inward Weight' },
        { key: 'outward_lorry', label: 'Outward lorry no.' },
        { key: 'outward_weight', label: 'Outward Weight' },
        { key: 'party_name', label: 'Party Name' },
        { key: 'bill_no', label: 'Bill No' },
        { key: 'godown_stock', label: 'Godown Stock' },
        { key: 'status', label: 'Status' },
      ])
    } else if (activeTab === 2) {
      const rows = filteredDispatches.map((d) => ({
        date: formatDDMMM(d.dispatch_date),
        quality: d.qualities?.quality_name || 'Scrap',
        outward_lorry: d.lorry_number,
        bill_weight: Number(d.bill_weight || 0).toFixed(3),
        party_name: d.parties?.party_name || '—',
        bill_no: d.dispatch_bill_number || d.bill_number || '—',
        transporter_name: d.transporter || '—',
      }))
      exportToCSV(rows, `Dispatch_Sheet_${todayIST}.csv`, [
        { key: 'date', label: 'DATE' },
        { key: 'quality', label: 'Quality' },
        { key: 'outward_lorry', label: 'Outward lorry no.' },
        { key: 'bill_weight', label: 'Bill Weight' },
        { key: 'party_name', label: 'Party Name' },
        { key: 'bill_no', label: 'Bill No' },
        { key: 'transporter_name', label: 'Transporter name' },
      ])
    } else {
      const rows = filteredSettlements.map((s) => {
        const qty = Number(s.quantity_mt || 0)
        const qtyKg = Number(s.quantity_kg || qty * 1000)
        const diff = s.bill_rate > 0 ? s.actual_rate - s.bill_rate : 0
        const amt = s.bill_rate > 0 ? Math.round(diff * qtyKg) : 0
        return {
          date: formatDDMMM(s.bill_date),
          from: s.parties?.code || '—',
          quality: s.quality_grades?.name || 'Melting',
          lorry_no: s.lorry_no || '—',
          quantity: qty.toFixed(3),
          bill_rate: s.bill_rate > 0 ? s.bill_rate.toFixed(2) : '—',
          rate_per_kg: s.actual_rate > 0 ? s.actual_rate.toFixed(2) : '—',
          difference: s.bill_rate > 0 ? diff.toFixed(2) : '—',
          amount: s.bill_rate > 0 ? amt : '—',
          payment_status: s.bill_rate <= 0 ? 'Pending Bill' : s.payment_status || 'Pending',
        }
      })
      exportToCSV(rows, `Bill_UnderBilling_Register_${todayIST}.csv`, [
        { key: 'date', label: 'DATE' },
        { key: 'from', label: 'From' },
        { key: 'quality', label: 'Quality' },
        { key: 'lorry_no', label: 'Lorry no.' },
        { key: 'quantity', label: 'Quantity' },
        { key: 'bill_rate', label: 'Invoice rate' },
        { key: 'rate_per_kg', label: 'Agreed rate' },
        { key: 'difference', label: 'Difference' },
        { key: 'amount', label: 'Amount' },
        { key: 'payment_status', label: 'Payment Status' },
      ])
    }
  }

  // Open Inward Slip Modal
  const handleOpenSlip = (txn: any) => {
    const wt = Number(txn.inward_weight || txn.weight_mt || 0)
    const rec: SavedWeighbridgeRecord = {
      transactionId: txn.id,
      slipNumber: txn.bill_number || `WB-${txn.id.substring(0, 8)}`,
      transactionDate: txn.transaction_date,
      inwardTime: '12:00 PM',
      partyName: txn.parties?.party_name || txn.parties?.name || 'Vendor',
      partyCode: txn.parties?.party_code || txn.parties?.code,
      partyCity: txn.parties?.city,
      qualityName: txn.qualities?.quality_name || txn.qualities?.name || 'Scrap',
      qualityCode: txn.qualities?.quality_code || txn.qualities?.hsn_code,
      targetYardLot: txn.assignedBay || 'Main Yard',
      lorryNumber: txn.lorry_number || txn.vehicle_in_id || '—',
      grossWeightMt: wt + 10.5,
      tareWeightMt: 10.5,
      deductionMt: 0,
      netWeightMt: wt,
      netWeightKg: Math.round(wt * 1000),
    }
    setSelectedSlipRecord(rec)
    setSlipModalOpen(true)
  }

  // Open Gate Pass Modal
  const handleOpenGatePass = (disp: any) => {
    setSelectedGatePass({
      id: disp.id,
      dispatch_date: disp.dispatch_date,
      quality_name: disp.qualities?.quality_name || 'Melting Scrap',
      lorry_no: disp.lorry_number,
      bill_wt_mt: Number(disp.bill_weight || 0),
      party_name: disp.parties?.party_name || 'Customer',
      bill_no: disp.dispatch_bill_number || disp.bill_number || 'DB-2026',
      transporter_name: disp.transporter,
    })
    setGatePassModalOpen(true)
  }

  // Open Settle Modal
  const handleOpenSettle = (item: BillSettlementItem) => {
    setSelectedSettlementItem(item)
    setSettleModalOpen(true)
  }

  return (
    <div className="space-y-6 select-none max-w-7xl mx-auto px-1 sm:px-0 pb-16">
      {/* 1. ACTIONS: the page title is in the top bar */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {canEnter && (
          <Link
            to="/inventory/add"
            className="inline-flex h-10 items-center rounded-md bg-indigo-600 px-4 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Add inward
          </Link>
        )}
        {canEnter && (
          <Link
            to="/dispatch/add"
            className="inline-flex h-10 items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            Add dispatch
          </Link>
        )}
        <button
          type="button"
          onClick={handleExportActiveTab}
          className="inline-flex h-10 items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Export CSV
        </button>
      </div>

      {/* 2. TOP FILTER BAR (Shared Across Active Tab) */}
      <div className="bg-white rounded-2xl border border-zinc-200/90 p-3.5 sm:p-4 shadow-2xs flex flex-col md:flex-row items-stretch md:items-center gap-3">
        {/* Date Range Inputs */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <input
              type="date"
              max={todayIST}
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-800 bg-zinc-50 shadow-2xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <span className="text-zinc-400 text-xs font-semibold">to</span>
          <div className="relative">
            <input
              type="date"
              max={todayIST}
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-800 bg-zinc-50 shadow-2xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>

        {/* Search Bar */}
        <div className="flex-1 relative">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search lorry no., supplier, grade or bill no."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-zinc-200 text-xs bg-zinc-50 text-zinc-900 shadow-2xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
      </div>

      {/* 3. 3-TAB SWITCHER WITH LIVE COUNT BADGES */}
      <div className="border-b border-zinc-200">
        <div className="flex items-center gap-2 sm:gap-4 overflow-x-auto">
          {/* TAB 1: Inward Sheet */}
          <button
            type="button"
            onClick={() => setActiveTab(1)}
            className={cn(
              'flex items-center gap-2 pb-3 pt-1 border-b-2 font-bold text-xs sm:text-sm transition cursor-pointer whitespace-nowrap',
              activeTab === 1
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-zinc-500 hover:text-zinc-800'
            )}
          >
            <span>Inward</span>
            <span
              className={cn(
                'px-2 py-0.5 rounded-full text-[11px] font-mono font-bold',
                activeTab === 1
                  ? 'bg-blue-100 text-blue-800'
                  : 'bg-zinc-100 text-zinc-600'
              )}
            >
              {inwardCount}
            </span>
          </button>

          {/* TAB 2: Dispatch Sheet */}
          <button
            type="button"
            onClick={() => setActiveTab(2)}
            className={cn(
              'flex items-center gap-2 pb-3 pt-1 border-b-2 font-bold text-xs sm:text-sm transition cursor-pointer whitespace-nowrap',
              activeTab === 2
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-zinc-500 hover:text-zinc-800'
            )}
          >
            <span>Dispatch</span>
            <span
              className={cn(
                'px-2 py-0.5 rounded-full text-[11px] font-mono font-bold',
                activeTab === 2
                  ? 'bg-blue-100 text-blue-800'
                  : 'bg-zinc-100 text-zinc-600'
              )}
            >
              {dispatchCount}
            </span>
          </button>

          {/* TAB 3: Bill & Under-Billing (Subject to RBAC: Hidden for Operator) */}
          {!isOperator && (
            <button
              type="button"
              onClick={() => setActiveTab(3)}
              className={cn(
                'flex items-center gap-2 pb-3 pt-1 border-b-2 font-bold text-xs sm:text-sm transition cursor-pointer whitespace-nowrap',
                activeTab === 3
                  ? 'border-blue-600 text-blue-700'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800'
              )}
            >
              <span>Bills</span>
              {pendingBillCount > 0 ? (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-amber-100 text-amber-800 border border-amber-200 animate-pulse">
                  {pendingBillCount} Pending
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-zinc-100 text-zinc-600">
                  {filteredSettlements.length}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* 4. TAB CONTENTS */}

      {/* =========================================================================
          TAB 1: INWARD SHEET (Exact Excel Columns)
          Date | From | Quality | Lorry no. | Inward Weight | Outward lorry no. | Outward Weight | Party Name | Bill No | Godown Stock | Status | Actions
      ========================================================================= */}
      {activeTab === 1 && (
        <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-zinc-50/90 border-b border-zinc-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-3 px-3.5">Date</th>
                  <th className="py-3 px-3.5">From</th>
                  <th className="py-3 px-3.5">Grade</th>
                  <th className="py-3 px-3.5">Lorry no.</th>
                  <th className="py-3 px-3.5 text-right">Weight in (MT)</th>
                  <th className="py-3 px-3.5">Outward lorry no.</th>
                  <th className="py-3 px-3.5 text-right">Weight out (MT)</th>
                  <th className="py-3 px-3.5">Supplier</th>
                  <th className="py-3 px-3.5">Bill no.</th>
                  <th className="py-3 px-3.5">Godown bay (stock MT)</th>
                  <th className="py-3 px-3.5 text-center">Status</th>
                  <th className="py-3 px-3.5 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {isInwardLoading ? (
                  <tr>
                    <td colSpan={12} className="py-8 text-center text-zinc-400">
                      Loading
                    </td>
                  </tr>
                ) : filteredInwards.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-8 text-center text-slate-500">
                      <span className="mr-3">No inward entries.</span>
                      {canEnter && (
                        <Link to="/inventory/add" className="font-medium text-indigo-700 hover:underline">
                          Add inward
                        </Link>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredInwards.map((row) => (
                    <tr key={row.id} className="h-12 hover:bg-slate-50 transition-colors">
                      {/* Date */}
                      <td className="py-3 px-3.5 font-mono font-semibold text-zinc-700">
                        {formatDDMMM(row.transaction_date)}
                      </td>

                      {/* From (Vendor Code or Ref) */}
                      <td className="py-3 px-3.5 font-mono text-zinc-600">
                        {row.parties?.party_code || '—'}
                      </td>

                      {/* Quality */}
                      <td className="py-3 px-3.5 font-bold text-blue-700">
                        {row.qualities?.quality_name || 'Scrap'}
                      </td>

                      {/* Lorry no. */}
                      <td className="py-3 px-3.5 font-mono font-bold text-zinc-900 tracking-wide uppercase">
                        {row.lorry_number || row.vehicle_in_id || '—'}
                      </td>

                      {/* Inward Weight (0.000 MT) */}
                      <td className="py-3 px-3.5 text-right font-mono font-black text-emerald-600">
                        {Number(row.inward_weight || 0).toFixed(3)}
                      </td>

                      {/* Outward lorry no. */}
                      <td className="py-3 px-3.5 font-mono text-zinc-500">
                        {row.vehicle_out_id || '—'}
                      </td>

                      {/* Outward Weight (0.000 MT) */}
                      <td className="py-3 px-3.5 text-right font-mono text-zinc-600">
                        {Number(row.outward_weight || 0).toFixed(3)}
                      </td>

                      {/* Party Name */}
                      <td className="py-3 px-3.5 font-semibold text-zinc-800 max-w-[200px] truncate">
                        {row.parties?.party_name || 'Supplier'}
                      </td>

                      {/* Bill No */}
                      <td className="py-3 px-3.5 font-mono text-zinc-700">
                        {row.bill_number || '—'}
                      </td>

                      {/* Godown Stock (Bay + Running MT) */}
                      <td className="py-3 px-3.5 font-mono text-xs">
                        <span className="font-semibold text-zinc-800">{row.assignedBay}</span>{' '}
                        <span className="text-[11px] text-zinc-500">
                          ({row.runningStock.toFixed(3)})
                        </span>
                      </td>

                      {/* Status Badge */}
                      <td className="py-3 px-3.5 text-center">
                        {row.vehicle_out_id ? (
                          <StatusDot tone="blue" word="Transferred" />
                        ) : row.status === 'completed' ? (
                          <StatusDot tone="green" word="Received" />
                        ) : (
                          <StatusDot tone="grey" word="Draft" />
                        )}
                      </td>

                      {/* Actions: View Slip */}
                      <td className="py-3 px-3.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleOpenSlip(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 hover:bg-zinc-100 text-zinc-700 text-[11px] font-semibold transition cursor-pointer shadow-2xs"
                        >
                          <Eye className="w-3.5 h-3.5 text-zinc-500" />
                          <span>View slip</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 2: DISPATCH SHEET (Exact Excel Columns)
          DATE | Quality | Outward lorry no. | Bill Weight | Party Name | Bill No | Transporter name | Actions
      ========================================================================= */}
      {activeTab === 2 && (
        <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-zinc-50/90 border-b border-zinc-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-3 px-3.5">Date</th>
                  <th className="py-3 px-3.5">Grade</th>
                  <th className="py-3 px-3.5">Outward lorry no.</th>
                  <th className="py-3 px-3.5 text-right">Weight (MT)</th>
                  <th className="py-3 px-3.5">Supplier</th>
                  <th className="py-3 px-3.5">Bill no.</th>
                  <th className="py-3 px-3.5">Transporter</th>
                  <th className="py-3 px-3.5 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {isDispatchLoading ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-zinc-400">
                      Loading
                    </td>
                  </tr>
                ) : filteredDispatches.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      <span className="mr-3">No dispatches.</span>
                      {canEnter && (
                        <Link to="/dispatch/add" className="font-medium text-indigo-700 hover:underline">
                          Add dispatch
                        </Link>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredDispatches.map((disp) => (
                    <tr key={disp.id} className="h-12 hover:bg-slate-50 transition-colors">
                      {/* DATE */}
                      <td className="py-3 px-3.5 font-mono font-semibold text-zinc-700">
                        {formatDDMMM(disp.dispatch_date)}
                      </td>

                      {/* Quality */}
                      <td className="py-3 px-3.5 font-bold text-blue-700">
                        {disp.qualities?.quality_name || 'Melting Scrap'}
                      </td>

                      {/* Outward lorry no. */}
                      <td className="py-3 px-3.5 font-mono font-bold text-zinc-900 tracking-wide uppercase">
                        {disp.lorry_number}
                      </td>

                      {/* Bill Weight (0.000 MT) */}
                      <td className="py-3 px-3.5 text-right font-mono font-black text-emerald-600">
                        {Number(disp.bill_weight || 0).toFixed(3)} MT
                      </td>

                      {/* Party Name */}
                      <td className="py-3 px-3.5 font-semibold text-zinc-800 max-w-[200px] truncate">
                        {disp.parties?.party_name || 'Buying Mill'}
                      </td>

                      {/* Bill No */}
                      <td className="py-3 px-3.5 font-mono text-zinc-700">
                        {disp.dispatch_bill_number || disp.bill_number || '—'}
                      </td>

                      {/* Transporter name */}
                      <td className="py-3 px-3.5 text-zinc-600">
                        {disp.transporter || 'Self / Own Fleet'}
                      </td>

                      {/* Actions: Print Gate Pass */}
                      <td className="py-3 px-3.5 text-center">
                        <button
                          type="button"
                          onClick={() => handleOpenGatePass(disp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 hover:bg-zinc-100 text-zinc-700 text-[11px] font-semibold transition cursor-pointer shadow-2xs"
                        >
                          <Printer className="w-3.5 h-3.5 text-zinc-500" />
                          <span>Print slip</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 3: BILL & UNDER-BILLING (Exact Excel Columns - Subject to RBAC)
          DATE | From | Quality | Lorry No | Quantity | Bill Rate | Rate/kg | Difference | Amount | Payment Status | Action
      ========================================================================= */}
      {activeTab === 3 && !isOperator && (
        <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-zinc-50/90 border-b border-zinc-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-3 px-3.5">Date</th>
                  <th className="py-3 px-3.5">From</th>
                  <th className="py-3 px-3.5">Grade</th>
                  <th className="py-3 px-3.5">Lorry no.</th>
                  <th className="py-3 px-3.5 text-right">Weight (MT)</th>
                  <th className="py-3 px-3.5 text-right">Invoice rate (₹/kg)</th>
                  <th className="py-3 px-3.5 text-right">Agreed rate (₹/kg)</th>
                  <th className="py-3 px-3.5 text-right">Difference (₹/kg)</th>
                  <th className="py-3 px-3.5 text-right">Amount to pay (₹)</th>
                  <th className="py-3 px-3.5 text-center">Payment Status</th>
                  <th className="py-3 px-3.5 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {isSettlementsLoading ? (
                  <tr>
                    <td colSpan={11} className="py-8 text-center text-zinc-400">
                      Loading commercial under-billing records...
                    </td>
                  </tr>
                ) : filteredSettlements.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-8 text-center text-zinc-400">
                      No commercial settlements found.
                    </td>
                  </tr>
                ) : (
                  filteredSettlements.map((item) => {
                    const qty = Number(item.quantity_mt || 0)
                    const qtyKg = Number(item.quantity_kg || qty * 1000)
                    const isPending = !item.bill_rate || item.bill_rate <= 0
                    const rateDiff = !isPending ? Math.round((item.actual_rate - item.bill_rate) * 100) / 100 : 0
                    const amountPayable = !isPending ? Math.round(rateDiff * qtyKg) : 0

                    return (
                      <tr key={item.id} className="h-12 hover:bg-slate-50 transition-colors">
                        {/* DATE */}
                        <td className="py-3 px-3.5 font-mono font-semibold text-zinc-700">
                          {formatDDMMM(item.bill_date)}
                        </td>

                        {/* From (Party Code or Ref) */}
                        <td className="py-3 px-3.5 font-mono text-zinc-600">
                          {item.parties?.code || item.notes || '—'}
                        </td>

                        {/* Quality */}
                        <td className="py-3 px-3.5 font-bold text-blue-700">
                          {item.quality_grades?.name || 'Melting'}
                        </td>

                        {/* Lorry No */}
                        <td className="py-3 px-3.5 font-mono font-bold text-zinc-900 tracking-wide uppercase">
                          {item.lorry_no || '—'}
                        </td>

                        {/* Quantity (MT) */}
                        <td className="py-3 px-3.5 text-right font-mono font-bold text-zinc-900">
                          {qty.toFixed(3)}
                        </td>

                        {/* Bill Rate (₹/kg) */}
                        <td className="py-3 px-3.5 text-right font-mono font-semibold">
                          {!isPending ? (
                            item.bill_rate.toFixed(2)
                          ) : (
                            <span className="text-amber-600 italic text-[11px]">Awaiting invoice rate</span>
                          )}
                        </td>

                        {/* Rate/kg (Sauda Deal Rate) */}
                        <td className="py-3 px-3.5 text-right font-mono font-semibold text-zinc-800">
                          {item.actual_rate > 0 ? item.actual_rate.toFixed(2) : '—'}
                        </td>

                        {/* Difference (₹/kg) */}
                        <td className="py-3 px-3.5 text-right font-mono font-bold">
                          {!isPending ? (
                            <span className={rateDiff > 0 ? 'text-amber-700' : 'text-zinc-600'}>
                              {rateDiff > 0 ? `+${rateDiff.toFixed(2)}` : rateDiff.toFixed(2)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>

                        {/* Amount (₹) */}
                        <td className="py-3 px-3.5 text-right font-mono font-black">
                          {!isPending ? (
                            amountPayable < 0 ? (
                              <span className="text-red-700" title="Invoice rate is above the agreed rate">
                                Supplier owes you {Math.abs(amountPayable).toLocaleString('en-IN')}
                              </span>
                            ) : (
                              <span className={amountPayable > 0 ? 'text-blue-900' : 'text-zinc-700'}>
                                {amountPayable.toLocaleString('en-IN')}
                              </span>
                            )
                          ) : (
                            '—'
                          )}
                        </td>

                        {/* Payment Status Badge */}
                        <td className="py-3 px-3.5 text-center">
                          {isPending ? (
                            <StatusDot tone="amber" word="Pending" />
                          ) : item.payment_status === 'partial' ? (
                            <StatusDot tone="blue" word="Partial" />
                          ) : item.payment_status === 'paid' ? (
                            <StatusDot tone="green" word="Settled" />
                          ) : (
                            <StatusDot tone="amber" word="Pending" />
                          )}
                        </td>

                        {/* Action: Edit Rates / Settle */}
                        <td className="py-3 px-3.5 text-center">
                          <button
                            type="button"
                            onClick={() => handleOpenSettle(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-[11px] font-bold transition cursor-pointer shadow-2xs"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Mark settled</span>
                          </button>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODALS
      ========================================================================= */}

      {/* Quick Settle Modal for Tab 3 */}
      {selectedSettlementItem && (
        <QuickSettleModal
          open={settleModalOpen}
          onClose={() => setSettleModalOpen(false)}
          item={selectedSettlementItem}
          onSuccess={() => loadSettlements()}
        />
      )}

      {/* Printable Weighbridge Slip Modal for Tab 1 */}
      {selectedSlipRecord && (
        <PrintableWeighbridgeSlip
          open={slipModalOpen}
          onClose={() => setSlipModalOpen(false)}
          record={selectedSlipRecord}
        />
      )}

      {/* Outward Dispatch Gate Pass Modal for Tab 2 */}
      {selectedGatePass && (
        <DispatchGatePassModal
          open={gatePassModalOpen}
          onClose={() => setGatePassModalOpen(false)}
          item={selectedGatePass}
        />
      )}
    </div>
  )
}

export default InventoryHub

