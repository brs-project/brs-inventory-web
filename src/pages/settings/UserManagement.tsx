import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  Shield,
  Loader2,
  X,
  AlertCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@hooks/useAuth'
import { cn } from '@lib/utils'
import { errorText } from '@lib/errorText'
import { ConfirmDialog } from '@components/master/partyRates/ConfirmDialog'
import { PageHeader } from '@components/ui/PageHeader'
import { ErrorState } from '@components/ui/ErrorState'
import { StatusDot } from '@components/ui/StatusDot'
import { RowMenu, type RowMenuItem } from '@components/ui/RowMenu'
import { DeleteConfirmDialog } from '@components/master/DeleteConfirmDialog'
import {
  fetchUsers,
  createUser,
  updateUserRole,
  toggleUserStatus,
  deleteUser,
  type UserProfileItem,
  type UserRole,
} from '@/services/userService'

const ROLES: { id: UserRole; name: string; scope: string; badgeClass: string; guidance: string }[] = [
  {
    id: 'ADMIN',
    name: 'ADMIN',
    scope: 'Full Control',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800',
    guidance: 'Full Control: Access all system modules, global configurations, security settings, user roles, and weighbridge workflows.',
  },
  {
    id: 'MANAGER',
    name: 'MANAGER',
    scope: 'Yard & Commercial Ops',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
    guidance: 'Yard & Commercial Ops: Full access to weighments, godown chits, outward dispatches, billing settlements, and analytical reports.',
  },
  {
    id: 'ACCOUNTANT',
    name: 'ACCOUNTANT',
    scope: 'Rates & Billing',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    guidance: 'Rates & Billing: Enters invoice rates, settles bills and reads rate reports. Cannot enter weighbridge weights.',
  },
  {
    id: 'OPERATOR',
    name: 'OPERATOR',
    scope: 'Weighbridge & Inward Only',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    guidance: 'Weighbridge & Inward Only: Restricted to live weighbridge scale capturing, gross/tare recordings, and inward chits.',
  },
  {
    id: 'VIEWER',
    name: 'VIEWER',
    scope: 'Read-Only',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    guidance: 'Read-Only: Can view weights, stock and dispatch sheets. Rates, bills and rate reports are hidden. Cannot add or change anything.',
  },
  {
    id: 'AUDITOR',
    name: 'AUDITOR',
    scope: 'Read-Only Auditor',
    badgeClass: 'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800',
    guidance: 'Read-Only Auditor: Read-only access to everything, including rates, bills and rate reports. Cannot add or change anything.',
  },
]

const ROLE_MAP = ROLES.reduce(
  (acc, r) => {
    acc[r.id] = r
    return acc
  },
  {} as Record<UserRole, (typeof ROLES)[number]>
)

export function UserManagement() {
  const { user: currentUser } = useAuth()
  const [users, setUsers] = useState<UserProfileItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedRoleFilter, setSelectedRoleFilter] = useState<'ALL' | UserRole>('ALL')

  // Add User Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [addName, setAddName] = useState('')
  const [addEmail, setAddEmail] = useState('')
  const [addPhone, setAddPhone] = useState('')
  const [addRole, setAddRole] = useState<UserRole>('OPERATOR')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formErrors, setFormErrors] = useState<{ name?: string; email?: string }>({})

  // Delete User Dialog State
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [userToDelete, setUserToDelete] = useState<UserProfileItem | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  // Load Users from Supabase / UserService
  const loadUsers = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const data = await fetchUsers()
      setUsers(data)
    } catch (err: unknown) {
      setLoadError(errorText(err, 'Check the connection and try again.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadUsers()
  }, [loadUsers])

  // Filter Users
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (selectedRoleFilter !== 'ALL' && u.role !== selectedRoleFilter) {
        return false
      }
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim()
        const matchesName = u.full_name.toLowerCase().includes(q)
        const matchesEmail = u.email.toLowerCase().includes(q)
        const matchesPhone = u.phone ? u.phone.toLowerCase().includes(q) : false
        return matchesName || matchesEmail || matchesPhone
      }
      return true
    })
  }, [users, searchTerm, selectedRoleFilter])

  // Check if target user is current signed-in user (self-lockout prevention)
  const isCurrentSignedInUser = useCallback(
    (targetUser: UserProfileItem) => {
      if (!currentUser) return false
      // Match either by ID or email
      if (currentUser.id && targetUser.id === currentUser.id) return true
      if (currentUser.email && targetUser.email.toLowerCase() === currentUser.email.toLowerCase()) {
        return true
      }
      return false
    },
    [currentUser]
  )

  const activeAdmins = users.filter((u) => u.role === 'ADMIN' && u.is_active).length
  const isLastAdmin = (u: UserProfileItem) => u.role === 'ADMIN' && u.is_active && activeAdmins <= 1

  // Picking a role only asks. The change is saved after a yes.
  const [roleChange, setRoleChange] = useState<{ user: UserProfileItem; role: UserRole } | null>(null)
  const [isChangingRole, setIsChangingRole] = useState(false)
  const handleRoleChange = (targetUser: UserProfileItem, newRole: UserRole) => {
    if (isLastAdmin(targetUser) && newRole !== 'ADMIN') {
      toast.error('This is the only admin. Make someone else admin first.')
      return
    }
    if (isCurrentSignedInUser(targetUser) && newRole !== 'ADMIN') {
      toast.error('Self-lockout prevented', {
        description: 'You cannot demote or alter your own administrative role.',
      })
      return
    }
    setRoleChange({ user: targetUser, role: newRole })
  }

  const confirmRoleChange = async () => {
    if (!roleChange) return
    const { user: targetUser, role: newRole } = roleChange
    setIsChangingRole(true)
    try {
      await updateUserRole(targetUser.id, newRole, currentUser?.id)
      toast.success(`Role updated for ${targetUser.full_name}`, {
        description: `New security role: ${newRole}`,
      })
      await loadUsers()
    } catch (err: any) {
      toast.error('Failed to update role', {
        description: err.message || 'An unexpected error occurred',
      })
    } finally {
      setIsChangingRole(false)
      setRoleChange(null)
    }
  }

  // Handle Status Toggle
  const handleStatusToggle = async (targetUser: UserProfileItem) => {
    if (isCurrentSignedInUser(targetUser) && targetUser.is_active) {
      toast.error('Self-lockout prevented', {
        description: 'You cannot deactivate your own active user account.',
      })
      return
    }

    if (isLastAdmin(targetUser)) {
      toast.error('This is the only admin. Make someone else admin first.')
      return
    }
    const nextStatus = !targetUser.is_active
    try {
      await toggleUserStatus(targetUser.id, nextStatus, currentUser?.id)
      toast.success(
        nextStatus
          ? `${targetUser.full_name} is now Active`
          : `${targetUser.full_name} has been Deactivated`
      )
      await loadUsers()
    } catch (err: any) {
      toast.error('Failed to change status', {
        description: err.message || 'An unexpected error occurred',
      })
    }
  }

  // Handle Delete Confirmation
  const confirmDelete = async () => {
    if (!userToDelete) return
    if (isCurrentSignedInUser(userToDelete)) {
      toast.error('Self-lockout prevented', {
        description: 'You cannot delete your own account.',
      })
      setDeleteDialogOpen(false)
      setUserToDelete(null)
      return
    }

    if (isLastAdmin(userToDelete)) {
      toast.error('This is the only admin. Make someone else admin first.')
      setDeleteDialogOpen(false)
      setUserToDelete(null)
      return
    }

    setIsDeleting(true)
    try {
      await deleteUser(userToDelete.id, currentUser?.id)
      toast.success(`User ${userToDelete.full_name} removed successfully`)
      setDeleteDialogOpen(false)
      setUserToDelete(null)
      await loadUsers()
    } catch (err: any) {
      toast.error('Failed to remove user', {
        description: err.message || 'An unexpected error occurred',
      })
    } finally {
      setIsDeleting(false)
    }
  }

  // Form Validation & Submit for Add User Modal
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    const errors: { name?: string; email?: string } = {}

    if (!addName.trim()) {
      errors.name = 'Full name is required'
    }

    const emailTrimmed = addEmail.trim().toLowerCase()
    if (!emailTrimmed) {
      errors.email = 'Email address is required'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      errors.email = 'Please enter a valid email address'
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors)
      return
    }

    setFormErrors({})
    setIsSubmitting(true)

    try {
      await createUser({
        full_name: addName.trim(),
        email: emailTrimmed,
        phone: addPhone.trim() || null,
        role: addRole,
      })

      toast.success('User account created successfully', {
        description: `${addName} has the ${addRole} role. Create their sign-in in Supabase Authentication with this email.`,
      })

      // Reset and close
      setAddName('')
      setAddEmail('')
      setAddPhone('')
      setAddRole('OPERATOR')
      setIsAddModalOpen(false)
      await loadUsers()
    } catch (err: any) {
      toast.error('Failed to create user', {
        description: err.message || 'An unexpected error occurred',
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const field =
    'h-[38px] rounded-lg border border-zinc-200 bg-white px-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600/30 focus:border-indigo-600'

  return (
    <div className="space-y-4 pb-12">
      <ConfirmDialog
        open={!!roleChange}
        busy={isChangingRole}
        title="Change this person's role?"
        message={roleChange ? `${roleChange.user.full_name} (${roleChange.user.email}) is ${roleChange.user.role} and will become ${roleChange.role}. This changes what they can see and do.` : ''}
        confirmLabel="Change role"
        onConfirm={() => void confirmRoleChange()}
        onCancel={() => setRoleChange(null)}
      />
      <PageHeader
        title="Users"
        subtitle="Who can sign in, and what they can do."
        actions={
          <button
            type="button"
            onClick={() => {
              setFormErrors({})
              setIsAddModalOpen(true)
            }}
            className="h-[38px] rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
          >
            Invite user
          </button>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search name, email, phone"
          aria-label="Search users"
          className={cn(field, 'min-w-[300px]')}
        />
        <label className="inline-flex items-center gap-2 text-sm text-zinc-600">
          <span>Role</span>
          <select
            value={selectedRoleFilter}
            onChange={(e) => setSelectedRoleFilter(e.target.value as 'ALL' | UserRole)}
            aria-label="Filter by role"
            className={field}
          >
            <option value="ALL">All</option>
            {(['ADMIN', 'MANAGER', 'ACCOUNTANT', 'OPERATOR', 'VIEWER', 'AUDITOR'] as const).map((r) => (
              <option key={r} value={r}>
                {ROLE_MAP[r]?.name ?? r}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="rounded-md border border-zinc-200 bg-white">
        {loading ? (
          <div className="space-y-2 p-4" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded-md bg-zinc-100" />
            ))}
          </div>
        ) : loadError ? (
          <ErrorState title="Could not load the users" error={loadError} onRetry={() => void loadUsers()} />
        ) : filteredUsers.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-zinc-700">{searchTerm ? 'No users match.' : 'No users yet.'}</p>
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="mt-2 text-sm font-medium text-indigo-700 hover:underline cursor-pointer"
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-zinc-600">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Email</th>
                <th className="px-4 py-2.5 font-medium">Phone</th>
                <th className="px-4 py-2.5 font-medium">Role</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filteredUsers.map((u) => {
                const isSelf = isCurrentSignedInUser(u)
                const menu: RowMenuItem[] = []
                if (!isSelf) {
                  menu.push({
                    label: u.is_active ? 'Mark inactive' : 'Mark active',
                    onClick: () => handleStatusToggle(u),
                  })
                  menu.push({
                    label: 'Delete',
                    danger: true,
                    onClick: () => {
                      setUserToDelete(u)
                      setDeleteDialogOpen(true)
                    },
                  })
                }
                return (
                  <tr key={u.id} className="h-12">
                    <td className="px-4 py-2 font-medium text-zinc-900">
                      {u.full_name}
                      {isSelf && <span className="ml-2 font-normal text-zinc-500">(you)</span>}
                    </td>
                    <td className="px-4 py-2 text-zinc-700">{u.email}</td>
                    <td className="px-4 py-2 tabular-nums text-zinc-700">{u.phone || '—'}</td>
                    <td className="px-4 py-2">
                      {isSelf ? (
                        <span className="text-zinc-700">{ROLE_MAP[u.role]?.name ?? u.role}</span>
                      ) : (
                        <select
                          value={u.role}
                          onChange={(e) => handleRoleChange(u, e.target.value as UserRole)}
                          aria-label={`Role for ${u.full_name}`}
                          className={cn(field, 'h-8')}
                        >
                          {(['ADMIN', 'MANAGER', 'ACCOUNTANT', 'OPERATOR', 'VIEWER', 'AUDITOR'] as const).map((r) => (
                            <option key={r} value={r}>
                              {ROLE_MAP[r]?.name ?? r}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <StatusDot active={u.is_active} />
                    </td>
                    <td className="px-4 py-2 text-right">
                      <RowMenu items={menu} label={`Actions for ${u.full_name}`} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* 4. ADD NEW USER MODAL */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/40 transition-opacity animate-in fade-in"
            onClick={() => !isSubmitting && setIsAddModalOpen(false)}
            aria-hidden="true"
          />

          {/* Modal Container */}
          <div className="relative w-full max-w-[480px] bg-white dark:bg-zinc-900 rounded-md shadow-lg border border-zinc-200 dark:border-zinc-800 z-50 overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="px-6 py-5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                  Invite user
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Saves the role. The person can sign in once a Supabase Auth user with the same email exists.
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setIsAddModalOpen(false)}
                className="h-8 w-8 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              {/* Full Name */}
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Full Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  placeholder="e.g. Anand Kumar"
                  className={cn(
                    'w-full px-3.5 py-2.5 text-sm rounded-md border bg-zinc-50 dark:bg-zinc-800/60 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-hidden focus:ring-2 transition-all',
                    formErrors.name
                      ? 'border-rose-400 focus:ring-rose-500/20'
                      : 'border-zinc-200 dark:border-zinc-700 focus-visible:ring-indigo-600/30 focus:border-indigo-600'
                  )}
                />
                {formErrors.name && (
                  <p className="text-xs text-rose-500 mt-1 flex items-center gap-1 font-medium">
                    <AlertCircle className="h-3 w-3" />
                    {formErrors.name}
                  </p>
                )}
              </div>

              {/* Email Address */}
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Email Address <span className="text-rose-500">*</span>
                </label>
                <input
                  type="email"
                  value={addEmail}
                  onChange={(e) => setAddEmail(e.target.value)}
                  placeholder="e.g. anand@brs-steel.com"
                  className={cn(
                    'w-full px-3.5 py-2.5 text-sm rounded-md border bg-zinc-50 dark:bg-zinc-800/60 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-hidden focus:ring-2 transition-all',
                    formErrors.email
                      ? 'border-rose-400 focus:ring-rose-500/20'
                      : 'border-zinc-200 dark:border-zinc-700 focus-visible:ring-indigo-600/30 focus:border-indigo-600'
                  )}
                />
                {formErrors.email && (
                  <p className="text-xs text-rose-500 mt-1 flex items-center gap-1 font-medium">
                    <AlertCircle className="h-3 w-3" />
                    {formErrors.email}
                  </p>
                )}
              </div>

              {/* Phone Number */}
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Official Phone <span className="text-zinc-400 text-[10px] lowercase">(optional)</span>
                </label>
                <input
                  type="tel"
                  value={addPhone}
                  onChange={(e) => setAddPhone(e.target.value)}
                  placeholder="e.g. +91 98220 12345"
                  className="w-full px-3.5 py-2.5 text-sm rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-hidden focus:ring-2 focus-visible:ring-indigo-600/30 focus:border-indigo-600 transition-all font-mono"
                />
              </div>

              {/* Security Role Dropdown */}
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1">
                  Security Role <span className="text-rose-500">*</span>
                </label>
                <select
                  value={addRole}
                  onChange={(e) => setAddRole(e.target.value as UserRole)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 text-zinc-900 dark:text-zinc-100 focus:outline-hidden focus:ring-2 focus-visible:ring-indigo-600/30 focus:border-indigo-600 transition-all font-semibold"
                >
                  <option value="ADMIN">ADMIN — Full Control</option>
                  <option value="MANAGER">MANAGER — Yard & Commercial Ops</option>
                  <option value="ACCOUNTANT">ACCOUNTANT — Rates & Billing</option>
                  <option value="OPERATOR">OPERATOR — Weighbridge & Inward Only</option>
                  <option value="VIEWER">VIEWER — Read-Only</option>
                  <option value="AUDITOR">AUDITOR — Read-Only Auditor</option>
                </select>

                {/* Role Guidance Description Box */}
                <div className="mt-2.5 p-3 rounded-md border bg-zinc-50 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-700/80">
                  <div className="flex items-start gap-2">
                    <Shield className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                    <div className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                      <span className="font-bold text-zinc-900 dark:text-zinc-100">
                        {ROLE_MAP[addRole].name}:
                      </span>{' '}
                      {ROLE_MAP[addRole].guidance}
                    </div>
                  </div>
                </div>
              </div>

              {/* Form Actions */}
              <div className="pt-4 flex items-center justify-end gap-3 border-t border-zinc-100 dark:border-zinc-800 mt-6">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold rounded-md bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving to Supabase...</span>
                    </>
                  ) : (
                    <span>Add user</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. DELETE CONFIRMATION DIALOG */}
      <DeleteConfirmDialog
        open={deleteDialogOpen}
        onClose={() => {
          setDeleteDialogOpen(false)
          setUserToDelete(null)
        }}
        onConfirm={confirmDelete}
        itemName={userToDelete ? `User "${userToDelete.full_name}"` : 'User'}
        isDeleting={isDeleting}
      />
    </div>
  )
}

export default UserManagement
