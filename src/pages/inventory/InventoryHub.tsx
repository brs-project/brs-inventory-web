import { useState, useMemo, useEffect, useCallback } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Search,
  Eye,
  Printer,
  CreditCard,
  Edit3,
  Trash2,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/services/supabaseClient'
import { fetchAdminBills, mapRowToBillEntry, type BillSettlementRow } from '@/services/billingService'
import { deleteBillSettlement } from '@/services/billingService'
import { ConfirmDialog } from '@components/master/partyRates/ConfirmDialog'
import { useAuth } from '@hooks/useAuth'
import { canSeeMoney, canEnterWeights, canEditBilling } from '@lib/permissions'
import { PageHeader } from '@components/ui/PageHeader'
import { StatusText } from '@components/ui/StatusDot'
import { DateRangePicker } from '@components/ui/DateRangePicker'
import { useInventory } from '@hooks/useInventory'
import { useDispatch } from '@hooks/useDispatch'
import { formatISTDate, getISTTodayDateString } from '@lib/dateUtils'
import { exportToCSV } from '@lib/exportCSV'
import { NOT_RATED, excludedNote, isLockedByPayment, sumBalances, toInvoiceRateOrNull } from '@lib/agreedRate'
import { hubBalance, hubBillExportRow, hubBillMoney } from '@lib/hubBilling'
import { BillAmount } from '@components/billing/BillAmount'
import { BillDetailDrawer } from '@components/billing/BillDetailDrawer'
import { RecordPaymentModal } from '@components/billing/RecordPaymentModal'
import { fetchBillBalances } from '@/services/paymentService'
import { cn } from '@lib/utils'
import { QuickSettleModal, type BillSettlementItem } from '@components/inventory/hub/QuickSettleModal'
import { DispatchGatePassModal, type DispatchGatePassItem } from '@components/inventory/hub/DispatchGatePassModal'
import { PrintableWeighbridgeSlip } from '@components/inventory/inward/PrintableWeighbridgeSlip'
import type { SavedWeighbridgeRecord, YardLot } from '@components/inventory/inward/types'

const PREDEFINED_BAYS: YardLot[] = ['Main Yard', 'Bay 1', 'Bay 2', 'Open Lot']

type InwardSortKey = 'date' | 'lorry' | 'supplier' | 'grade' | 'inWeight' | 'godown' | 'billNo'
type DispatchSortKey = 'date' | 'grade' | 'lorry' | 'weight' | 'customer' | 'billNo' | 'transporter'
type SortDir = 'asc' | 'desc'

function getFirstDayOfMonthIST(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}-01`
}

function cmpStrings(a: string, b: string) {
  return a.localeCompare(b, 'en', { sensitivity: 'base' })
}

function cmpDefaultDesc(
  aDate: string,
  bDate: string,
  aCreated: string | null | undefined,
  bCreated: string | null | undefined,
  aId: string,
  bId: string
) {
  if (aDate !== bDate) return bDate.localeCompare(aDate)
  const ac = aCreated || ''
  const bc = bCreated || ''
  if (ac !== bc) return bc.localeCompare(ac)
  return bId.localeCompare(aId)
}

function SortHeader<K extends string>({
  label,
  sortKey,
  activeKey,
  dir,
  onSort,
  align = 'left',
}: {
  label: string
  sortKey: K
  activeKey: K
  dir: SortDir
  onSort: (k: K) => void
  align?: 'left' | 'right'
}) {
  const active = activeKey === sortKey
  return (
    <th className={cn('py-2.5 px-2.5 select-none', align === 'right' && 'text-right')}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          'inline-flex items-center gap-1 font-semibold transition-colors hover:text-slate-900',
          active ? 'text-slate-900' : 'text-slate-600'
        )}
      >
        <span>{label}</span>
        {active ? (
          dir === 'asc' ? <ArrowUp className="h-3 w-3 text-primary" /> : <ArrowDown className="h-3 w-3 text-primary" />
        ) : (
          <ArrowUpDown className="h-3 w-3 opacity-40" />
        )}
      </button>
    </th>
  )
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
  const isAdmin = (user?.role || '').toLowerCase() === 'admin'
  const isOperator = !canSeeMoney(user?.role)
  const canEnter = canEnterWeights(user?.role)
  // Same rules as the database: weighments and dispatches are deleted by admin and manager; bills by admin, manager and accountant.
  const canDeleteWeights = ['admin', 'manager'].includes((user?.role || '').toLowerCase())
  const canDeleteBills = canEditBilling(user?.role)

  // Sort state for Inward & Dispatch tabs (default: newest date / created order first)
  const [inwardSort, setInwardSort] = useState<{ key: InwardSortKey; dir: SortDir }>({ key: 'date', dir: 'desc' })
  const [dispatchSort, setDispatchSort] = useState<{ key: DispatchSortKey; dir: SortDir }>({ key: 'date', dir: 'desc' })

  const toggleInwardSort = (key: InwardSortKey) =>
    setInwardSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'date' || key === 'inWeight' ? 'desc' : 'asc' }
    )
  const toggleDispatchSort = (key: DispatchSortKey) =>
    setDispatchSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'date' || key === 'weight' ? 'desc' : 'asc' }
    )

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
  const [payingItem, setPayingItem] = useState<BillSettlementItem | null>(null)
  const [viewingBillId, setViewingBillId] = useState<string | null>(null)
  const navigate = useNavigate()

  // Data Hooks
  const { transactions: inwardTransactions, isLoading: isInwardLoading, deleteTransaction } = useInventory()
  const { dispatches, isLoading: isDispatchLoading, deleteDispatch } = useDispatch()

  // Bill Settlements Data
  const [billSettlements, setBillSettlements] = useState<BillSettlementItem[]>([])
  const [isSettlementsLoading, setIsSettlementsLoading] = useState(true)
  const [settlementsFailed, setSettlementsFailed] = useState(false)

  const loadSettlements = useCallback(async () => {
    setIsSettlementsLoading(true)
    setSettlementsFailed(false)
    try {
      if (isAdmin) {
        const { data, error } = await fetchAdminBills('*, parties(name, code, gstin, city), quality_grades(name, hsn_code), dispatch_records(id, outward_bill_no, lorry_no, quality_grade_id)', { orderBy: 'bill_date' })

        if (error) {
          console.error('Error fetching settlements:', error)
          setSettlementsFailed(true)
        } else {
          setBillSettlements((data as unknown as BillSettlementItem[]) || [])
        }
      } else {
        // Non-admin billing roles read through the billing-safe RPC (rate fields stay stripped at DB level).
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const [{ data, error }, balances] = await Promise.all([(supabase.rpc as any)('get_bill_settlements_billing', {}), fetchBillBalances()])
        if (error) {
          console.error('Error fetching billing-safe settlements:', error)
          setSettlementsFailed(true)
        } else {
          const rows = (data as Array<Record<string, any>>) || []
          setBillSettlements(
            rows.map((row) => ({
              id: row.id,
              bill_date: row.bill_date,
              lorry_no: row.lorry_no || null,
              party_id: row.party_id,
              quality_grade_id: row.quality_grade_id || null,
              quantity_mt: Number(row.quantity_mt || 0),
              quantity_kg: row.quantity_kg != null ? Number(row.quantity_kg) : null,
              actual_rate: null, // hidden from this role, not missing
              bill_rate: toInvoiceRateOrNull(row.bill_rate),
              rate_diff: null,
              rtgs_amount: null,
              amount_paid: row.amount_paid != null ? Number(row.amount_paid) : null,
              balance: balances.get(row.id),
              payment_status: row.payment_status || null,
              payment_mode: row.payment_mode || null,
              bank_utr: row.bank_utr || null,
              notes: row.notes || null,
              created_at: row.created_at ?? null,
              settled_at: row.settled_at ?? null,
              dispatch_records: row.outward_bill_no ? { outward_bill_no: row.outward_bill_no } : null,
              parties: row.party_name ? { name: row.party_name, code: row.party_code ?? null } : null,
              quality_grades: row.quality_name ? { name: row.quality_name } : null,
            }))
          )
        }
      }
    } catch (err) {
      console.error('Error loading settlements:', err)
      setSettlementsFailed(true)
    } finally {
      setIsSettlementsLoading(false)
    }
  }, [isAdmin])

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

    // Compute running stock strictly chronologically (date ASC, created_at ASC, id ASC)
    const sortedAsc = [...rows].sort((a, b) => {
      if (a.transaction_date !== b.transaction_date) return a.transaction_date.localeCompare(b.transaction_date)
      const ac = a.created_at || ''
      const bc = b.created_at || ''
      if (ac !== bc) return ac.localeCompare(bc)
      return a.id.localeCompare(b.id)
    })

    const withRunningStock = sortedAsc.reduce<
      Array<(typeof sortedAsc)[number] & { runningStock: number; assignedBay: YardLot | string }>
    >((acc, r, idx) => {
      const prevTotal = acc.length > 0 ? acc[acc.length - 1].runningStock : 0
      const inWt = Number(r.inward_weight || 0)
      const outWt = Number(r.outward_weight || 0)
      const currentTotal = Math.round((prevTotal + inWt - outWt) * 1000) / 1000
      const bay = r.godown_id || PREDEFINED_BAYS[idx % PREDEFINED_BAYS.length]
      acc.push({
        ...r,
        runningStock: currentTotal,
        assignedBay: bay,
      })
      return acc
    }, [])

    const factor = inwardSort.dir === 'asc' ? 1 : -1
    return [...withRunningStock].sort((a, b) => {
      let cmp = 0
      switch (inwardSort.key) {
        case 'date':
          cmp = a.transaction_date.localeCompare(b.transaction_date)
          break
        case 'supplier':
          cmp = cmpStrings(a.parties?.party_name || '', b.parties?.party_name || '')
          break
        case 'grade':
          cmp = cmpStrings(a.qualities?.quality_name || '', b.qualities?.quality_name || '')
          break
        case 'lorry':
          cmp = cmpStrings(a.lorry_number || a.vehicle_in_id || '', b.lorry_number || b.vehicle_in_id || '')
          break
        case 'inWeight':
          cmp = Number(a.inward_weight || 0) - Number(b.inward_weight || 0)
          break
        case 'billNo':
          cmp = cmpStrings(a.bill_number || '', b.bill_number || '')
          break
        case 'godown':
          cmp = cmpStrings(String(a.assignedBay), String(b.assignedBay)) || a.runningStock - b.runningStock
          break
      }
      if (cmp !== 0) return cmp * factor
      return cmpDefaultDesc(a.transaction_date, b.transaction_date, a.created_at, b.created_at, a.id, b.id)
    })
  }, [inwardTransactions, dateFrom, dateTo, searchQuery, inwardSort])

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

    const factor = dispatchSort.dir === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      let cmp = 0
      switch (dispatchSort.key) {
        case 'date':
          cmp = a.dispatch_date.localeCompare(b.dispatch_date)
          break
        case 'grade':
          cmp = cmpStrings(a.qualities?.quality_name || '', b.qualities?.quality_name || '')
          break
        case 'lorry':
          cmp = cmpStrings(a.lorry_number || '', b.lorry_number || '')
          break
        case 'weight':
          cmp = Number(a.bill_weight || 0) - Number(b.bill_weight || 0)
          break
        case 'customer':
          cmp = cmpStrings(a.parties?.party_name || '', b.parties?.party_name || '')
          break
        case 'billNo':
          cmp = cmpStrings(a.dispatch_bill_number || a.bill_number || '', b.dispatch_bill_number || b.bill_number || '')
          break
        case 'transporter':
          cmp = cmpStrings(a.transporter || '', b.transporter || '')
          break
      }
      if (cmp !== 0) return cmp * factor
      return cmpDefaultDesc(a.dispatch_date, b.dispatch_date, a.created_at, b.created_at, a.id, b.id)
    })
  }, [dispatches, dateFrom, dateTo, searchQuery, dispatchSort])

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


    return [...rows].sort((a, b) => cmpDefaultDesc(a.bill_date, b.bill_date, null, null, a.id, b.id))
  }, [billSettlements, dateFrom, dateTo, searchQuery])
  const unratedBills = useMemo(
    () => (isAdmin ? filteredSettlements.filter((s) => hubBillMoney(s).unrated).length : 0),
    [filteredSettlements, isAdmin]
  )
  /** The foot of the Billing tab: what is left on the bills shown, each way. */
  const billTotals = useMemo(() => {
    const left = sumBalances(filteredSettlements.map((s) => hubBalance(s, isAdmin)))
    const text = (n: number) => (filteredSettlements.length > 0 && left.known === 0 ? '—' : `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
    const without = filteredSettlements.length - left.known - unratedBills
    return {
      mt: filteredSettlements.reduce((sum, s) => sum + Number(s.quantity_mt || 0), 0).toFixed(3),
      toPay: text(left.toPay),
      toReceive: text(left.toReceive),
      note: [excludedNote(unratedBills), without > 0 ? `${without} without an amount, left out` : ''].filter(Boolean).join(', '),
    }
  }, [filteredSettlements, isAdmin, unratedBills])

  // Live Count Badges
  const inwardCount = filteredInwards.length
  const dispatchCount = filteredDispatches.length
  const pendingBillCount = useMemo(() => {
    return filteredSettlements.filter(
      (s) => !s.bill_rate || s.bill_rate <= 0 || s.payment_status === 'pending'
    ).length
  }, [filteredSettlements])

  // Export CSV Handler (respects active filters, active sort, and strict rate isolation)
  const handleExportActiveTab = () => {
    if (activeTab === 1) {
      const rows = filteredInwards.map((r) => ({
        date: formatISTDate(r.transaction_date),
        lorry_no: r.lorry_number || r.vehicle_in_id || '—',
        supplier: r.parties?.party_name || '—',
        grade: r.qualities?.quality_name || 'Scrap',
        net_mt: Number(r.inward_weight || 0).toFixed(3),
        godown_stock: `${r.assignedBay} (${r.runningStock.toFixed(3)} MT)`,
        bill_no: r.bill_number || '—',
        status: r.vehicle_out_id ? 'Transferred' : r.status === 'completed' ? 'Received' : r.status,
      }))
      exportToCSV(rows, `Inward_Sheet_${todayIST}.csv`, [
        { key: 'date', label: 'Date' },
        { key: 'lorry_no', label: 'Lorry no.' },
        { key: 'supplier', label: 'Supplier' },
        { key: 'grade', label: 'Grade' },
        { key: 'net_mt', label: 'Net (MT)' },
        { key: 'godown_stock', label: 'Godown (Stock)' },
        { key: 'bill_no', label: 'Bill no.' },
        { key: 'status', label: 'Status' },
      ])
    } else if (activeTab === 2) {
      const rows = filteredDispatches.map((d) => ({
        date: formatISTDate(d.dispatch_date),
        lorry_no: d.lorry_number,
        customer: d.parties?.party_name || '—',
        grade: d.qualities?.quality_name || 'Scrap',
        weight_mt: Number(d.bill_weight || 0).toFixed(3),
        transporter: d.transporter || 'Own vehicle',
        bill_no: d.dispatch_bill_number || d.bill_number || '—',
      }))
      exportToCSV(rows, `Dispatch_Sheet_${todayIST}.csv`, [
        { key: 'date', label: 'Date' },
        { key: 'lorry_no', label: 'Lorry no.' },
        { key: 'customer', label: 'Customer' },
        { key: 'grade', label: 'Grade' },
        { key: 'weight_mt', label: 'Weight (MT)' },
        { key: 'transporter', label: 'Transporter' },
        { key: 'bill_no', label: 'Bill no.' },
      ])
    } else {
      if (settlementsFailed) return void toast.error('The bills could not be loaded, so they cannot be exported.')
      const rows = filteredSettlements.map((s) => hubBillExportRow(s, isAdmin))

      const headers = isAdmin
        ? [
            { key: 'date', label: 'Date' },
            { key: 'from', label: 'From' },
            { key: 'quality', label: 'Quality' },
            { key: 'lorry_no', label: 'Lorry no.' },
            { key: 'quantity', label: 'Quantity (MT)' },
            { key: 'bill_rate', label: 'Invoice rate' },
            { key: 'rate_per_kg', label: 'Agreed rate' },
            { key: 'difference', label: 'Difference' },
            { key: 'amount', label: 'Amount' },
            { key: 'payment_status', label: 'Payment Status' },
          ]
        : [
            { key: 'date', label: 'Date' },
            { key: 'from', label: 'From' },
            { key: 'quality', label: 'Quality' },
            { key: 'lorry_no', label: 'Lorry no.' },
            { key: 'quantity', label: 'Quantity (MT)' },
            { key: 'bill_rate', label: 'Invoice rate' },
            { key: 'invoice_amount', label: 'Invoice amount' },
            { key: 'payment_status', label: 'Payment Status' },
          ]

      exportToCSV(rows, `Bill_Register_${todayIST}.csv`, headers)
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

  /** The bill whose details are open. Read from the list, so it is up to date after a payment or reversal. */
  const viewedItem = billSettlements.find((s) => s.id === viewingBillId)
  const viewedBill = viewedItem && { ...mapRowToBillEntry(viewedItem as unknown as BillSettlementRow, isAdmin), balance: viewedItem.balance }
  const closeDetails = useCallback(() => setViewingBillId(null), [])
  const askToDeleteBill = (item: BillSettlementItem) =>
    setPendingDelete({ kind: 'bill', id: item.id, label: `the bill for ${item.lorry_no || 'this lorry'} (${Number(item.quantity_mt).toFixed(3)} MT)` })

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
            ...(!isOperator ? [[3, 'Billing', settlementsFailed ? null : pendingBillCount > 0 ? `${pendingBillCount} pending` : filteredSettlements.length]] : []),
          ] as Array<[1 | 2 | 3, string, number | string | null]>).map(([id, label, count]) => (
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
              {label} {count !== null && <span className="text-slate-500">({count})</span>}
            </button>
          ))}
        </div>
      </div>

      {/* 4. TAB CONTENTS */}

      {/* =========================================================================
          TAB 1: INWARD SHEET
      ========================================================================= */}
      {activeTab === 1 && (
        <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-zinc-50/90 border-b border-zinc-200 text-xs font-semibold text-slate-600">
                <tr>
                  <SortHeader label="Date" sortKey="date" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} />
                  <SortHeader label="Lorry no." sortKey="lorry" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} />
                  <SortHeader label="Supplier" sortKey="supplier" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} />
                  <SortHeader label="Grade" sortKey="grade" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} />
                  <SortHeader label="Net (MT)" sortKey="inWeight" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} align="right" />
                  <SortHeader label="Godown (Stock)" sortKey="godown" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} />
                  <SortHeader label="Bill no." sortKey="billNo" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} />
                  <th className="py-2.5 px-2.5 text-center">Status</th>
                  <th className="py-2.5 px-2.5 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {isInwardLoading ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-500">
                      Loading
                    </td>
                  </tr>
                ) : filteredInwards.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-slate-500">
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
                      <td className="py-2 px-2.5 text-slate-700 tabular-nums">
                        {formatISTDate(row.transaction_date)}
                      </td>

                      {/* Lorry no. */}
                      <td className="py-2 px-2.5 font-id text-slate-900">
                        {row.lorry_number || row.vehicle_in_id || '—'}
                      </td>

                      {/* Supplier */}
                      <td className="py-2 px-2.5 text-slate-800 max-w-[200px] truncate">
                        {row.parties?.party_name || 'Supplier'}
                      </td>

                      {/* Grade */}
                      <td className="py-2 px-2.5 text-slate-800">
                        {row.qualities?.quality_name || 'Scrap'}
                      </td>

                      {/* Net (MT) */}
                      <td className="py-2 px-2.5 text-right font-mono font-medium text-slate-900 tabular-nums">
                        {Number(row.inward_weight || 0).toFixed(3)}
                      </td>

                      {/* Godown (Stock) */}
                      <td className="py-2 px-2.5 text-xs">
                        <span className="font-medium text-slate-900">{row.assignedBay}</span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="font-mono font-medium text-slate-700 tabular-nums">
                          {row.runningStock.toFixed(3)} MT
                        </span>
                      </td>

                      {/* Bill no. */}
                      <td className="py-2 px-2.5 font-mono text-slate-700 tabular-nums">
                        {row.bill_number || '—'}
                      </td>

                      {/* Status */}
                      <td className="py-2 px-2.5 text-center">
                        {row.vehicle_out_id ? (
                          <StatusDot tone="blue" word="Transferred" />
                        ) : row.status === 'completed' ? (
                          <StatusDot tone="green" word="Received" />
                        ) : (
                          <StatusDot tone="grey" word="Draft" />
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-2 px-2.5 text-center">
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
          TAB 2: DISPATCH SHEET
      ========================================================================= */}
      {activeTab === 2 && (
        <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-zinc-50/90 border-b border-zinc-200 text-xs font-semibold text-slate-600">
                <tr>
                  <SortHeader label="Date" sortKey="date" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} />
                  <SortHeader label="Lorry no." sortKey="lorry" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} />
                  <SortHeader label="Customer" sortKey="customer" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} />
                  <SortHeader label="Grade" sortKey="grade" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} />
                  <SortHeader label="Weight (MT)" sortKey="weight" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} align="right" />
                  <SortHeader label="Transporter" sortKey="transporter" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} />
                  <SortHeader label="Bill no." sortKey="billNo" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} />
                  <th className="py-2.5 px-2.5 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {isDispatchLoading ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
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
                      {/* Date */}
                      <td className="py-2 px-2.5 text-slate-700 tabular-nums">
                        {formatISTDate(disp.dispatch_date)}
                      </td>

                      {/* Lorry no. */}
                      <td className="py-2 px-2.5 font-id text-slate-900">
                        {disp.lorry_number}
                      </td>

                      {/* Customer */}
                      <td className="py-2 px-2.5 text-slate-800 max-w-[200px] truncate">
                        {disp.parties?.party_name || 'Buying Mill'}
                      </td>

                      {/* Grade */}
                      <td className="py-2 px-2.5 text-slate-800">
                        {disp.qualities?.quality_name || 'Melting Scrap'}
                      </td>

                      {/* Weight (MT) */}
                      <td className="py-2 px-2.5 text-right font-mono font-medium text-slate-900 tabular-nums">
                        {Number(disp.bill_weight || 0).toFixed(3)}
                      </td>

                      {/* Transporter */}
                      <td className="py-2 px-2.5 text-slate-700">
                        {disp.transporter || 'Own vehicle'}
                      </td>

                      {/* Bill no. */}
                      <td className="py-2 px-2.5 font-mono text-slate-700 tabular-nums">
                        {disp.dispatch_bill_number || disp.bill_number || '—'}
                      </td>

                      {/* Actions */}
                      <td className="py-2 px-2.5 text-center">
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
          TAB 3: BILL & UNDER-BILLING (Exact Excel Columns - Subject to RBAC & Rate Isolation)
      ========================================================================= */}
      {activeTab === 3 && !isOperator && (
        <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
          {isAdmin && unratedBills > 0 && (
            <p className="border-b border-zinc-200 px-3 py-2 text-xs text-slate-600">
              {unratedBills} not rated: no difference or amount until the agreed rate is entered.
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-zinc-50/90 border-b border-zinc-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-2.5 px-2.5">Date</th>
                  <th className="py-2.5 px-2.5">From</th>
                  <th className="py-2.5 px-2.5">Grade</th>
                  <th className="py-2.5 px-2.5">Lorry no.</th>
                  <th className="py-2.5 px-2.5 text-right">Weight (MT)</th>
                  <th className="py-2.5 px-2.5 text-right">Invoice rate (₹/kg)</th>
                  {isAdmin && <th className="py-2.5 px-2.5 text-right">Agreed rate (₹/kg)</th>}
                  {isAdmin && <th className="py-2.5 px-2.5 text-right">Difference (₹/kg)</th>}
                  <th className="py-2.5 px-2.5 text-right">{isAdmin ? 'Amount to pay (₹)' : 'Invoice amount (₹)'}</th>
                  {!isAdmin && <th className="py-2.5 px-2.5 text-right">Left to pay (₹)</th>}
                  <th className="py-2.5 px-2.5 text-center">Payment Status</th>
                  <th className="py-2.5 px-2.5 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {isSettlementsLoading ? (
                  <tr>
                    <td colSpan={isAdmin ? 11 : 10} className="py-8 text-center text-slate-500">
                      Loading commercial records...
                    </td>
                  </tr>
                ) : settlementsFailed ? (
                  <tr>
                    <td colSpan={isAdmin ? 11 : 10} className="py-8 text-center">
                      <div role="alert" className="text-red-700">
                        The bills could not be loaded. Check the connection.
                        <button type="button" onClick={() => void loadSettlements()} className="ml-2 cursor-pointer font-medium underline">Try again</button>
                      </div>
                    </td>
                  </tr>
                ) : filteredSettlements.length === 0 ? (
                  <tr>
                    <td colSpan={isAdmin ? 11 : 10} className="py-8 text-center text-slate-500">
                      No commercial settlements found.
                    </td>
                  </tr>
                ) : (
                  filteredSettlements.map((item) => {
                    const qty = Number(item.quantity_mt || 0)
                    const qtyKg = Number(item.quantity_kg || qty * 1000)
                    const invoiceRate = toInvoiceRateOrNull(item.bill_rate)
                    const isPending = invoiceRate === null
                    const { unrated, diff } = hubBillMoney(item)
                    const rateDiff = diff ?? 0
                    const invoiceAmount = invoiceRate !== null ? Math.round(invoiceRate * qtyKg) : 0

                    return (
                      <tr
                        key={item.id}
                        tabIndex={0}
                        title="Open bill details"
                        onClick={() => setViewingBillId(item.id)}
                        onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) setViewingBillId(item.id) }}
                        className="h-12 cursor-pointer hover:bg-slate-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
                      >
                        {/* DATE */}
                        <td className="py-2 px-2.5 text-slate-700 tabular-nums">
                          {formatISTDate(item.bill_date)}
                        </td>

                        {/* From (Party Code or Ref) */}
                        <td className="py-2 px-2.5 font-mono text-slate-700">
                          {item.parties?.code || item.notes || '—'}
                        </td>

                        {/* Quality */}
                        <td className="py-2 px-2.5 text-slate-800">
                          {item.quality_grades?.name || 'Melting'}
                        </td>

                        {/* Lorry No */}
                        <td className="py-2 px-2.5 font-id text-slate-900">
                          {item.lorry_no || '—'}
                        </td>

                        {/* Quantity (MT) */}
                        <td className="py-2 px-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {qty.toFixed(3)}
                        </td>

                        {/* Bill Rate (₹/kg) */}
                        <td className="py-2 px-2.5 text-right font-mono font-semibold tabular-nums">
                          {invoiceRate !== null ? (
                            invoiceRate.toFixed(2)
                          ) : (
                            <span className="text-amber-600 italic text-[11px]">Awaiting invoice rate</span>
                          )}
                        </td>

                        {/* Agreed Rate (₹/kg) - Admin only */}
                        {isAdmin && (
                          <td className="py-2 px-2.5 text-right font-mono font-semibold text-slate-800 tabular-nums">
                            {unrated ? NOT_RATED : Number(item.actual_rate) > 0 ? Number(item.actual_rate).toFixed(2) : '—'}
                          </td>
                        )}

                        {/* Difference (₹/kg) - Admin only */}
                        {isAdmin && (
                          <td className="py-2 px-2.5 text-right font-mono font-bold tabular-nums">
                            {unrated ? (
                              NOT_RATED
                            ) : !isPending ? (
                              <span className={rateDiff > 0 ? 'text-amber-700' : 'text-slate-600'}>
                                {rateDiff > 0 ? `+${rateDiff.toFixed(2)}` : rateDiff.toFixed(2)}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        )}

                        {/* Amount (₹) */}
                        <td className="py-2 px-2.5 text-right font-mono font-bold tabular-nums">
                          {isAdmin && unrated ? (
                            NOT_RATED
                          ) : !isPending ? (
                            isAdmin ? (
                              <span className="text-slate-900"><BillAmount balance={hubBalance(item, true)} /></span>
                            ) : (
                              <span className="text-slate-900">{invoiceAmount.toLocaleString('en-IN')}</span>
                            )
                          ) : (
                            '—'
                          )}
                        </td>

                        {/* Left to pay: Admin has it in the column before */}
                        {!isAdmin && (
                          <td className="py-2 px-2.5 text-right font-mono font-bold tabular-nums"><BillAmount balance={hubBalance(item, false)} /></td>
                        )}

                        {/* Payment Status Badge */}
                        <td className="py-2 px-2.5 text-center">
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
                        <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                          {canDeleteBills && item.payment_status !== 'paid' && (
                            <button
                              type="button"
                              onClick={() => (item.payment_status === 'partial' ? setPayingItem(item) : handleOpenSettle(item))}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary-50 hover:bg-primary-100 border border-primary-200 text-primary-700 text-[11px] font-bold transition cursor-pointer shadow-2xs"
                            >
                              {item.payment_status === 'partial' ? <CreditCard className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
                              <span>{item.payment_status === 'partial' ? 'Record payment' : 'Mark settled'}</span>
                            </button>
                          )}
                          {canDeleteBills && !isLockedByPayment(item) && deleteBtn(() => askToDeleteBill(item), 'bill')}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
          {!isSettlementsLoading && !settlementsFailed && (
            <div data-testid="billing-totals" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-zinc-200 bg-zinc-50/90 px-3 py-2.5 text-sm text-slate-700 tabular-nums">
              <span>
                {filteredSettlements.length} {filteredSettlements.length === 1 ? 'bill' : 'bills'}, <span className="font-mono">{billTotals.mt}</span> MT
              </span>
              <span>
                To pay <strong className="font-mono">{billTotals.toPay}</strong> · To receive <strong className="font-mono">{billTotals.toReceive}</strong>
                {billTotals.note && <span className="text-slate-500"> · {billTotals.note}</span>}
              </span>
            </div>
          )}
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
          isAdmin={isAdmin}
          onSuccess={() => loadSettlements()}
        />
      )}

      <BillDetailDrawer
        open={viewedBill !== undefined}
        onClose={closeDetails}
        entry={viewedBill}
        isAdmin={isAdmin}
        onEdit={canDeleteBills ? (entry) => navigate(`/billing/edit/${entry.id}`, { state: { from: 'billing-tab' } }) : undefined}
        onMarkAsPaid={canDeleteBills ? () => setPayingItem(viewedItem ?? null) : undefined}
        onDelete={canDeleteBills ? () => viewedItem && askToDeleteBill(viewedItem) : undefined}
        onPaymentsChanged={() => void loadSettlements()}
      />

      <RecordPaymentModal
        open={payingItem !== null}
        onClose={() => setPayingItem(null)}
        bill={payingItem && { id: payingItem.id, label: payingItem.lorry_no || 'Bill', supplier: payingItem.parties?.name || 'Supplier' }}
        onSaved={() => { toast.success('Payment recorded.'); void loadSettlements() }}
      />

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

