import { useState, useMemo, useEffect } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { Trash2 } from 'lucide-react'
import { ConfirmDialog } from '@components/ui/Dialog'
import { useAuth } from '@hooks/useAuth'
import { canSeeMoney, canEnterWeights } from '@lib/permissions'
import { PageHeader } from '@components/ui/PageHeader'
import { Badge } from '@components/ui/Badge'
import { LoadingState } from '@components/ui/LoadingState'
import { SearchBox } from '@components/ui/SearchBox'
import { SortButton } from '@components/ui/SortButton'
import { ariaSort, type SortDir } from '@lib/sort'
import { button, card, iconButton, table as look } from '@components/ui/styles'
import { Tabs } from '@components/ui/Tabs'
import { DISPATCH_STATUS, INWARD_STATUS, type StatusLook } from '@lib/entryStatus'
import { DateRangePicker } from '@components/ui/DateRangePicker'
import { useInventory } from '@hooks/useInventory'
import { useDispatch } from '@hooks/useDispatch'
import { formatISTDate, getISTTodayDateString } from '@lib/dateUtils'
import { exportToCSV } from '@lib/exportCSV'
import { cn } from '@lib/utils'
import { DispatchGatePassModal, type DispatchGatePassItem } from '@components/inventory/hub/DispatchGatePassModal'
import { PrintableWeighbridgeSlip } from '@components/inventory/inward/PrintableWeighbridgeSlip'
import type { SavedWeighbridgeRecord } from '@components/inventory/inward/types'
import { dispatchDeleteMessage } from '@lib/dispatchDelete'
import { savedPlace, slipFromEntry } from '@lib/inwardSlip'
import { NOT_AVAILABLE } from '@lib/payables'
import { transporterText } from '@lib/transporterText'
import { ErrorState } from '@components/ui/ErrorState'
import type { DispatchEntry, InventoryTransaction } from '@types'

type InwardSortKey = 'date' | 'lorry' | 'supplier' | 'grade' | 'inWeight' | 'godown' | 'billNo'
type DispatchSortKey = 'date' | 'grade' | 'lorry' | 'weight' | 'customer' | 'billNo' | 'transporter'

function getFirstDayOfMonthIST(): string {
  return `${getISTTodayDateString().slice(0, 7)}-01`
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

function SortHeader<K extends string>({ label, sortKey, activeKey, dir, onSort, align = 'left' }: {
  label: string
  sortKey: K
  activeKey: K
  dir: 'asc' | 'desc'
  onSort: (k: K) => void
  align?: 'left' | 'right'
}) {
  const now: SortDir = activeKey === sortKey && dir
  return (
    <th aria-sort={ariaSort(now)} className={cn(look.th, align === 'right' && 'text-right')}>
      <SortButton dir={now} onClick={() => onSort(sortKey)}>{label}</SortButton>
    </th>
  )
}

/** Cancelled comes first: a cancelled entry is never shown as anything else. */
function inwardStatus(r: InventoryTransaction): StatusLook {
  if (r.status !== 'cancelled' && r.vehicle_out_id) return { tone: 'done', word: 'Transferred' }
  return INWARD_STATUS[r.status]
}

export function InventoryHub() {
  const { user } = useAuth()
  const todayIST = useMemo(() => getISTTodayDateString(), [])

  // RBAC permissions check
  // Operators and viewers never see rates; only roles that enter weights get the entry buttons.
  const seesBills = canSeeMoney(user?.role)
  const canEnter = canEnterWeights(user?.role)
  // Same rules as the database: weighments and dispatches are deleted by admin and manager.
  const canDeleteWeights = ['admin', 'manager'].includes((user?.role || '').toLowerCase())

  // Sort state for Inward & Dispatch tabs (default: newest date / created order first)
  const [inwardSort, setInwardSort] = useState<{ key: InwardSortKey; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'desc' })
  const [dispatchSort, setDispatchSort] = useState<{ key: DispatchSortKey; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'desc' })

  const toggleInwardSort = (key: InwardSortKey) =>
    setInwardSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'date' || key === 'inWeight' ? 'desc' : 'asc' }
    )
  const toggleDispatchSort = (key: DispatchSortKey) =>
    setDispatchSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'date' || key === 'weight' ? 'desc' : 'asc' }
    )

  // Tab State: 1 = Inward, 2 = Dispatch
  const [searchParams, setSearchParams] = useSearchParams()
  const tabFromUrl = searchParams.get('tab')
  const activeTab: 1 | 2 = tabFromUrl === 'dispatch' ? 2 : 1
  const setActiveTab = (t: 1 | 2) => setSearchParams({ tab: t === 2 ? 'dispatch' : 'inward' }, { replace: true })

  // The Billing tab is now the Bills page. Its old address still works; a role without bills gets Inward, as before.
  const oldBillsLink = tabFromUrl === 'bills'
  useEffect(() => {
    if (oldBillsLink && !seesBills) setSearchParams({ tab: 'inward' }, { replace: true })
  }, [oldBillsLink, seesBills, setSearchParams])

  // Filters State
  const [dateFrom, setDateFrom] = useState<string>(getFirstDayOfMonthIST())
  const [dateTo, setDateTo] = useState<string>(todayIST)
  const [searchQuery, setSearchQuery] = useState<string>('')

  // Modals state
  const [slipModalOpen, setSlipModalOpen] = useState(false)
  const [selectedSlipRecord, setSelectedSlipRecord] = useState<SavedWeighbridgeRecord | null>(null)

  const [gatePassModalOpen, setGatePassModalOpen] = useState(false)
  const [selectedGatePass, setSelectedGatePass] = useState<DispatchGatePassItem | null>(null)


  // Data Hooks
  const { transactions: inwardTransactions, isLoading: isInwardLoading, loadError: inwardLoadError, refetch: refetchInward, deleteTransaction } = useInventory()
  const { dispatches, isLoading: isDispatchLoading, loadError: dispatchLoadError, refetch: refetchDispatch, deleteDispatch } = useDispatch()

  // Delete (with a confirm box). Hidden unless the role may delete, as the database also enforces.
  const [pendingDelete, setPendingDelete] = useState<{ kind: 'inward' | 'dispatch'; id: string; label: string; message?: string } | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return
    setIsDeleting(true)
    try {
      if (pendingDelete.kind === 'inward') await deleteTransaction(pendingDelete.id)
      else await deleteDispatch(pendingDelete.id)
      setPendingDelete(null)
    } catch {
      // The hooks already show their own error.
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
      className={iconButton('hover:bg-red-50 hover:text-red-700')}
    >
      <Trash2 className="h-4 w-4" aria-hidden="true" />
    </button>
  )

  // Reset Filters
  // =========================================================================
  // 1. FILTERED INWARDS DATA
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

    const withPlace = rows.map((r) => ({ ...r, assignedBay: savedPlace(r) }))

    const factor = inwardSort.dir === 'asc' ? 1 : -1
    return [...withPlace].sort((a, b) => {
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
          cmp = cmpStrings(String(a.assignedBay), String(b.assignedBay))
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

  // Live Count Badges
  const inwardCount = filteredInwards.length
  const dispatchCount = filteredDispatches.length

  // Export CSV Handler (respects active filters, active sort, and strict rate isolation)
  const handleExportActiveTab = () => {
    if (activeTab === 1) {
      const rows = filteredInwards.map((r) => ({
        date: formatISTDate(r.transaction_date),
        lorry_no: r.lorry_number || r.vehicle_in_id || '—',
        supplier: r.parties?.party_name || NOT_AVAILABLE,
        grade: r.qualities?.quality_name || NOT_AVAILABLE,
        net_mt: Number(r.inward_weight || 0).toFixed(3),
        godown: r.assignedBay,
        bill_no: r.bill_number || '—',
        status: inwardStatus(r).word,
      }))
      exportToCSV(rows, `Inward_Sheet_${todayIST}`, [
        { key: 'date', label: 'Date' },
        { key: 'lorry_no', label: 'Lorry no.' },
        { key: 'supplier', label: 'Supplier' },
        { key: 'grade', label: 'Grade' },
        { key: 'net_mt', label: 'Net (MT)' },
        { key: 'godown', label: 'Godown' },
        { key: 'bill_no', label: 'Bill no.' },
        { key: 'status', label: 'Status' },
      ])
    } else if (activeTab === 2) {
      const rows = filteredDispatches.map((d) => ({
        date: formatISTDate(d.dispatch_date),
        lorry_no: d.lorry_number,
        customer: d.parties?.party_name || NOT_AVAILABLE,
        grade: d.qualities?.quality_name || NOT_AVAILABLE,
        weight_mt: Number(d.bill_weight || 0).toFixed(3),
        transporter: transporterText(d),
        bill_no: d.dispatch_bill_number || '—',
        status: DISPATCH_STATUS[d.status].word,
      }))
      exportToCSV(rows, `Dispatch_Sheet_${todayIST}`, [
        { key: 'date', label: 'Date' },
        { key: 'lorry_no', label: 'Lorry no.' },
        { key: 'customer', label: 'Customer' },
        { key: 'grade', label: 'Grade' },
        { key: 'weight_mt', label: 'Weight (MT)' },
        { key: 'transporter', label: 'Transporter' },
        { key: 'bill_no', label: 'Bill no.' },
        { key: 'status', label: 'Status' },
      ])
    }
  }

  // Open Inward Slip Modal
  const handleOpenSlip = (txn: InventoryTransaction) => {
    setSelectedSlipRecord(slipFromEntry(txn))
    setSlipModalOpen(true)
  }

  // Open Gate Pass Modal
  const handleOpenGatePass = (disp: DispatchEntry) => {
    setSelectedGatePass({
      id: disp.id,
      dispatch_date: disp.dispatch_date,
      quality_name: disp.qualities?.quality_name || NOT_AVAILABLE,
      lorry_no: disp.lorry_number,
      bill_wt_mt: Number(disp.bill_weight || 0),
      party_name: disp.parties?.party_name || NOT_AVAILABLE,
      bill_no: disp.dispatch_bill_number || NOT_AVAILABLE,
      transporter_name: transporterText(disp),
      cancelled: disp.status === 'cancelled',
    })
    setGatePassModalOpen(true)
  }

  if (oldBillsLink && seesBills) return <Navigate to="/bills" replace />

  return (
    <div className="space-y-4">
      <PageHeader
        title="Operations"
        subtitle="Lorries in and out for the dates you pick."
        actions={
          <>
            <button
              type="button"
              onClick={handleExportActiveTab}
              disabled={!!(activeTab === 1 ? inwardLoadError : dispatchLoadError)}
              className={button()}
            >
              Export CSV
            </button>
            {canEnter && (activeTab === 1
              ? <Link to="/inventory/add" className={button('main')}>Add inward</Link>
              : <Link to="/dispatch/add" className={button('main')}>Add dispatch</Link>)}
          </>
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
        <SearchBox placeholder="Search lorry no., supplier, grade or bill no." value={searchQuery} onChange={setSearchQuery} className="sm:w-96" />
      </div>

      <Tabs
        label="Operations"
        active={activeTab === 1 ? 'inward' : 'dispatch'}
        onChange={(id) => setActiveTab(id === 'dispatch' ? 2 : 1)}
        tabs={[
          { id: 'inward', label: isInwardLoading || inwardLoadError ? 'Inward' : `Inward (${inwardCount})` },
          { id: 'dispatch', label: isDispatchLoading || dispatchLoadError ? 'Dispatch' : `Dispatch (${dispatchCount})` },
        ]}
      />

      {/* 4. TAB CONTENTS */}

      {/* =========================================================================
          TAB 1: INWARD SHEET
      ========================================================================= */}
      {activeTab === 1 && inwardLoadError && <ErrorState title="Could not load the inward entries" error={inwardLoadError} onRetry={refetchInward} />}
      {activeTab === 1 && !inwardLoadError && (
        <div className={cn(card, 'overflow-hidden')}>
          <div className={look.scroll}>
            <table className={cn(look.root, look.cards, 'md:[&_td]:px-2 md:[&_th]:px-2')}>
              <thead className={look.head}>
                <tr>
                  <SortHeader label="Date" sortKey="date" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} />
                  <SortHeader label="Lorry no." sortKey="lorry" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} />
                  <th aria-sort={ariaSort((inwardSort.key === 'supplier' || inwardSort.key === 'billNo') && inwardSort.dir)} className={look.th}>
                    <span className="inline-flex items-center gap-3">
                      <SortButton dir={inwardSort.key === 'supplier' && inwardSort.dir} onClick={() => toggleInwardSort('supplier')}>Supplier</SortButton>
                      <SortButton dir={inwardSort.key === 'billNo' && inwardSort.dir} onClick={() => toggleInwardSort('billNo')}>Bill no.</SortButton>
                    </span>
                  </th>
                  <SortHeader label="Grade" sortKey="grade" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} />
                  <SortHeader label="Net (MT)" sortKey="inWeight" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} align="right" />
                  <SortHeader label="Godown" sortKey="godown" activeKey={inwardSort.key} dir={inwardSort.dir} onSort={toggleInwardSort} />
                  <th className={look.th}>Status</th>
                  <th className={cn(look.th, look.pinned, 'bg-slate-50 pr-4 text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isInwardLoading ? (
                  <tr><td colSpan={8}><LoadingState /></td></tr>
                ) : filteredInwards.length === 0 ? (
                  <tr>
                    <td colSpan={8}>
                      <p className="w-full px-4 py-10 text-center text-sm text-slate-600">
                      <span className="mr-3">No inward entries.</span>
                      {canEnter && (
                        <Link to="/inventory/add" className="font-medium text-primary hover:underline">
                          Add inward
                        </Link>
                      )}
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredInwards.map((row) => (
                    <tr key={row.id} className={look.row}>
                      <td data-label="Date" className={cn(look.td, 'whitespace-nowrap tabular-nums')}>
                        {formatISTDate(row.transaction_date)}
                      </td>
                      <td data-label="Lorry no." className={cn(look.td, 'whitespace-nowrap font-id')}>
                        {row.lorry_number || row.vehicle_in_id || '—'}
                      </td>
                      <td className={cn(look.td, 'card-title')}>
                        <span className="block font-medium md:max-w-[240px] md:truncate" title={row.parties?.party_name || NOT_AVAILABLE}>{row.parties?.party_name || NOT_AVAILABLE}</span>
                        <span className="block font-id text-[13px] font-normal text-slate-600">{row.bill_number || '—'}</span>
                      </td>
                      <td data-label="Grade" className={look.td}>
                        {row.qualities?.quality_name || NOT_AVAILABLE}
                      </td>
                      <td data-label="Net (MT)" className={cn(look.td, look.number, 'font-medium')}>
                        {Number(row.inward_weight || 0).toFixed(3)}
                      </td>
                      <td data-label="Godown" className={look.td}>
                        {row.assignedBay}
                      </td>
                      <td data-label="Status" className={look.td}>
                        <Badge tone={inwardStatus(row).tone}>{inwardStatus(row).word}</Badge>
                      </td>
                      <td className={cn(look.td, look.pinned, 'card-actions bg-white pr-4 text-right group-hover:bg-slate-50')}>
                        <span className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenSlip(row)}
                          className={button('outline', 'px-3')}
                        >
                          View slip
                        </button>
                        {canDeleteWeights && deleteBtn(() => setPendingDelete({ kind: 'inward', id: row.id, label: `the inward entry ${row.lorry_number || ''}`.trim() + ` (${Number(row.inward_weight || 0).toFixed(3)} MT). Stock is reduced by that weight` }), 'inward entry')}
                        </span>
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
      {activeTab === 2 && dispatchLoadError && <ErrorState title="Could not load the dispatches" error={dispatchLoadError} onRetry={refetchDispatch} />}
      {activeTab === 2 && !dispatchLoadError && (
        <div className={cn(card, 'overflow-hidden')}>
          <div className={look.scroll}>
            <table className={cn(look.root, look.cards, 'md:[&_td]:px-2 md:[&_th]:px-2')}>
              <thead className={look.head}>
                <tr>
                  <SortHeader label="Date" sortKey="date" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} />
                  <SortHeader label="Lorry no." sortKey="lorry" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} />
                  <th aria-sort={ariaSort((dispatchSort.key === 'customer' || dispatchSort.key === 'billNo') && dispatchSort.dir)} className={look.th}>
                    <span className="inline-flex items-center gap-3">
                      <SortButton dir={dispatchSort.key === 'customer' && dispatchSort.dir} onClick={() => toggleDispatchSort('customer')}>Customer</SortButton>
                      <SortButton dir={dispatchSort.key === 'billNo' && dispatchSort.dir} onClick={() => toggleDispatchSort('billNo')}>Bill no.</SortButton>
                    </span>
                  </th>
                  <SortHeader label="Grade" sortKey="grade" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} />
                  <SortHeader label="Weight (MT)" sortKey="weight" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} align="right" />
                  <SortHeader label="Transporter" sortKey="transporter" activeKey={dispatchSort.key} dir={dispatchSort.dir} onSort={toggleDispatchSort} />
                  <th className={look.th}>Status</th>
                  <th className={cn(look.th, look.pinned, 'bg-slate-50 pr-4 text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isDispatchLoading ? (
                  <tr><td colSpan={8}><LoadingState /></td></tr>
                ) : filteredDispatches.length === 0 ? (
                  <tr>
                    <td colSpan={8}>
                      <p className="w-full px-4 py-10 text-center text-sm text-slate-600">
                      <span className="mr-3">No dispatches.</span>
                      {canEnter && (
                        <Link to="/dispatch/add" className="font-medium text-primary hover:underline">
                          Add dispatch
                        </Link>
                      )}
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredDispatches.map((disp) => (
                    <tr key={disp.id} className={look.row}>
                      <td data-label="Date" className={cn(look.td, 'whitespace-nowrap tabular-nums')}>
                        {formatISTDate(disp.dispatch_date)}
                      </td>
                      <td data-label="Lorry no." className={cn(look.td, 'whitespace-nowrap font-id')}>
                        {disp.lorry_number}
                      </td>
                      <td className={cn(look.td, 'card-title')}>
                        <span className="block font-medium md:max-w-[240px] md:truncate" title={disp.parties?.party_name || NOT_AVAILABLE}>{disp.parties?.party_name || NOT_AVAILABLE}</span>
                        <span className="block font-id text-[13px] font-normal text-slate-600">{disp.dispatch_bill_number || '—'}</span>
                      </td>
                      <td data-label="Grade" className={look.td}>
                        {disp.qualities?.quality_name || NOT_AVAILABLE}
                      </td>
                      <td data-label="Weight (MT)" className={cn(look.td, look.number, 'font-medium')}>
                        {Number(disp.bill_weight || 0).toFixed(3)}
                      </td>
                      <td data-label="Transporter" className={look.td}>
                        {transporterText(disp)}
                      </td>
                      <td data-label="Status" className={look.td}>
                        <Badge tone={DISPATCH_STATUS[disp.status].tone}>{DISPATCH_STATUS[disp.status].word}</Badge>
                      </td>
                      <td className={cn(look.td, look.pinned, 'card-actions bg-white pr-4 text-right group-hover:bg-slate-50')}>
                        <span className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenGatePass(disp)}
                          className={button('outline', 'px-3')}
                        >
                          Print slip
                        </button>
                        {canDeleteWeights && deleteBtn(() => setPendingDelete({ kind: 'dispatch', id: disp.id, label: `the dispatch ${disp.lorry_number || ''}`.trim(), message: dispatchDeleteMessage(disp.status, disp.bill_weight) }), 'dispatch')}
                        </span>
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
          MODALS
      ========================================================================= */}

      <ConfirmDialog
        open={pendingDelete !== null}
        danger
        busy={isDeleting}
        title={pendingDelete?.message ? `Delete ${pendingDelete.label}?` : 'Delete this record?'}
        message={pendingDelete?.message ?? `This permanently deletes ${pendingDelete?.label ?? ''}. It cannot be undone.`}
        confirmLabel="Delete"
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDelete(null)}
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

