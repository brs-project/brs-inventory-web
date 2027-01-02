import { useState, useMemo, useEffect, useCallback } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import { Download, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@components/ui/PageHeader'
import { RowMenu, type RowMenuItem } from '@components/ui/RowMenu'
import { StatusDot } from '@components/ui/StatusDot'
import { button, card } from '@components/ui/styles'
import { MasterDataTable } from '@components/master/MasterDataTable'
import { TransportFormModal } from '@components/master/TransportFormModal'
import { DeleteConfirmDialog } from '@components/master/DeleteConfirmDialog'
import {
  fetchTransports,
  createTransport,
  updateTransport,
  deleteTransport,
  toggleTransportStatus,
  type TransportWithParty,
  type CreateTransportInput,
} from '@/services/transportService'
import { useAuth } from '@hooks/useAuth'
import { getISTTodayDateString } from '@lib/dateUtils'
import { exportToCSV } from '@lib/exportCSV'
import { fleetExport } from '@lib/fleetExport'
import { NOT_AVAILABLE } from '@lib/payables'
import { canSeeMoney, canWriteMasterData } from '@lib/permissions'
import { formatCurrency } from '@lib/billCalculations'

const NONE = <span className="text-slate-600">—</span>

export function Transports() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const canEditTransports = canWriteMasterData(user?.role)
  const showCharges = canSeeMoney(user?.role)

  const [transports, setTransports] = useState<TransportWithParty[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')

  const [formModalOpen, setFormModalOpen] = useState(false)
  const [editingTransport, setEditingTransport] = useState<TransportWithParty | null>(null)

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deletingTransport, setDeletingTransport] = useState<TransportWithParty | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  // Fetch transport fleet from public.transports
  const loadTransports = useCallback(async () => {
    setIsLoading(true)
    setLoadFailed(false)
    try {
      const data = await fetchTransports()
      setTransports(data)
    } catch (err: any) {
      console.error('Failed to load transports:', err)
      setTransports([]) // an old list would look current
      setLoadFailed(true)
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    loadTransports()
  }, [loadTransports])

  // Filtered dataset
  const filteredData = useMemo(() => {
    return transports.filter((t) => {
      // Status filtering
      if (statusFilter === 'active' && !t.is_active) return false
      if (statusFilter === 'inactive' && t.is_active) return false

      // Text search
      if (!searchQuery.trim()) return true
      const q = searchQuery.toLowerCase().trim()
      const vehicleNum = (t.vehicle_number || '').toLowerCase()
      const transporter = (t.transporter_name || t.parties?.name || '').toLowerCase()
      const driver = (t.driver_name || '').toLowerCase()
      const phone = (t.driver_phone || '').toLowerCase()
      const route = (t.default_route || '').toLowerCase()
      const material = (t.material_type || '').toLowerCase()

      return (
        vehicleNum.includes(q) ||
        transporter.includes(q) ||
        driver.includes(q) ||
        phone.includes(q) ||
        route.includes(q) ||
        material.includes(q)
      )
    })
  }, [transports, statusFilter, searchQuery])

  // Fleet Statistics
  const stats = useMemo(() => {
    const total = transports.length
    const active = transports.filter((t) => t.is_active).length
    const inactive = total - active
    const uniqueTransporters = new Set(
      transports.map((t) => t.transporter_name || t.parties?.name).filter(Boolean)
    ).size

    return { total, active, inactive, uniqueTransporters }
  }, [transports])

  // Handlers
  const handleOpenCreate = () => {
    setEditingTransport(null)
    setFormModalOpen(true)
  }

  const handleOpenEdit = useCallback((transport: TransportWithParty) => {
    setEditingTransport(transport)
    setFormModalOpen(true)
  }, [])

  const handleSaveTransport = async (payload: CreateTransportInput) => {
    try {
      if (editingTransport) {
        await updateTransport(editingTransport.id, payload)
        toast.success('Transport ' + payload.vehicle_number + ' updated successfully')
      } else {
        await createTransport(payload)
        toast.success('Transport ' + payload.vehicle_number + ' added to fleet')
      }
      await loadTransports()
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save transport vehicle')
      throw err
    }
  }

  const handleToggleStatus = useCallback(
    async (transport: TransportWithParty) => {
      const nextStatus = !transport.is_active
      try {
        await toggleTransportStatus(transport.id, nextStatus)
        toast.success(
          'Vehicle ' + transport.vehicle_number + ' ' + (nextStatus ? 'activated' : 'deactivated')
        )
        await loadTransports()
      } catch (err: any) {
        toast.error(err?.message || 'Failed to update vehicle status')
      }
    },
    [loadTransports]
  )

  const handleOpenDelete = useCallback((transport: TransportWithParty) => {
    setDeletingTransport(transport)
    setDeleteDialogOpen(true)
  }, [])

  const handleConfirmDelete = async () => {
    if (!deletingTransport) return
    setIsDeleting(true)
    try {
      await deleteTransport(deletingTransport.id)
      toast.success('Transport ' + deletingTransport.vehicle_number + ' permanently removed')
      setDeleteDialogOpen(false)
      setDeletingTransport(null)
      await loadTransports()
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete transport vehicle')
    } finally {
      setIsDeleting(false)
    }
  }

  const handleExportCSV = () => {
    if (transports.length === 0) {
      toast.error('No transport records to export')
      return
    }

    const [head, ...lines] = fleetExport(filteredData, showCharges)
    const headers = head.map((label, i) => ({ key: String(i), label: String(label) }))
    exportToCSV(lines.map((cells) => Object.fromEntries(cells.map((c, i) => [String(i), c]))), `transports_fleet_${getISTTodayDateString()}`, headers)
  }

  // TanStack Columns Configuration
  const columns = useMemo<ColumnDef<TransportWithParty>[]>(
    () => ([
      {
        accessorKey: 'vehicle_number',
        header: 'Vehicle No',
        meta: { title: true },
        cell: ({ row }) => <span className="whitespace-nowrap font-id font-medium">{row.original.vehicle_number}</span>,
      },
      {
        accessorKey: 'transporter_name',
        header: 'Transporter Name',
        cell: ({ row }) => {
          const name = row.original.transporter_name || row.original.parties?.name || 'Self / Own Fleet'
          const code = row.original.parties?.code
          return (
            <span className="block max-w-[190px] truncate" title={name}>
              {name}
              {code && <span className="ml-1.5 font-id text-[13px] text-slate-600">{code}</span>}
            </span>
          )
        },
      },
      {
        id: 'driver_contact',
        header: 'Driver & Contact',
        cell: ({ row }) => {
          const { driver_name: name, driver_phone: phone } = row.original
          if (!name && !phone) return NONE
          return (
            <span className="block">
              {name && <span className="block max-w-[180px] truncate" title={name}>{name}</span>}
              {phone && <a href={'tel:' + phone} className="block whitespace-nowrap text-[13px] tabular-nums text-slate-600 underline-offset-2 hover:underline">{phone}</a>}
            </span>
          )
        },
      },
      {
        id: 'freight_rate',
        header: 'Freight Rate (₹/MT or Fixed ₹)',
        meta: { align: 'right' },
        cell: ({ row }) => {
          const ratePerMt = Number(row.original.default_freight_rate_per_mt ?? 0)
          const fixedCharge = Number(row.original.fixed_trip_charge ?? 0)
          if (ratePerMt === 0 && fixedCharge === 0) return NONE
          return (
            <span className="block">
              {ratePerMt > 0 && <span className="block">{formatCurrency(ratePerMt)}/MT</span>}
              {fixedCharge > 0 && <span className="block">{formatCurrency(fixedCharge)} Fix</span>}
            </span>
          )
        },
      },
      {
        accessorKey: 'default_tare_weight_mt',
        header: 'Tare Wt (MT)',
        meta: { align: 'right' },
        cell: ({ row }) => {
          const tare = Number(row.original.default_tare_weight_mt ?? 0)
          return tare > 0 ? tare.toFixed(3) : <span className="text-slate-600">{NOT_AVAILABLE}</span>
        },
      },
      {
        accessorKey: 'default_route',
        header: 'Route',
        cell: ({ row }) => {
          const route = row.original.default_route
          return route ? <span className="block max-w-[180px] truncate" title={route}>{route}</span> : NONE
        },
      },
      {
        accessorKey: 'material_type',
        header: 'Material',
        cell: ({ row }) => {
          const material = row.original.material_type
          return material ? <span className="block max-w-[140px] truncate" title={material}>{material}</span> : NONE
        },
      },
      {
        accessorKey: 'is_active',
        header: 'Status',
        cell: ({ row }) => <StatusDot active={row.original.is_active} />,
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original
          const items: RowMenuItem[] = [{ label: canEditTransports ? 'Edit' : 'View', onClick: () => handleOpenEdit(item) }]
          if (canEditTransports) items.push({ label: item.is_active ? 'Mark inactive' : 'Mark active', onClick: () => void handleToggleStatus(item) })
          if (isAdmin) items.push({ label: 'Delete', danger: true, onClick: () => handleOpenDelete(item) })
          return (
            <div className="flex justify-end">
              <RowMenu items={items} label={`Actions for ${item.vehicle_number}`} />
            </div>
          )
        },
      },
    ] as ColumnDef<TransportWithParty>[]).filter((c) => showCharges || c.id !== 'freight_rate'),
    [isAdmin, canEditTransports, showCharges, handleOpenEdit, handleToggleStatus, handleOpenDelete]
  )

  /** Nothing to count until the list has arrived. */
  const noCount = loadFailed || (isLoading && transports.length === 0)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Transports &amp; Logistics Master"
        subtitle={`Lorries, transporters, drivers, tare weights${showCharges ? ' and freight charges' : ''}.`}
        actions={!loadFailed && (
          <>
            <button type="button" onClick={handleExportCSV} className={button()}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Export CSV
            </button>
            {canEditTransports && (
              <button type="button" onClick={handleOpenCreate} className={button('main')}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Transport
              </button>
            )}
          </>
        )}
      />

      {!noCount && (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {([['Total Fleet', stats.total], ['Active in Trips', stats.active], ['Suspended / Inactive', stats.inactive], ['Transporters', stats.uniqueTransporters]] as const).map(([label, count]) => (
            <div key={label} className={`${card} px-4 py-3`}>
              <dt className="text-sm text-slate-600">{label}</dt>
              <dd className="text-xl font-semibold tabular-nums text-slate-900">{count}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* Modern Data Table */}
      <MasterDataTable
        columns={columns}
        data={filteredData}
        isLoading={isLoading}
        loadError={loadFailed ? 'The transports could not be loaded. Check the connection.' : undefined}
        onRetry={() => void loadTransports()}
        searchPlaceholder="Search lorry, transporter, driver, phone, route"
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        statusCounts={noCount ? undefined : {
          all: stats.total,
          active: stats.active,
          inactive: stats.inactive,
        }}
        emptyTitle="No transport vehicles found"
        emptyDescription="There are no registered transport vehicles matching your criteria. Add a vehicle to begin tracking logistics movements."
      />

      {/* Add / Edit Modal */}
      <TransportFormModal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        transport={editingTransport}
        onSave={handleSaveTransport}
        readOnly={!canEditTransports}
        showCharges={showCharges}
      />

      {/* Delete Confirmation */}
      <DeleteConfirmDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={handleConfirmDelete}
        itemName={deletingTransport?.vehicle_number || 'Transport Vehicle'}
        isDeleting={isDeleting}
      />
    </div>
  )
}

export { Transports as Vehicles }
export default Transports
