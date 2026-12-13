import { useState, useMemo, useEffect, useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { format } from 'date-fns'
import {
  Search,
  Eye,
  Printer,
  Edit3,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/services/supabaseClient'
import { deleteBillSettlement } from '@/services/billingService'
import { ConfirmDialog } from '@components/master/partyRates/ConfirmDialog'
import { useAuth } from '@hooks/useAuth'
import { canSeeMoney, canEnterWeights, canEditBilling } from '@lib/permissions'
import { PageHeader } from '@components/ui/PageHeader'
import { StatusText } from '@components/ui/StatusDot'
import { DateRangePicker } from '@components/ui/DateRangePicker'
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
    return isNaN(d.getTime()) ? '—' : format(d, 'dd MMM yyyy')
  } catch {
    return '—'
  }
}


/** Status as a coloured dot plus one plain word. */
function StatusDot({ tone, word }: { tone: 'green' | 'amber' | 'blue' | 'grey'; word: string }) {
  const map = { green: 'success', amber: 'warning', blue: 'neutral', grey: 'neutral' } as const
  return <StatusText label={word} tone={map[tone]} />
}

export function InventoryHub() {
  const { user } = useAuth()
  const todayIST = useMemo(() => getISTTodayDateString(), [])

  // RBAC permissions check
  // Operators and viewers never see rates; only roles that enter weights get the entry buttons.
  const isOperator = !canSeeMoney(user?.role)
  const canEnter = canEnterWeights(user?.role)
  // Same rules as the database: weighments and dispatches are deleted by admin and manager; bills by admin, manager and accountant.
  const canDeleteWeights = ['admin', 'manager'].includes((user?.role || '').toLowerCase())
  const canDeleteBills = canEditBilling(user?.role)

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
  const { transactions: inwardTransactions, isLoading: isInwardLoading, deleteTransaction } = useInventory()
  const { dispatches, isLoading: isDispatchLoading, deleteDispatch } = useDispatch()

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

  // Delete (with a confirm box). Hidden unless the role may delete, as the database also enforces.
  const [pendingDelete, setPendingDelete] = useState<{ kind: 'inward' | 'dispatch' | 'bill'; id: string; label: string } | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return
    setIsDeleting(true)
    try {
      if (pendingDelete.kind === 'inward') await deleteTransaction(pendingDelete.id)
      else if (pendingDelete.kind === 'dispatch') await deleteDispatch(pendingDelete.id)
      else {
        await deleteBillSettlement(pendingDelete.id)
        toast.success('Bill deleted')
        await loadSettlements()
      }
      setPendingDelete(null)
    } catch (err) {
      // The hooks already show their own error; bills do not, so say it here.
      if (pendingDelete.kind === 'bill') toast.error(err instanceof Error ? err.message : 'Could not delete the bill')
    } finally {
      setIsDeleting(false)
    }
  }

  const deleteBtn = (onClick: () => void, what: string) => (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Delete ${what}`}
      title={`Delete ${what}`}
      className="ml-1.5 inline-flex items-center rounded-lg border border-red-200 px-2 py-1 text-red-700 transition hover:bg-red-50 cursor-pointer shadow-2xs"
    >
      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
    </button>
  )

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
        { key: 'outward_lorry', label: 'Out lorry no.' },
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
        { key: 'outward_lorry', label: 'Out lorry no.' },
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
    <div className="space-y-4 select-none pb-16">
      <PageHeader
        title="Operations"
        actions={
          activeTab === 1 && canEnter ? (
            <Link to="/inventory/add" className="inline-flex h-[38px] items-center rounded-md bg-primary px-4 text-sm font-medium text-white hover:bg-primary-700">
              Add inward
            </Link>
          ) : activeTab === 2 && canEnter ? (
            <Link to="/dispatch/add" className="inline-flex h-[38px] items-center rounded-md bg-primary px-4 text-sm font-medium text-white hover:bg-primary-700">
              Add dispatch
            </Link>
          ) : activeTab === 3 && canEditBilling(user?.role) ? (
            <Link to="/billing/add" className="inline-flex h-[38px] items-center rounded-md bg-primary px-4 text-sm font-medium text-white hover:bg-primary-700">
              Add bill entry
            </Link>
          ) : null
        }
      />

      {/* One toolbar row: date range, search, Export CSV */}
      <div className="flex flex-wrap items-center gap-2">
        <DateRangePicker
          compact
          label="Date range"
          value={dateFrom && dateTo ? { from: dateFrom, to: dateTo } : null}
          onChange={(r) => {
            setDateFrom(r.from)
            setDateTo(r.to)
          }}
          onClear={() => {
            setDateFrom('')
            setDateTo('')
          }}
        />
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search lorry no., supplier, grade or bill no."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 text-[13px] focus:border-primary focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={handleExportActiveTab}
          className="h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-800 hover:bg-slate-50"
        >
          Export CSV
        </button>
      </div>

      {/* Tabs: underline style, plain counts */}
      <div className="border-b border-slate-200">
        <div className="flex items-center gap-5" role="tablist">
          {([
            [1, 'Inward', inwardCount],
            [2, 'Dispatch', dispatchCount],
            ...(!isOperator ? [[3, 'Billing', pendingBillCount > 0 ? `${pendingBillCount} pending` : filteredSettlements.length]] : []),
          ] as Array<[1 | 2 | 3, string, number | string]>).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              onClick={() => setActiveTab(id)}
              className={cn(
                '-mb-px border-b-2 pb-2 pt-1 text-sm whitespace-nowrap',
                activeTab === id
                  ? 'border-primary font-medium text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              )}
            >
              {label} <span className="text-slate-500">({count})</span>
            </button>
          ))}
        </div>
      </div>

      {/* 4. TAB CONTENTS */}

      {/* =========================================================================
          TAB 1: INWARD SHEET (Exact Excel Columns)
          Date | From | Quality | Lorry no. | Inward Weight | Out lorry no. | Outward Weight | Party Name | Bill No | Godown Stock | Status | Actions
      ========================================================================= */}
      {activeTab === 1 && (
        <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-zinc-50/90 border-b border-zinc-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-2 px-2">Date</th>
                  <th className="py-2 px-2">Supplier</th>
                  <th className="py-2 px-2">Grade</th>
                  <th className="py-2 px-2">Lorry no.</th>
                  <th className="py-2 px-2 text-right">In (MT)</th>
                  <th className="py-2 px-2">Out lorry no.</th>
                  <th className="py-2 px-2 text-right">Out (MT)</th>
                  <th className="py-2 px-2">Bill no.</th>
                  <th className="py-2 px-2">Godown (stock MT)</th>
                  <th className="py-2 px-2 text-center">Status</th>
                  <th className="py-2 px-2 text-center"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {isInwardLoading ? (
                  <tr>
                    <td colSpan={11} className="py-8 text-center text-zinc-400">
                      Loading
                    </td>
                  </tr>
                ) : filteredInwards.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-8 text-center text-slate-500">
                      <span className="mr-3">No inward entries.</span>
                      {canEnter && (
                        <Link to="/inventory/add" className="font-medium text-primary hover:underline">
                          Add inward
                        </Link>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredInwards.map((row) => (
                    <tr key={row.id} className="h-12 hover:bg-slate-50 transition-colors">
                      {/* Date */}
                      <td className="py-2 px-2 text-slate-700">
                        {formatDDMMM(row.transaction_date)}
                      </td>

                      {/* Party Name */}
                      <td className="py-2 px-2 text-slate-800 max-w-[200px] truncate">
                        {row.parties?.party_name || 'Supplier'}
                      </td>

                      {/* Quality */}
                      <td className="py-2 px-2 text-slate-800">
                        {row.qualities?.quality_name || 'Scrap'}
                      </td>

                      {/* Lorry no. */}
                      <td className="py-2 px-2 font-id text-slate-900">
                        {row.lorry_number || row.vehicle_in_id || '—'}
                      </td>

                      {/* Inward Weight (0.000 MT) */}
                      <td className="py-2 px-2 text-right font-mono text-slate-900">
                        {Number(row.inward_weight || 0).toFixed(3)}
                      </td>

                      {/* Out lorry no. */}
                      <td className="py-2 px-2 font-mono text-zinc-500">
                        {row.vehicle_out_id || '—'}
                      </td>

                      {/* Outward Weight (0.000 MT) */}
                      <td className="py-2 px-2 text-right font-mono text-zinc-600">
                        {Number(row.outward_weight || 0).toFixed(3)}
                      </td>

                      {/* Bill No */}
                      <td className="py-2 px-2 font-mono text-zinc-700">
                        {row.bill_number || '—'}
                      </td>

                      {/* Godown Stock (Bay + Running MT) */}
                      <td className="py-2 px-2 font-mono text-xs">
                        <span className="font-semibold text-zinc-800">{row.assignedBay}</span>{' '}
                        <span className="text-[11px] text-zinc-500">
                          ({row.runningStock.toFixed(3)})
                        </span>
                      </td>

                      {/* Status Badge */}
                      <td className="py-2 px-2 text-center">
                        {row.vehicle_out_id ? (
                          <StatusDot tone="blue" word="Transferred" />
                        ) : row.status === 'completed' ? (
                          <StatusDot tone="green" word="Received" />
                        ) : (
                          <StatusDot tone="grey" word="Draft" />
                        )}
                      </td>

                      {/* Actions: View Slip */}
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleOpenSlip(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 hover:bg-zinc-100 text-zinc-700 text-[11px] font-semibold transition cursor-pointer shadow-2xs"
                        >
                          <Eye className="w-3.5 h-3.5 text-zinc-500" />
                          <span>View slip</span>
                        </button>
                        {canDeleteWeights && deleteBtn(() => setPendingDelete({ kind: 'inward', id: row.id, label: `the inward entry ${row.lorry_number || ''}`.trim() + ` (${Number(row.inward_weight || 0).toFixed(3)} MT). Stock is reduced by that weight` }), 'inward entry')}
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
          DATE | Quality | Out lorry no. | Bill Weight | Party Name | Bill No | Transporter name | Actions
      ========================================================================= */}
      {activeTab === 2 && (
        <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-zinc-50/90 border-b border-zinc-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-2 px-2">Date</th>
                  <th className="py-2 px-2">Grade</th>
                  <th className="py-2 px-2">Out lorry no.</th>
                  <th className="py-2 px-2 text-right">Weight (MT)</th>
                  <th className="py-2 px-2">Customer</th>
                  <th className="py-2 px-2">Bill no.</th>
                  <th className="py-2 px-2">Transporter</th>
                  <th className="py-2 px-2 text-center"></th>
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
                        <Link to="/dispatch/add" className="font-medium text-primary hover:underline">
                          Add dispatch
                        </Link>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredDispatches.map((disp) => (
                    <tr key={disp.id} className="h-12 hover:bg-slate-50 transition-colors">
                      {/* DATE */}
                      <td className="py-2 px-2 text-slate-700">
                        {formatDDMMM(disp.dispatch_date)}
                      </td>

                      {/* Quality */}
                      <td className="py-2 px-2 text-slate-800">
                        {disp.qualities?.quality_name || 'Melting Scrap'}
                      </td>

                      {/* Out lorry no. */}
                      <td className="py-2 px-2 font-id text-slate-900">
                        {disp.lorry_number}
                      </td>

                      {/* Bill Weight (0.000 MT) */}
                      <td className="py-2 px-2 text-right font-mono text-slate-900">
                        {Number(disp.bill_weight || 0).toFixed(3)}
                      </td>

                      {/* Party Name */}
                      <td className="py-2 px-2 text-slate-800 max-w-[200px] truncate">
                        {disp.parties?.party_name || 'Buying Mill'}
                      </td>

                      {/* Bill No */}
                      <td className="py-2 px-2 font-mono text-zinc-700">
                        {disp.dispatch_bill_number || disp.bill_number || '—'}
                      </td>

                      {/* Transporter name */}
                      <td className="py-2 px-2 text-zinc-600">
                        {disp.transporter || 'Self / Own Fleet'}
                      </td>

                      {/* Actions: Print Gate Pass */}
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleOpenGatePass(disp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 hover:bg-zinc-100 text-zinc-700 text-[11px] font-semibold transition cursor-pointer shadow-2xs"
                        >
                          <Printer className="w-3.5 h-3.5 text-zinc-500" />
                          <span>Print slip</span>
                        </button>
                        {canDeleteWeights && deleteBtn(() => setPendingDelete({ kind: 'dispatch', id: disp.id, label: `the dispatch ${disp.lorry_number || ''}`.trim() }), 'dispatch')}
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
                  <th className="py-2 px-2">Date</th>
                  <th className="py-2 px-2">From</th>
                  <th className="py-2 px-2">Grade</th>
                  <th className="py-2 px-2">Lorry no.</th>
                  <th className="py-2 px-2 text-right">Weight (MT)</th>
                  <th className="py-2 px-2 text-right">Invoice rate (₹/kg)</th>
                  <th className="py-2 px-2 text-right">Agreed rate (₹/kg)</th>
                  <th className="py-2 px-2 text-right">Difference (₹/kg)</th>
                  <th className="py-2 px-2 text-right">Amount to pay (₹)</th>
                  <th className="py-2 px-2 text-center">Payment Status</th>
                  <th className="py-2 px-2 text-center">Action</th>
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
                        <td className="py-2 px-2 text-slate-700">
                          {formatDDMMM(item.bill_date)}
                        </td>

                        {/* From (Party Code or Ref) */}
                        <td className="py-2 px-2 font-mono text-zinc-600">
                          {item.parties?.code || item.notes || '—'}
                        </td>

                        {/* Quality */}
                        <td className="py-2 px-2 text-slate-800">
                          {item.quality_grades?.name || 'Melting'}
                        </td>

                        {/* Lorry No */}
                        <td className="py-2 px-2 font-id text-slate-900">
                          {item.lorry_no || '—'}
                        </td>

                        {/* Quantity (MT) */}
                        <td className="py-2 px-2 text-right font-mono font-bold text-zinc-900">
                          {qty.toFixed(3)}
                        </td>

                        {/* Bill Rate (₹/kg) */}
                        <td className="py-2 px-2 text-right font-mono font-semibold">
                          {!isPending ? (
                            item.bill_rate.toFixed(2)
                          ) : (
                            <span className="text-amber-600 italic text-[11px]">Awaiting invoice rate</span>
                          )}
                        </td>

                        {/* Rate/kg (Sauda Deal Rate) */}
                        <td className="py-2 px-2 text-right font-mono font-semibold text-zinc-800">
                          {item.actual_rate > 0 ? item.actual_rate.toFixed(2) : '—'}
                        </td>

                        {/* Difference (₹/kg) */}
                        <td className="py-2 px-2 text-right font-mono font-bold">
                          {!isPending ? (
                            <span className={rateDiff > 0 ? 'text-amber-700' : 'text-zinc-600'}>
                              {rateDiff > 0 ? `+${rateDiff.toFixed(2)}` : rateDiff.toFixed(2)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>

                        {/* Amount (₹) */}
                        <td className="py-2 px-2 text-right font-mono font-black">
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
                        <td className="py-2 px-2 text-center">
                          {isPending ? (
                            <StatusDot tone="amber" word="Pending" />
                          ) : item.payment_status === 'partial' ? (
                            <StatusDot tone="amber" word="Partial" />
                          ) : item.payment_status === 'paid' ? (
                            <StatusDot tone="green" word="Settled" />
                          ) : (
                            <StatusDot tone="amber" word="Pending" />
                          )}
                        </td>

                        {/* Action: Edit Rates / Settle — hidden for Auditor and below */}
                        <td className="py-2 px-2 text-center">
                          {canDeleteBills && (
                            <button
                              type="button"
                              onClick={() => handleOpenSettle(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-[11px] font-bold transition cursor-pointer shadow-2xs"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Mark settled</span>
                            </button>
                          )}
                          {canDeleteBills && deleteBtn(() => setPendingDelete({ kind: 'bill', id: item.id, label: `the bill for ${item.lorry_no || 'this lorry'} (${Number(item.quantity_mt).toFixed(3)} MT)` }), 'bill')}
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

      <ConfirmDialog
        open={pendingDelete !== null}
        danger
        busy={isDeleting}
        title="Delete this record?"
        message={`This permanently deletes ${pendingDelete?.label ?? ''}. It cannot be undone.`}
        confirmLabel="Delete"
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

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

