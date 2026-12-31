import { useState, useMemo, useEffect } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import type { ColumnDef } from '@tanstack/react-table'
import { toast } from 'sonner'
import { PageHeader } from '@components/ui/PageHeader'
import { StatusDot } from '@components/ui/StatusDot'
import { RowMenu, type RowMenuItem } from '@components/ui/RowMenu'
import { AddGradeRow } from '@components/master/AddGradeRow'
import { MasterDataTable } from '@components/master/MasterDataTable'
import { PartyModal } from '@components/master/PartyModal'
import { TransporterModal } from '@components/master/TransporterModal'
import { GradeModal } from '@components/master/GradeModal'
import { DeleteConfirmDialog } from '@components/master/DeleteConfirmDialog'
import { useParties, useTransporters, useQualities } from '@hooks/useMasterData'
import { useAuth } from '@hooks/useAuth'
import { cn } from '@lib/utils'
import { canSeeMoney } from '@lib/permissions'
import type { Transporter } from '@types'
import type { PartyModel } from '@/services/partiesService'
import type { QualityGradeWithStock } from '@/services/gradesService'
import type { CreateTransporterInput } from '@/services/transporterService'

export type MasterTab = 'parties' | 'transporters' | 'grades'

export interface MasterHubProps {
  initialTab?: MasterTab
  defaultTab?: MasterTab
}

export function MasterHub({ initialTab, defaultTab }: MasterHubProps) {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  // Admin and manager add and edit master data. Everyone else views.
  const canEditMaster = user?.role === 'admin' || user?.role === 'manager'
  const [searchParams, setSearchParams] = useSearchParams()

  // Determine initial tab: URL query param -> initialTab/defaultTab prop -> 'parties'
  const tabFromUrl = searchParams.get('tab') as MasterTab | null
  const startingTab: MasterTab =
    (tabFromUrl && ['parties', 'transporters', 'grades'].includes(tabFromUrl) ? tabFromUrl : null) ||
    initialTab ||
    defaultTab ||
    'parties'

  const [activeTab, setActiveTab] = useState<MasterTab>(startingTab)

  // Sync activeTab with URL search params when user navigates (e.g. back/forward button or external change)
  useEffect(() => {
    const qTab = searchParams.get('tab') as MasterTab | null
    if (qTab && ['parties', 'transporters', 'grades'].includes(qTab)) {
      setActiveTab(qTab)
    }
  }, [searchParams])

  // Single-Click Instant State Switch:
  // Synchronously updates local state on the very first click, then syncs URL search params
  const handleTabChange = (tab: MasterTab) => {
    setActiveTab(tab)
    setSearchParams({ tab }, { replace: true })
  }

  // =========================================================================
  // 1. DATA HOOKS
  // =========================================================================
  const {
    parties,
    stats: _partyStats,
    isLoading: loadingParties,
    loadFailed: partiesFailed,
    refetch: reloadParties,
    createParty,
    updateParty,
    deleteParty,
    togglePartyStatus,
    getNextPartyCode,
  } = useParties()

  const {
    transporters,
    stats: transporterStats,
    isLoading: loadingTransporters,
    loadFailed: transportersFailed,
    refresh: reloadTransporters,
    createTransporter,
    updateTransporter,
    deleteTransporter,
    toggleTransporterStatus,
  } = useTransporters()

  const {
    qualities,
    stats: qualityStats,
    isLoading: loadingQualities,
    loadFailed: gradesFailed,
    refetch: reloadGrades,
    createQuality,
    updateQuality,
    deleteQuality,
    toggleQualityStatus,
    getNextQualityCode,
  } = useQualities(true)

  // Nothing to count until the list has arrived
  const noPartyCount = partiesFailed || (loadingParties && parties.length === 0)
  const noTransporterCount = transportersFailed || (loadingTransporters && transporters.length === 0)
  const noGradeCount = gradesFailed || (loadingQualities && qualities.length === 0)

  // =========================================================================
  // 2. MODAL & DIALOG STATES (STRICT SEPARATION)
  // =========================================================================
  // Party Modal
  const [partyModalOpen, setPartyModalOpen] = useState(false)
  const [editingParty, setEditingParty] = useState<PartyModel | null>(null)

  // Transporter Modal
  const [transporterModalOpen, setTransporterModalOpen] = useState(false)
  const [editingTransporter, setEditingTransporter] = useState<Transporter | null>(null)

  // Quality Grade Modal
  const [gradeModalOpen, setGradeModalOpen] = useState(false)
  const [editingGrade, setEditingGrade] = useState<QualityGradeWithStock | null>(null)

  // Delete Dialog
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [deletingItem, setDeletingItem] = useState<{
    id: string
    name: string
    type: 'party' | 'transporter' | 'grade'
  } | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  // Status Filter & Search Query per Tab
  const searchFromUrl = searchParams.get('search') ?? ''
  const [searchQuery, setSearchQuery] = useState(searchFromUrl)
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')

  // A tab starts with the search given in the address (from the search box), else empty
  useEffect(() => {
    setSearchQuery(searchFromUrl)
    setStatusFilter('all')
  }, [activeTab, searchFromUrl])

  // =========================================================================
  // 3. TAB 1: PARTIES LOGIC & COLUMNS
  // =========================================================================
  // Filter out pure transporters from parties table to maintain strict trading accounts isolation
  const tradingPartyStats = useMemo(() => {
    const trading = parties.filter((p) => {
      const types = p.types || []
      return types.includes('BUYER') || types.includes('SELLER') || types.length === 0
    })
    return {
      total: trading.length,
      active: trading.filter((p) => p.is_active).length,
      inactive: trading.filter((p) => !p.is_active).length,
    }
  }, [parties])

  const filteredParties = useMemo(() => {
    return parties.filter((p) => {
      // Exclude parties that are ONLY transporters (if any remain)
      const types = p.types || []
      const isTradingParty = types.includes('BUYER') || types.includes('SELLER') || types.length === 0
      if (!isTradingParty) return false

      if (statusFilter === 'active' && !p.is_active) return false
      if (statusFilter === 'inactive' && p.is_active) return false

      if (!searchQuery.trim()) return true
      const q = searchQuery.toLowerCase().trim()
      const code = (p.party_code || p.code || '').toLowerCase()
      const name = (p.party_name || p.name || '').toLowerCase()
      const gstin = (p.gst_number || p.gstin || '').toLowerCase()
      const contact = (p.contact_person || p.contactPerson || '').toLowerCase()
      const phone = (p.phone || '').toLowerCase()
      const city = (p.city || '').toLowerCase()

      return (
        code.includes(q) ||
        name.includes(q) ||
        gstin.includes(q) ||
        contact.includes(q) ||
        phone.includes(q) ||
        city.includes(q)
      )
    })
  }, [parties, statusFilter, searchQuery])

  const partyColumns = useMemo<ColumnDef<PartyModel>[]>(
    () => {
      const dash = <span className="text-zinc-400">—</span>
      return [
        {
          accessorKey: 'party_code',
          header: 'Code',
          cell: ({ row }) => (
            <span className="font-id text-sm text-zinc-700">{row.original.party_code || row.original.code}</span>
          ),
        },
        {
          accessorKey: 'party_name',
          header: 'Party',
          cell: ({ row }) => {
            const name = row.original.party_name || row.original.name
            return (
              <span className="block max-w-[260px] truncate text-sm font-medium text-zinc-900" title={name}>
                {name}
              </span>
            )
          },
        },
        {
          id: 'types',
          header: 'Type',
          cell: ({ row }) => {
            const types = row.original.types || ['BUYER']
            const label = [types.includes('BUYER') && 'Buyer', types.includes('SELLER') && 'Seller']
              .filter(Boolean)
              .join(' / ')
            return <span className="text-sm text-zinc-700">{label || '—'}</span>
          },
        },
        {
          accessorKey: 'gstin',
          header: 'GSTIN',
          cell: ({ row }) => {
            const gst = row.original.gst_number || row.original.gstin
            return gst ? <span className="font-id text-sm text-zinc-700">{gst}</span> : dash
          },
        },
        {
          id: 'contact',
          header: 'Contact',
          enableSorting: false,
          cell: ({ row }) => {
            const contact = row.original.contact_person || row.original.contactPerson
            return contact ? (
              <span className="block max-w-[160px] truncate text-sm text-zinc-700" title={contact}>
                {contact}
              </span>
            ) : (
              dash
            )
          },
        },
        {
          accessorKey: 'phone',
          header: 'Phone',
          enableSorting: false,
          cell: ({ row }) => {
            const phone = row.original.phone
            if (!phone) return dash
            const shown = /^\d{10}$/.test(phone) ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone
            return (
              <a href={'tel:' + phone} className="text-sm tabular-nums whitespace-nowrap text-zinc-700 hover:underline underline-offset-2">
                {shown}
              </a>
            )
          },
        },
        {
          id: 'city',
          header: 'City',
          accessorFn: (p) => p.city || '',
          cell: ({ row }) => (row.original.city ? <span className="text-sm text-zinc-700">{row.original.city}</span> : dash),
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
            const name = item.party_name || item.name
            const items: RowMenuItem[] = []
            if (canEditMaster) {
              items.push({
                label: 'Edit',
                onClick: () => {
                  setEditingParty(item)
                  setPartyModalOpen(true)
                },
              })
              items.push({
                label: item.is_active ? 'Mark inactive' : 'Mark active',
                onClick: () => togglePartyStatus(item.id),
              })
            }
            if (isAdmin) {
              items.push({
                label: 'Delete',
                danger: true,
                onClick: () => {
                  setDeletingItem({ id: item.id, name, type: 'party' })
                  setDeleteDialogOpen(true)
                },
              })
            }
            return (
              <div className="flex justify-end">
                <RowMenu items={items} label={`Actions for ${name}`} />
              </div>
            )
          },
        },
      ]
    },
    [isAdmin, canEditMaster, togglePartyStatus]
  )

  // =========================================================================
  // 4. TAB 2: TRANSPORTERS LOGIC & COLUMNS
  // =========================================================================
  const filteredTransporters = useMemo(() => {
    return transporters.filter((t) => {
      if (statusFilter === 'active' && !t.is_active) return false
      if (statusFilter === 'inactive' && t.is_active) return false

      if (!searchQuery.trim()) return true
      const q = searchQuery.toLowerCase().trim()
      const name = (t.name || '').toLowerCase()
      const contact = (t.contact_person || '').toLowerCase()
      const phone = (t.phone || '').replace(/\D/g, '')
      const qDigits = q.replace(/\D/g, '')
      const gstin = (t.gstin || '').toLowerCase()

      return (
        name.includes(q) ||
        contact.includes(q) ||
        gstin.includes(q) ||
        (qDigits !== '' && phone.includes(qDigits))
      )
    })
  }, [transporters, statusFilter, searchQuery])

  const transporterColumns = useMemo<ColumnDef<Transporter>[]>(
    () => {
      const dash = <span className="text-zinc-400">—</span>

      const tripCell = (count: number, to: string, label: string) =>
        count > 0 ? (
          <Link
            to={to}
            title={label}
            aria-label={label}
            className="tabular-nums text-sm font-medium text-indigo-700 hover:underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/40 rounded-sm"
          >
            {count}
          </Link>
        ) : (
          <span className="tabular-nums text-sm text-zinc-400">0</span>
        )

      return [
        {
          accessorKey: 'name',
          header: 'Transporter',
          cell: ({ row }) => (
            <div className="min-w-0 max-w-[260px]">
              <span className="block truncate text-sm font-medium text-zinc-900" title={row.original.name}>
                {row.original.name}
              </span>
              {row.original.gstin && (
                <span className="block font-mono text-[11px] leading-4 text-zinc-500">{row.original.gstin}</span>
              )}
            </div>
          ),
        },
        {
          accessorKey: 'contact_person',
          header: 'Contact',
          enableSorting: false,
          cell: ({ row }) =>
            row.original.contact_person ? (
              <span className="block max-w-[180px] truncate text-sm text-zinc-700" title={row.original.contact_person}>
                {row.original.contact_person}
              </span>
            ) : (
              dash
            ),
        },
        {
          accessorKey: 'phone',
          header: 'Phone',
          enableSorting: false,
          cell: ({ row }) => {
            const phone = row.original.phone
            if (!phone) return dash
            const shown = /^\d{10}$/.test(phone) ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone
            return (
              <a
                href={'tel:' + phone}
                className="text-sm tabular-nums text-zinc-700 whitespace-nowrap hover:text-indigo-700 hover:underline underline-offset-2"
              >
                {shown}
              </a>
            )
          },
        },
        {
          id: 'location',
          header: 'Location',
          accessorFn: (t) => [t.city, t.state].filter(Boolean).join(', '),
          cell: ({ row }) => {
            const { city, state } = row.original
            if (!city && !state) return dash
            const text = `${city || '—'}, ${state || '—'}`
            return (
              <span className="block max-w-[200px] truncate text-sm text-zinc-700" title={text}>
                {text}
              </span>
            )
          },
        },
        {
          accessorKey: 'inward_trips',
          header: 'Inward trips',
          meta: { align: 'right' },
          cell: ({ row }) =>
            tripCell(
              row.original.inward_trips,
              `/inventory/list?transporter_id=${encodeURIComponent(row.original.id)}`,
              `View ${row.original.inward_trips} inward trips by ${row.original.name}`
            ),
        },
        {
          accessorKey: 'dispatch_trips',
          header: 'Dispatch trips',
          meta: { align: 'right' },
          cell: ({ row }) =>
            tripCell(
              row.original.dispatch_trips,
              `/dispatch/list?transporter_id=${encodeURIComponent(row.original.id)}`,
              `View ${row.original.dispatch_trips} dispatch trips by ${row.original.name}`
            ),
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
            const items: RowMenuItem[] = []
            if (canEditMaster) {
              items.push({
                label: 'Edit',
                onClick: () => {
                  setEditingTransporter(item)
                  setTransporterModalOpen(true)
                },
              })
              items.push({
                label: item.is_active ? 'Mark inactive' : 'Mark active',
                onClick: () => toggleTransporterStatus(item.id),
              })
            }
            if (isAdmin) {
              items.push({
                label: 'Delete',
                danger: true,
                onClick: () => {
                  setDeletingItem({ id: item.id, name: item.name, type: 'transporter' })
                  setDeleteDialogOpen(true)
                },
              })
            }
            return (
              <div className="flex justify-end">
                <RowMenu items={items} label={`Actions for ${item.name}`} />
              </div>
            )
          },
        },
      ]
    },
    [isAdmin, canEditMaster, toggleTransporterStatus]
  )

  // =========================================================================
  // 5. TAB 3: QUALITY GRADES LOGIC & COLUMNS
  // =========================================================================
  const filteredGrades = useMemo(() => {
    return qualities.filter((g) => {
      if (statusFilter === 'active' && !g.is_active) return false
      if (statusFilter === 'inactive' && g.is_active) return false

      if (!searchQuery.trim()) return true
      const q = searchQuery.toLowerCase().trim()
      const name = (g.quality_name || g.name || '').toLowerCase()
      const code = (g.quality_code || '').toLowerCase()
      const hsn = (g.hsn_code || g.hsnCode || '').toLowerCase()
      const category = (g.category || '').toLowerCase()

      return name.includes(q) || code.includes(q) || hsn.includes(q) || category.includes(q)
    })
  }, [qualities, statusFilter, searchQuery])

  const gradeColumns = useMemo<ColumnDef<QualityGradeWithStock>[]>(
    () => [
      {
        accessorKey: 'quality_code',
        header: 'Code',
        cell: ({ row }) => (
          <span className="font-id text-sm text-zinc-700">{row.original.quality_code || row.original.name}</span>
        ),
      },
      {
        accessorKey: 'quality_name',
        header: 'Grade',
        cell: ({ row }) => (
          <span className="block max-w-[240px] truncate text-sm font-medium text-zinc-900">
            {row.original.quality_name || row.original.name}
          </span>
        ),
      },
      {
        accessorKey: 'hsn_code',
        header: 'HSN',
        cell: ({ row }) => (
          <span className="text-sm tabular-nums text-zinc-700">
            {row.original.hsn_code || row.original.hsnCode || '—'}
          </span>
        ),
      },
      {
        id: 'default_rate',
        header: 'Default rate (₹/kg)',
        meta: { align: 'right' },
        cell: ({ row }) => {
          const rate = Number(row.original.default_rate_per_kg ?? (row.original as any).defaultRatePerKg ?? 0)
          return (
            <span className="text-sm tabular-nums text-zinc-900">
              {rate > 0 ? rate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
            </span>
          )
        },
      },
      {
        id: 'stock',
        header: 'Stock (MT)',
        meta: { align: 'right' },
        cell: ({ row }) => {
          const stockMt = Number(row.original.current_stock_mt ?? (row.original as any).currentStockMt ?? 0)
          return <span className="text-sm tabular-nums text-zinc-900">{stockMt.toFixed(3)}</span>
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
          const name = item.quality_name || item.name
          const items: RowMenuItem[] = []
          if (canEditMaster) {
            items.push({
              label: 'Edit',
              onClick: () => {
                setEditingGrade(item)
                setGradeModalOpen(true)
              },
            })
            items.push({
              label: item.is_active ? 'Mark inactive' : 'Mark active',
              onClick: () => toggleQualityStatus(item.id),
            })
          }
          if (isAdmin) {
            items.push({
              label: 'Delete',
              danger: true,
              onClick: () => {
                setDeletingItem({ id: item.id, name, type: 'grade' })
                setDeleteDialogOpen(true)
              },
            })
          }
          return (
            <div className="flex justify-end">
              <RowMenu items={items} label={`Actions for ${name}`} />
            </div>
          )
        },
      },
    ],
    [isAdmin, canEditMaster, toggleQualityStatus]
  )

  // Read-only roles have no row actions, so drop the empty column too
  const withActions = <T,>(cols: ColumnDef<T>[]) =>
    canEditMaster || isAdmin ? cols : cols.filter((c) => c.id !== 'actions')

  // Operators never see rates
  const visibleGradeColumns = useMemo(
    () => (canSeeMoney(user?.role) ? gradeColumns : gradeColumns.filter((c) => c.id !== 'default_rate')),
    [gradeColumns, user?.role]
  )

  // =========================================================================
  // 6. CONTEXT-AWARE "+ ADD" ACTION
  // =========================================================================
  const handleOpenAdd = () => {
    if (activeTab === 'parties') {
      setEditingParty(null)
      setPartyModalOpen(true)
    } else if (activeTab === 'transporters') {
      setEditingTransporter(null)
      setTransporterModalOpen(true)
    } else if (activeTab === 'grades') {
      setEditingGrade(null)
      setGradeModalOpen(true)
    }
  }

  const addButtonLabel =
    activeTab === 'parties'
      ? 'Add party'
      : activeTab === 'transporters'
      ? 'Add transporter'
      : 'Add grade'

  // =========================================================================
  // 7. SAVE HANDLERS
  // =========================================================================
  const handleSaveParty = async (data: any) => {
    if (editingParty) {
      await updateParty(editingParty.id, data)
    } else {
      await createParty(data)
    }
    setPartyModalOpen(false)
  }

  const handleSaveTransporter = async (data: CreateTransporterInput) => {
    if (editingTransporter) {
      await updateTransporter(editingTransporter.id, data)
    } else {
      await createTransporter(data)
    }
    setTransporterModalOpen(false)
  }

  const handleSaveGrade = async (data: any) => {
    if (editingGrade) {
      await updateQuality(editingGrade.id, data)
    } else {
      await createQuality(data)
    }
    setGradeModalOpen(false)
  }

  // =========================================================================
  // 8. DELETE CONFIRMATION HANDLER
  // =========================================================================
  const handleConfirmDelete = async () => {
    if (!deletingItem) return
    setIsDeleting(true)
    try {
      if (deletingItem.type === 'party') {
        await deleteParty(deletingItem.id)
        toast.success('Party removed successfully')
      } else if (deletingItem.type === 'transporter') {
        await deleteTransporter(deletingItem.id)
        toast.success('Transporter removed successfully')
      } else if (deletingItem.type === 'grade') {
        await deleteQuality(deletingItem.id)
        toast.success('Quality grade removed successfully')
      }
      setDeleteDialogOpen(false)
      setDeletingItem(null)
    } catch (err: any) {
      const rawMsg = err?.message || ''
      const isFK =
        rawMsg.includes('foreign key') ||
        rawMsg.includes('violates foreign key constraint') ||
        rawMsg.includes('still referenced') ||
        err?.code === '23503'
      const errorMsg = isFK
        ? `Cannot delete ${deletingItem.type}: Active transactions or bills are linked. Deactivate the ${deletingItem.type} instead.`
        : rawMsg || `Failed to delete ${deletingItem.type}`
      // useTransporters already shows the error toast for transporter deletes
      if (deletingItem.type !== 'transporter') toast.error(errorMsg)
      else setDeleteDialogOpen(false)
    } finally {
      setIsDeleting(false)
    }
  }

  // Dynamic Header & Breadcrumbs based on activeTab
  const tabConfig = {
    parties: {
      title: 'Masters',
      subtitle: 'Buyers and sellers you trade with.',
      breadcrumb: 'Parties',
    },
    transporters: {
      title: 'Masters',
      subtitle: 'Transport agencies used for inward and dispatch.',
      breadcrumb: 'Transporters',
    },
    grades: {
      title: 'Masters',
      subtitle: canSeeMoney(user?.role)
        ? 'Scrap grades with default rate and stock in hand.'
        : 'Scrap grades with stock in hand.',
      breadcrumb: 'Quality Grades',
    },
  }[activeTab]

  return (
    <div className="space-y-5 select-none pb-12">
      {/* Dynamic Header */}
      <PageHeader title={tabConfig.title} subtitle={tabConfig.subtitle} className="pb-0 mb-0 border-b-0" />

      {/* Section tabs */}
      <div role="tablist" aria-label="Master data" className="flex items-center gap-6 border-b border-zinc-200">
        {(
          [
            { id: 'parties', label: 'Parties', count: noPartyCount ? null : tradingPartyStats.total },
            { id: 'transporters', label: 'Transporters', count: noTransporterCount ? null : transporterStats.total },
            { id: 'grades', label: 'Grades', count: noGradeCount ? null : qualityStats.total },
          ] as const
        ).map((tab) => {
          const isCurrent = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              onClick={() => handleTabChange(tab.id)}
              className={cn(
                'inline-flex items-center gap-2 -mb-px border-b-2 px-0.5 py-2.5 text-sm font-medium cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30 rounded-sm',
                isCurrent
                  ? 'border-indigo-600 text-zinc-900'
                  : 'border-transparent text-zinc-500 hover:text-zinc-800'
              )}
            >
              <span>{tab.count === null ? tab.label : `${tab.label} (${tab.count})`}</span>
            </button>
          )
        })}
      </div>

      {/* =========================================================================
          ACTIVE TAB DATA TABLE
      ========================================================================= */}
      {activeTab === 'parties' && (
        <MasterDataTable
          columns={withActions(partyColumns)}
          data={filteredParties}
          isLoading={loadingParties}
          loadError={partiesFailed ? 'The parties could not be loaded. Check the connection.' : undefined}
          onRetry={() => void reloadParties()}
          variant="flat"
          searchPlaceholder="Search name, code, GSTIN, phone, city"
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          statusCounts={noPartyCount ? undefined : {
            all: tradingPartyStats.total,
            active: tradingPartyStats.active,
            inactive: tradingPartyStats.inactive,
          }}
          onAdd={canEditMaster && !partiesFailed ? handleOpenAdd : undefined}
          addButtonLabel={addButtonLabel}
          emptyTitle={searchQuery || statusFilter !== 'all' ? 'No parties match.' : 'No parties yet.'}
          emptyDescription=""
        />
      )}

      {activeTab === 'transporters' && (
        <MasterDataTable
          columns={withActions(transporterColumns)}
          data={filteredTransporters}
          isLoading={loadingTransporters}
          loadError={transportersFailed ? 'The transporters could not be loaded. Check the connection.' : undefined}
          onRetry={() => void reloadTransporters()}
          variant="flat"
          searchPlaceholder="Search name, contact, phone, GSTIN"
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          statusCounts={noTransporterCount ? undefined : {
            all: transporterStats.total,
            active: transporterStats.active,
            inactive: transporterStats.inactive,
          }}
          onAdd={canEditMaster && !transportersFailed ? handleOpenAdd : undefined}
          addButtonLabel={addButtonLabel}
          emptyTitle={searchQuery || statusFilter !== 'all' ? 'No transporters match.' : 'No transporters yet.'}
          emptyDescription=""
        />
      )}

      {activeTab === 'grades' && canEditMaster && !gradesFailed && (
        <AddGradeRow nextCode={getNextQualityCode()} showRate={canSeeMoney(user?.role)} onAdd={createQuality} />
      )}

      {activeTab === 'grades' && (
        <MasterDataTable
          columns={withActions(visibleGradeColumns)}
          data={filteredGrades}
          isLoading={loadingQualities}
          loadError={gradesFailed ? 'The grades could not be loaded. Check the connection.' : undefined}
          onRetry={() => void reloadGrades()}
          variant="flat"
          searchPlaceholder="Search grade, code, HSN"
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          statusCounts={noGradeCount ? undefined : {
            all: qualityStats.total,
            active: qualityStats.active,
            inactive: qualityStats.inactive,
          }}
          onAdd={undefined}
          addButtonLabel={addButtonLabel}
          emptyTitle={searchQuery || statusFilter !== 'all' ? 'No grades match.' : 'No grades yet.'}
          emptyDescription=""
        />
      )}

      {/* =========================================================================
          STRICTLY ISOLATED SEPARATE MODALS
      ========================================================================= */}
      {/* 1. Party Modal */}
      <PartyModal
        open={partyModalOpen}
        onClose={() => setPartyModalOpen(false)}
        party={editingParty}
        onSave={handleSaveParty}
        nextCode={getNextPartyCode()}
      />

      {/* 2. Transporter Modal */}
      <TransporterModal
        open={transporterModalOpen}
        onClose={() => setTransporterModalOpen(false)}
        transporter={editingTransporter}
        onSave={handleSaveTransporter}
        readOnly={!canEditMaster}
      />

      {/* 3. Quality Grade Modal */}
      <GradeModal
        open={gradeModalOpen}
        onClose={() => setGradeModalOpen(false)}
        quality={editingGrade}
        onSave={handleSaveGrade}
        nextCode={getNextQualityCode()}
        readOnly={!canEditMaster}
      />

      {/* 4. Delete Confirmation Dialog */}
      <DeleteConfirmDialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={handleConfirmDelete}
        itemName={deletingItem?.name || 'Record'}
        isDeleting={isDeleting}
      />
    </div>
  )
}

export default MasterHub
